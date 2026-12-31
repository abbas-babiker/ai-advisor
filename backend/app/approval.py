"""The human approval step for tool calls: approve, edit or reject each call before it runs.

Search is read-only, so the step is switched off (REVIEW_TOOL_CALLS in agent.py). The code is kept
for the human review that a later version adds.
"""

import json
from collections.abc import Callable

from langchain_core.messages import AIMessage, ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.types import Command, interrupt

from app.state import AgentState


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
