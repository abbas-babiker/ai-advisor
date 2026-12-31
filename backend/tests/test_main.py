import pytest
from fastapi import HTTPException
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from app import main
from app.agent import build_graph
from tests.test_agent import SECOND_TOOL_CALL, TOOL_CALL, FakeLLM


# The route functions are called directly, so these tests need no HTTP client.
@pytest.fixture
def conversation_id(monkeypatch, tmp_path) -> str:
    responses = [AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done."), AIMessage("Second answer.")]
    graph = build_graph(FakeLLM(responses=responses), InMemorySaver())
    monkeypatch.setattr(main, "get_graph", lambda: graph)
    monkeypatch.setattr(main, "database_path", lambda: str(tmp_path / "test.sqlite"))
    return main.start_conversation(main.MessageRequest(message="hi"))["conversation_id"]


def stream_events(conversation_id: str) -> list[dict]:
    return list(main.stream_conversation(conversation_id, main.take_pending_input(conversation_id)))


def test_stream_stops_at_the_approval_request(conversation_id):
    events = stream_events(conversation_id)

    assert [event["type"] for event in events] == ["step", "interrupt"]
    assert events[-1]["tool_call"]["args"] == {"query": "cats"}


def test_resume_with_edit_streams_the_rest_of_the_answer(conversation_id):
    stream_events(conversation_id)

    main.resume_conversation(conversation_id, main.Edit(action="edit", args={"query": "dogs"}))
    events = stream_events(conversation_id)

    assert [event.get("node", event["type"]) for event in events] == ["approval", "tools", "llm", "done"]
    assert events[1]["messages"][0]["text"] == "Dummy result for 'dogs'"
    assert [message["role"] for message in events[2]["messages"]] == ["note", "ai"]


def test_resume_with_reject_returns_the_rejection_instead_of_running_the_tool(conversation_id):
    stream_events(conversation_id)

    main.resume_conversation(conversation_id, main.Reject(action="reject", reason="not needed"))
    events = stream_events(conversation_id)

    assert [event.get("node", event["type"]) for event in events] == ["approval", "tools", "llm", "done"]
    assert events[1]["messages"][0]["text"] == "The user rejected this tool call. Reason: not needed"


def test_stream_asks_for_each_tool_call_of_one_turn(monkeypatch, conversation_id):
    responses = [AIMessage("", tool_calls=[TOOL_CALL, SECOND_TOOL_CALL]), AIMessage("Done.")]
    graph = build_graph(FakeLLM(responses=responses), InMemorySaver())
    monkeypatch.setattr(main, "get_graph", lambda: graph)
    stream_events(conversation_id)

    main.resume_conversation(conversation_id, main.Approve(action="approve"))
    events = stream_events(conversation_id)

    assert [event["type"] for event in events] == ["interrupt"]
    assert events[0]["tool_call"]["args"] == {"query": "dogs"}
    assert main.get_conversation(conversation_id)["pending_tool_call"]["id"] == "call_2"


def test_follow_up_question_is_answered_in_the_same_conversation(conversation_id):
    stream_events(conversation_id)
    main.resume_conversation(conversation_id, main.Approve(action="approve"))
    stream_events(conversation_id)

    main.add_message(conversation_id, main.MessageRequest(message="and again"))
    events = stream_events(conversation_id)

    assert [event["type"] for event in events] == ["step", "done"]
    assert events[0]["messages"][0]["text"] == "Second answer."


def test_follow_up_question_is_refused_while_the_conversation_is_paused(conversation_id):
    stream_events(conversation_id)

    with pytest.raises(HTTPException) as error:
        main.add_message(conversation_id, main.MessageRequest(message="and again"))
    assert error.value.status_code == 409


def test_follow_up_question_is_refused_for_an_unknown_conversation(conversation_id):
    with pytest.raises(HTTPException) as error:
        main.add_message("no-such-conversation", main.MessageRequest(message="hi"))
    assert error.value.status_code == 404


def test_started_conversations_are_listed_newest_first_with_a_one_line_title(conversation_id):
    main.start_conversation(main.MessageRequest(message="second\nquestion " + "x" * 100))

    titles = [conversation["title"] for conversation in main.list_conversations()]

    assert titles == ["second question " + "x" * 44, "hi"]
    assert main.list_conversations()[1]["conversation_id"] == conversation_id


def test_get_conversation_returns_the_messages_and_the_pending_tool_call(conversation_id):
    stream_events(conversation_id)

    stored = main.get_conversation(conversation_id)

    assert [message["role"] for message in stored["messages"]] == ["human", "ai"]
    assert stored["pending_tool_call"]["args"] == {"query": "cats"}
    assert stored["finished"] is False


def test_get_conversation_tells_the_edit_note_apart_from_the_user_messages(conversation_id):
    stream_events(conversation_id)
    main.resume_conversation(conversation_id, main.Edit(action="edit", args={"query": "dogs"}))
    stream_events(conversation_id)

    stored = main.get_conversation(conversation_id)

    assert [message["role"] for message in stored["messages"]] == ["human", "ai", "tool", "note", "ai"]
    assert stored["pending_tool_call"] is None
    assert stored["finished"] is True


def test_get_conversation_is_refused_for_an_unknown_conversation(conversation_id):
    with pytest.raises(HTTPException) as error:
        main.get_conversation("no-such-conversation")
    assert error.value.status_code == 404


def test_stream_is_rejected_when_nothing_is_pending(conversation_id):
    stream_events(conversation_id)

    with pytest.raises(HTTPException) as error:
        stream_events(conversation_id)
    assert error.value.status_code == 404


def test_resume_is_rejected_when_the_conversation_is_not_paused(conversation_id):
    with pytest.raises(HTTPException) as error:
        main.resume_conversation(conversation_id, main.Approve(action="approve"))
    assert error.value.status_code == 404
