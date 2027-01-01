from typing import Annotated, NotRequired, TypedDict

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages


class AgentState(TypedDict):
    # The input of a run: what the consultant typed in the form. Only the organization is never empty.
    organization: str
    sector: str
    notes: str
    language: str
    # add_messages appends new messages and replaces one that has the same id.
    messages: Annotated[list[AnyMessage], add_messages]
    # How many times the research node has called the LLM in this run. It stops the search at the step limit.
    step_count: NotRequired[int]
    # The result of the research: the organization profile, as Markdown with source links.
    profile: NotRequired[str]
    # The proposed AI use cases, each one a UseCase (see use_cases.py) stored as a dict.
    use_cases: NotRequired[list[dict]]
    # Set when a human edits a tool call. The research node adds it to the conversation after the tool result.
    edit_note: NotRequired[str]
    # Tool call id -> rejection text, set when a human rejects a tool call. The tool node returns the text
    # as the result of that call instead of running the tool.
    rejections: NotRequired[dict[str, str]]
