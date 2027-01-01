import pytest
from fastapi import HTTPException
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver
from pydantic import ValidationError

from app import main
from app.agent import build_graph
from tests.test_agent import READ_CALL, TOOL_CALL, FakeLLM

REQUEST = main.ResearchRequest(organization="Acme", sector="Retail")


# The route functions are called directly, so these tests need no HTTP client.
@pytest.fixture
def conversation_id(monkeypatch, tmp_path) -> str:
    llm = FakeLLM(responses=[AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")])
    graph = build_graph(llm, InMemorySaver())
    monkeypatch.setattr(main, "get_graph", lambda: graph)
    monkeypatch.setattr(main, "database_path", lambda: str(tmp_path / "test.sqlite"))
    return main.start_conversation(REQUEST)["conversation_id"]


def stream_events(conversation_id: str) -> list[dict]:
    return list(main.stream_conversation(conversation_id, main.take_pending_input(conversation_id)))


def nodes(events: list[dict]) -> list[str]:
    return [event.get("node", event["type"]) for event in events]


def test_stream_shows_the_search_and_the_profile_and_stops_at_the_review(conversation_id):
    events = stream_events(conversation_id)

    assert nodes(events) == ["intake", "research", "tools", "research", "propose_use_cases", "interrupt"]
    assert "https://example.com/cats" in events[2]["messages"][0]["text"]
    assert [event["profile"] for event in events[:4]] == ["", "", "", "Profile."]


def test_the_list_counts_searches_and_not_opened_pages(monkeypatch, conversation_id):
    llm = FakeLLM(responses=[AIMessage("", tool_calls=[TOOL_CALL, READ_CALL]), AIMessage("Profile.")])
    graph = build_graph(llm, InMemorySaver())
    monkeypatch.setattr(main, "get_graph", lambda: graph)

    stream_events(conversation_id)

    assert main.list_conversations()[0]["searches"] == 1


def test_get_conversation_returns_the_form_fields_the_messages_and_the_profile(conversation_id):
    stream_events(conversation_id)

    stored = main.get_conversation(conversation_id)

    assert (stored["organization"], stored["sector"], stored["profile"]) == ("Acme", "Retail", "Profile.")
    assert [message["role"] for message in stored["messages"]] == ["human", "ai", "tool", "ai"]
    assert (stored["waiting_for_review"], stored["finished"]) == (True, False)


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
