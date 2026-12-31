from typing import Annotated, NotRequired, TypedDict

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class AgentState(TypedDict):
    # add_messages appends new messages and replaces one that has the same id.
    messages: Annotated[list[AnyMessage], add_messages]
    # Set when a human edits a tool call. The LLM node adds it to the conversation after the tool result.
    edit_note: NotRequired[str]
