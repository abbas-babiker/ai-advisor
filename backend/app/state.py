from typing import Annotated, NotRequired, TypedDict

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class AgentState(TypedDict):
    # add_messages appends new messages and replaces one that has the same id.
    messages: Annotated[list[AnyMessage], add_messages]
    # Set when a human edits a tool call. The LLM node adds it to the conversation after the tool result.
    edit_note: NotRequired[str]
    # Tool call id -> rejection text, set when a human rejects a tool call. The tool node returns the text
    # as the result of that call instead of running the tool.
    rejections: NotRequired[dict[str, str]]
