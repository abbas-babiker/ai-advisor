from typing import Annotated, TypedDict

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class AgentState(TypedDict):
    # add_messages appends new messages and replaces one that has the same id.
    messages: Annotated[list[AnyMessage], add_messages]
