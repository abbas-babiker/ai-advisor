import pytest
from fastapi import HTTPException
from langchain_core.messages import AIMessage
from langgraph.checkpoint.memory import InMemorySaver

from app import main
from app.agent import build_graph
from tests.test_agent import TOOL_CALL, FakeLLM


# The route functions are called directly, so these tests need no HTTP client.
@pytest.fixture
def run_id(monkeypatch) -> str:
    responses = [AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done."), AIMessage("Second answer.")]
    graph = build_graph(FakeLLM(responses=responses), InMemorySaver())
    monkeypatch.setattr(main, "get_graph", lambda: graph)
    return main.start_run(main.MessageRequest(message="hi"))["run_id"]


def stream_events(run_id: str) -> list[dict]:
    return list(main.stream_run(run_id, main.take_pending_input(run_id)))


def test_stream_stops_at_the_approval_request(run_id):
    events = stream_events(run_id)

    assert [event["type"] for event in events] == ["step", "interrupt"]
    assert events[-1]["tool_call"]["args"] == {"query": "cats"}


def test_resume_with_edit_streams_the_rest_of_the_run(run_id):
    stream_events(run_id)

    main.resume_run(run_id, main.Edit(action="edit", args={"query": "dogs"}))
    events = stream_events(run_id)

    assert [event.get("node", event["type"]) for event in events] == ["approval", "tools", "llm", "done"]
    assert events[1]["messages"][0]["text"] == "Dummy result for 'dogs'"
    assert [message["role"] for message in events[2]["messages"]] == ["note", "ai"]


def test_resume_with_reject_returns_the_rejection_instead_of_running_the_tool(run_id):
    stream_events(run_id)

    main.resume_run(run_id, main.Reject(action="reject", reason="not needed"))
    events = stream_events(run_id)

    assert [event.get("node", event["type"]) for event in events] == ["approval", "tools", "llm", "done"]
    assert events[1]["messages"][0]["text"] == "The user rejected this tool call. Reason: not needed"


def test_follow_up_question_is_answered_on_the_same_run(run_id):
    stream_events(run_id)
    main.resume_run(run_id, main.Approve(action="approve"))
    stream_events(run_id)

    main.add_message(run_id, main.MessageRequest(message="and again"))
    events = stream_events(run_id)

    assert [event["type"] for event in events] == ["step", "done"]
    assert events[0]["messages"][0]["text"] == "Second answer."


def test_follow_up_question_is_refused_while_the_run_is_paused(run_id):
    stream_events(run_id)

    with pytest.raises(HTTPException) as error:
        main.add_message(run_id, main.MessageRequest(message="and again"))
    assert error.value.status_code == 409


def test_follow_up_question_is_refused_for_an_unknown_run(run_id):
    with pytest.raises(HTTPException) as error:
        main.add_message("no-such-run", main.MessageRequest(message="hi"))
    assert error.value.status_code == 404


def test_stream_is_rejected_when_nothing_is_pending(run_id):
    stream_events(run_id)

    with pytest.raises(HTTPException) as error:
        stream_events(run_id)
    assert error.value.status_code == 404


def test_resume_is_rejected_when_the_run_is_not_paused(run_id):
    with pytest.raises(HTTPException) as error:
        main.resume_run(run_id, main.Approve(action="approve"))
    assert error.value.status_code == 404
