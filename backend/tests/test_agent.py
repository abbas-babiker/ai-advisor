from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Command

from app.agent import build_graph

CONFIG = {"configurable": {"thread_id": "test-run"}}
TOOL_CALL = {"name": "dummy_lookup", "args": {"query": "cats"}, "id": "call_1"}
SECOND_TOOL_CALL = {"name": "dummy_lookup", "args": {"query": "dogs"}, "id": "call_2"}


class FakeLLM(FakeMessagesListChatModel):
    # The fake model has no tool support. The canned responses already contain the tool calls.
    def bind_tools(self, tools, **kwargs):
        return self


def start_run(responses: list[AIMessage]) -> CompiledStateGraph:
    graph = build_graph(FakeLLM(responses=responses), InMemorySaver())
    graph.invoke({"messages": [HumanMessage("hi")]}, CONFIG)
    return graph


def message_types(graph: CompiledStateGraph) -> list[str]:
    return [message.type for message in graph.get_state(CONFIG).values["messages"]]


def test_answers_directly_when_no_tool_is_called():
    graph = start_run([AIMessage("Hello!")])

    state = graph.get_state(CONFIG)
    assert state.next == ()
    assert message_types(graph) == ["human", "ai"]
    assert state.values["messages"][-1].content == "Hello!"


def test_pauses_for_approval_before_running_the_tool():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done.")])

    state = graph.get_state(CONFIG)
    assert state.next == ("approval",)
    assert state.interrupts[0].value["tool_call"]["args"] == {"query": "cats"}
    assert message_types(graph) == ["human", "ai"]


def test_approve_runs_the_tool_with_the_original_arguments():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "approve"}), CONFIG)

    messages = graph.get_state(CONFIG).values["messages"]
    assert message_types(graph) == ["human", "ai", "tool", "ai"]
    assert messages[2].content == "Dummy result for 'cats'"
    assert messages[-1].content == "Done."


def test_edit_runs_the_tool_with_the_edited_arguments():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "edit", "args": {"query": "dogs"}}), CONFIG)

    messages = graph.get_state(CONFIG).values["messages"]
    assert message_types(graph) == ["human", "ai", "tool", "human", "ai"]
    assert messages[1].tool_calls[0]["args"] == {"query": "dogs"}
    assert messages[2].content == "Dummy result for 'dogs'"


def test_edit_adds_a_note_for_the_llm_after_the_tool_result():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "edit", "args": {"query": "dogs"}}), CONFIG)

    state = graph.get_state(CONFIG).values
    note = state["messages"][3].content
    assert 'from {"query": "cats"} to {"query": "dogs"}' in note
    assert state["edit_note"] == ""


def test_reject_skips_the_tool_and_gives_the_llm_the_reason():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "reject", "reason": "wrong animal"}), CONFIG)

    messages = graph.get_state(CONFIG).values["messages"]
    assert message_types(graph) == ["human", "ai", "tool", "ai"]
    assert messages[2].content == "The user rejected this tool call. Reason: wrong animal"


def test_a_rejection_does_not_carry_over_to_the_next_tool_call():
    # The second request reuses the id of the rejected one, which some providers do.
    first_request = AIMessage("", tool_calls=[TOOL_CALL])
    second_request = AIMessage("", tool_calls=[TOOL_CALL])
    graph = start_run([first_request, second_request, AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "reject", "reason": ""}), CONFIG)
    graph.invoke(Command(resume={"action": "approve"}), CONFIG)

    messages = graph.get_state(CONFIG).values["messages"]
    assert messages[2].content == "The user rejected this tool call."
    assert messages[4].content == "Dummy result for 'cats'"


def test_a_second_question_on_the_same_run_continues_the_conversation():
    graph = start_run([AIMessage("Hello!"), AIMessage("Hello again!")])

    graph.invoke({"messages": [HumanMessage("and again")]}, CONFIG)

    assert message_types(graph) == ["human", "ai", "human", "ai"]


def test_every_tool_call_of_one_turn_is_reviewed():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL, SECOND_TOOL_CALL]), AIMessage("Done.")])
    assert graph.get_state(CONFIG).interrupts[0].value["tool_call"]["id"] == "call_1"

    graph.invoke(Command(resume={"action": "approve"}), CONFIG)
    assert graph.get_state(CONFIG).interrupts[0].value["tool_call"]["id"] == "call_2"
    assert message_types(graph) == ["human", "ai"]

    graph.invoke(Command(resume={"action": "reject", "reason": "no dogs"}), CONFIG)

    messages = graph.get_state(CONFIG).values["messages"]
    assert message_types(graph) == ["human", "ai", "tool", "tool", "ai"]
    assert messages[2].content == "Dummy result for 'cats'"
    assert messages[3].content == "The user rejected this tool call. Reason: no dogs"


def test_editing_the_second_tool_call_leaves_the_first_one_unchanged():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL, SECOND_TOOL_CALL]), AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "approve"}), CONFIG)
    graph.invoke(Command(resume={"action": "edit", "args": {"query": "birds"}}), CONFIG)

    messages = graph.get_state(CONFIG).values["messages"]
    assert [call["args"]["query"] for call in messages[1].tool_calls] == ["cats", "birds"]
    assert [message.content for message in messages[2:4]] == ["Dummy result for 'cats'", "Dummy result for 'birds'"]
    assert 'from {"query": "dogs"} to {"query": "birds"}' in messages[4].content


def test_edit_with_unchanged_arguments_counts_as_approve():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "edit", "args": {"query": "cats"}}), CONFIG)

    assert message_types(graph) == ["human", "ai", "tool", "ai"]


def test_edit_drops_the_stale_copy_of_the_tool_call_from_the_content():
    # Some providers (OpenAI Responses format) repeat the tool call inside the message content.
    content = [
        {"type": "text", "text": "Let me check."},
        {"type": "function_call", "name": "dummy_lookup", "arguments": '{"query": "cats"}', "call_id": "call_1"},
    ]
    graph = start_run([AIMessage(content, tool_calls=[TOOL_CALL]), AIMessage("Done.")])

    graph.invoke(Command(resume={"action": "edit", "args": {"query": "dogs"}}), CONFIG)

    edited_message = graph.get_state(CONFIG).values["messages"][1]
    assert edited_message.content == "Let me check."
    assert edited_message.tool_calls[0]["args"] == {"query": "dogs"}
