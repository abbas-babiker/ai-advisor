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
    # The consultant's review: the ids of the use cases to keep, a note per kept use case (id -> note)
    # and one overall note.
    selected_ids: NotRequired[list[str]]
    use_case_notes: NotRequired[dict[str, str]]
    review_notes: NotRequired[str]
    # The discovery pack for the kept use cases: a DiscoveryPack (see discovery_pack.py) stored as a dict.
    discovery_pack: NotRequired[dict]
