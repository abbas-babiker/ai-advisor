import json
import sqlite3
import sys
import uuid
from collections.abc import Callable
from typing import Literal

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.prebuilt import ToolNode
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.types import Command, interrupt

from app.config import Settings
from app.llm import get_llm
from app.state import AgentState
from app.tools import TOOLS


def route_after_llm(state: AgentState) -> Literal["approval", "__end__"]:
    return "approval" if state["messages"][-1].tool_calls else END


def describe_edit(tool_call: dict, new_args: dict) -> str:
    return (
        "Automated note from the approval step: "
        f"the user reviewed your call to {tool_call['name']} and changed the arguments "
        f"from {json.dumps(tool_call['args'])} to {json.dumps(new_args)}. "
        "Treat the user's version as what they want and continue from there."
    )


def ask_approval(state: AgentState) -> dict:
    ai_message = state["messages"][-1]
    # One interrupt() per tool call, and each one pauses the run. On every resume this node runs again
    # from its start: the calls already decided get their decision back, and the next interrupt() pauses.
    decisions = [interrupt({"tool_call": tool_call}) for tool_call in ai_message.tool_calls]
    rejections: dict[str, str] = {}
    edit_notes: list[str] = []
    reviewed_calls: list[dict] = []
    for tool_call, decision in zip(ai_message.tool_calls, decisions):
        if decision["action"] == "reject":
            reason = f" Reason: {decision['reason']}" if decision.get("reason") else ""
            rejections[tool_call["id"]] = f"The user rejected this tool call.{reason}"
        elif decision["action"] == "edit" and decision["args"] != tool_call["args"]:
            edit_notes.append(describe_edit(tool_call, decision["args"]))
            tool_call = {**tool_call, "args": decision["args"]}
        reviewed_calls.append(tool_call)
    if not edit_notes:
        return {"rejections": rejections}
    # Same id as the original message, so add_messages replaces it instead of appending.
    edited_message = AIMessage(content=ai_message.text, tool_calls=reviewed_calls, id=ai_message.id)
    return {"messages": [edited_message], "edit_note": "\n".join(edit_notes), "rejections": rejections}


def skip_rejected(
    request: ToolCallRequest, execute: Callable[[ToolCallRequest], ToolMessage | Command]
) -> ToolMessage | Command:
    # Every tool call needs a result, or the provider refuses the conversation.
    # A rejected call therefore gets the rejection text as its result, and the tool itself does not run.
    tool_call = request.tool_call
    rejection = request.state.get("rejections", {}).get(tool_call["id"])
    if rejection:
        return ToolMessage(rejection, name=tool_call["name"], tool_call_id=tool_call["id"])
    return execute(request)


def build_graph(llm: BaseChatModel, checkpointer: BaseCheckpointSaver) -> CompiledStateGraph:
    llm_with_tools = llm.bind_tools(TOOLS)

    def call_llm(state: AgentState) -> dict:
        # The note is added here, after the tool result: providers reject a message between a tool call and its result.
        # The marker tells the note apart from the user's own messages. It is not sent to the provider.
        note = [HumanMessage(state["edit_note"], additional_kwargs={"note": True})] if state.get("edit_note") else []
        response = llm_with_tools.invoke(state["messages"] + note)
        return {"messages": [*note, response], "edit_note": ""}

    builder = StateGraph(AgentState)
    builder.add_node("llm", call_llm)
    builder.add_node("approval", ask_approval)
    builder.add_node("tools", ToolNode(TOOLS, wrap_tool_call=skip_rejected))
    builder.add_edge(START, "llm")
    builder.add_conditional_edges("llm", route_after_llm)
    builder.add_edge("approval", "tools")
    builder.add_edge("tools", "llm")
    return builder.compile(checkpointer=checkpointer)


def open_checkpointer() -> SqliteSaver:
    connection = sqlite3.connect(Settings().checkpoint_db, check_same_thread=False)
    return SqliteSaver(connection)


def print_steps(graph: CompiledStateGraph, graph_input: dict | Command, config: dict) -> dict | None:
    """Run until the graph finishes or pauses. Return the approval request if it paused."""
    for chunk in graph.stream(graph_input, config, stream_mode="updates", version="v2"):
        for node, update in chunk["data"].items():
            if node == "__interrupt__":
                return update[0].value
            for message in (update or {}).get("messages", []):
                label = "note" if message.additional_kwargs.get("note") else node
                print(f"[{label}] {message.text or message.tool_calls}")
    return None


def ask_human(request: dict) -> dict:
    tool_call = request["tool_call"]
    print(f"Approval needed for {tool_call['name']} with arguments {json.dumps(tool_call['args'])}")
    answer = input("Press Enter to approve, type new arguments as JSON, or type 'reject' and a reason: ").strip()
    if not answer:
        return {"action": "approve"}
    if answer.lower().startswith("reject"):
        return {"action": "reject", "reason": answer[len("reject"):].strip()}
    return {"action": "edit", "args": json.loads(answer)}


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit('Usage: uv run python -m app.agent "your question"')
    graph = build_graph(get_llm(), open_checkpointer())
    config = {"configurable": {"thread_id": str(uuid.uuid4())}}
    graph_input = {"messages": [HumanMessage(" ".join(sys.argv[1:]))]}
    while (request := print_steps(graph, graph_input, config)) is not None:
        graph_input = Command(resume=ask_human(request))


if __name__ == "__main__":
    main()
