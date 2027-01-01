import pytest
from fastapi import HTTPException
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver
from pydantic import ValidationError

from app import agent, main
from app.agent import build_graph
from tests.test_agent import SECOND_TOOL_CALL, TOOL_CALL, FakeLLM

REQUEST = main.ResearchRequest(organization="Acme", sector="Retail")


def use_fake_llm(monkeypatch, responses: list[AIMessage]) -> None:
    graph = build_graph(FakeLLM(responses=responses), InMemorySaver())
    monkeypatch.setattr(main, "get_graph", lambda: graph)


# The route functions are called directly, so these tests need no HTTP client.
@pytest.fixture
def conversation_id(monkeypatch, tmp_path) -> str:
    use_fake_llm(monkeypatch, [AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")])
    monkeypatch.setattr(main, "database_path", lambda: str(tmp_path / "test.sqlite"))
    return main.start_conversation(REQUEST)["conversation_id"]


# The approval step is switched off in the application. The tests that take this fixture switch it on.
@pytest.fixture
def review_tool_calls(monkeypatch) -> None:
    monkeypatch.setattr(agent, "REVIEW_TOOL_CALLS", True)


def stream_events(conversation_id: str) -> list[dict]:
    return list(main.stream_conversation(conversation_id, main.take_pending_input(conversation_id)))


def nodes(events: list[dict]) -> list[str]:
    return [event.get("node", event["type"]) for event in events]


def test_stream_shows_the_search_and_ends_with_the_profile(conversation_id):
    events = stream_events(conversation_id)

    assert nodes(events) == ["intake", "research", "tools", "research", "propose_use_cases", "done"]
    assert "https://example.com/cats" in events[2]["messages"][0]["text"]
    assert [event["profile"] for event in events[:4]] == ["", "", "", "Profile."]


def test_the_list_describes_each_run(conversation_id, review_tool_calls):
    assert main.list_conversations()[0]["status"] == "unfinished"

    stream_events(conversation_id)
    assert main.list_conversations()[0]["status"] == "waiting"

    main.resume_conversation(conversation_id, main.Approve(action="approve"))
    stream_events(conversation_id)
    listed = main.list_conversations()[0]
    assert (listed["sector"], listed["status"], listed["searches"]) == ("Retail", "ready", 1)


def test_get_conversation_returns_the_form_fields_the_messages_and_the_profile(conversation_id):
    stream_events(conversation_id)

    stored = main.get_conversation(conversation_id)

    assert (stored["organization"], stored["sector"], stored["profile"]) == ("Acme", "Retail", "Profile.")
    assert [message["role"] for message in stored["messages"]] == ["human", "ai", "tool", "ai"]
    assert stored["pending_tool_call"] is None
    assert stored["finished"] is True


def test_only_the_organization_is_required_and_an_unknown_language_is_refused():
    request = main.ResearchRequest(organization=" Acme ")
    assert request.model_dump() == {"organization": "Acme", "sector": "", "notes": "", "language": "English"}
    with pytest.raises(ValidationError):
        main.ResearchRequest(organization="   ", sector="Retail")
    with pytest.raises(ValidationError):
        main.ResearchRequest(organization="Acme", sector="Retail", language="French")


def test_started_conversations_are_listed_newest_first_with_the_organization_as_title(conversation_id):
    main.start_conversation(main.ResearchRequest(organization="Second\norganization " + "x" * 100, sector="Retail"))

    titles = [conversation["title"] for conversation in main.list_conversations()]

    assert titles == ["Second organization " + "x" * 40, "Acme"]
    assert main.list_conversations()[1]["conversation_id"] == conversation_id


def test_stream_stops_at_the_approval_request(conversation_id, review_tool_calls):
    events = stream_events(conversation_id)

    assert nodes(events) == ["intake", "research", "interrupt"]
    assert events[-1]["tool_call"]["args"] == {"query": "cats"}
    stored = main.get_conversation(conversation_id)
    assert stored["pending_tool_call"]["args"] == {"query": "cats"}
    assert stored["finished"] is False


def test_resume_with_edit_streams_the_rest_and_marks_the_edit_note(conversation_id, review_tool_calls):
    stream_events(conversation_id)

    main.resume_conversation(conversation_id, main.Edit(action="edit", args={"query": "dogs"}))
    events = stream_events(conversation_id)

    assert nodes(events) == ["approval", "tools", "research", "propose_use_cases", "done"]
    assert "https://example.com/dogs" in events[1]["messages"][0]["text"]
    assert [message["role"] for message in events[2]["messages"]] == ["note", "ai"]
    stored_roles = [message["role"] for message in main.get_conversation(conversation_id)["messages"]]
    assert stored_roles == ["human", "ai", "tool", "note", "ai"]


def test_resume_with_reject_returns_the_rejection_instead_of_running_the_tool(conversation_id, review_tool_calls):
    stream_events(conversation_id)

    main.resume_conversation(conversation_id, main.Reject(action="reject", reason="not needed"))
    events = stream_events(conversation_id)

    assert nodes(events) == ["approval", "tools", "research", "propose_use_cases", "done"]
    assert events[1]["messages"][0]["text"] == "The user rejected this tool call. Reason: not needed"


def test_stream_asks_for_each_tool_call_of_one_turn(monkeypatch, conversation_id, review_tool_calls):
    use_fake_llm(monkeypatch, [AIMessage("", tool_calls=[TOOL_CALL, SECOND_TOOL_CALL]), AIMessage("Done.")])
    stream_events(conversation_id)

    main.resume_conversation(conversation_id, main.Approve(action="approve"))
    events = stream_events(conversation_id)

    assert nodes(events) == ["interrupt"]
    assert events[0]["tool_call"]["args"] == {"query": "dogs"}
    assert main.get_conversation(conversation_id)["pending_tool_call"]["id"] == "call_2"


def test_get_conversation_opens_one_stored_before_the_organization_form(conversation_id):
    old_state = {"messages": [HumanMessage("hi"), AIMessage("Hello!")]}
    main.get_graph().update_state(main.thread_config("old-conversation"), old_state, as_node="research")

    stored = main.get_conversation("old-conversation")

    assert (stored["organization"], stored["sector"], stored["profile"]) == ("", "", "")
    assert [message["role"] for message in stored["messages"]] == ["human", "ai"]


def test_get_conversation_is_refused_for_an_unknown_conversation(conversation_id):
    with pytest.raises(HTTPException) as error:
        main.get_conversation("no-such-conversation")
    assert error.value.status_code == 404


def test_a_deleted_conversation_is_gone_from_the_list_and_no_longer_opens(conversation_id):
    stream_events(conversation_id)

    main.delete_conversation(conversation_id)

    assert main.list_conversations() == []
    with pytest.raises(HTTPException) as error:
        main.get_conversation(conversation_id)
    assert error.value.status_code == 404


def test_a_conversation_deleted_before_its_stream_has_nothing_to_stream(conversation_id):
    main.delete_conversation(conversation_id)

    with pytest.raises(HTTPException) as error:
        stream_events(conversation_id)
    assert error.value.status_code == 404


def test_delete_is_refused_for_an_unknown_conversation(conversation_id):
    with pytest.raises(HTTPException) as error:
        main.delete_conversation("no-such-conversation")
    assert error.value.status_code == 404


def test_stream_is_rejected_when_nothing_is_pending(conversation_id):
    stream_events(conversation_id)

    with pytest.raises(HTTPException) as error:
        stream_events(conversation_id)
    assert error.value.status_code == 404


def test_resume_is_rejected_when_the_conversation_is_not_paused(conversation_id):
    stream_events(conversation_id)

    with pytest.raises(HTTPException) as error:
        main.resume_conversation(conversation_id, main.Approve(action="approve"))
    assert error.value.status_code == 404
