import json
from typing import Literal

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.runnables import Runnable
from langgraph.types import interrupt
from pydantic import BaseModel, Field

from app.state import AgentState
from app.use_cases import found_links

# A pack covers at most this many use cases: the first ones the consultant kept. The others are listed as parked.
MAX_COVERED = 3


class AgendaItem(BaseModel):
    minutes: int
    topic: str
    goal: str


class Question(BaseModel):
    stakeholder: Literal["business owner", "data owner", "IT", "security"]
    question: str


# The block of one use case. The limits are part of the model, so an answer that breaks one is refused.
class UseCaseBlock(BaseModel):
    use_case_id: str
    hypothesis: str
    source: str
    questions: list[Question] = Field(min_length=3, max_length=3)
    data_items: list[str] = Field(min_length=3, max_length=3)
    metric: str


class ProofOfValuePlan(BaseModel):
    use_case_id: str
    reason: str
    scope: str
    duration: str
    risks: list[str]


class DiscoveryPack(BaseModel):
    agenda: list[AgendaItem]
    use_cases: list[UseCaseBlock] = Field(min_length=1, max_length=MAX_COVERED)
    proof_of_value_plan: ProofOfValuePlan


PACK_PROMPT = """You help a consultant prepare a first AI discovery session with an organization.
The conversation holds the research. The last message lists the use cases the session covers and
the consultant's notes. Write the discovery pack for the session. The consultant wants to convince
the organization to build these use cases, and will only be believed if every claim holds.

Rules:
- use_cases: one block for each use case of the last message, in the same order. use_case_id
  holds its id. In every text, name a use case by its title, never by its id.
- hypothesis: one sentence to test in the session. It says what the use case would improve and for
  whom, and rests on a fact from the research.
- source: the link of the search result or opened page that holds that fact, copied exactly. Never
  invent a link.
- questions: exactly three for each use case, in plain language. Tag each with who should answer
  it: business owner, data owner, IT or security.
- data_items: exactly three for each use case: the data to ask for.
- metric: one measurable metric for each use case. No baseline and no target: the consultant
  agrees those with the organization.
- Never invent a number. Use a figure only when the research gives it. An estimate starts
  with "Assumption:".
- agenda: the session in order, with the minutes of each item. 60 minutes in total unless the
  notes say otherwise.
- proof_of_value_plan: the use case to prove first and why, its scope, its duration and its
  risks.
- Follow the consultant's notes: they say what to stress, ask or avoid. They are guidance, not
  facts about the organization.
- Write in {language}."""


def human_review(state: AgentState) -> dict:
    # interrupt() pauses the run here and hands the use cases to the reviewer. When the run is resumed,
    # this function starts again and interrupt() returns the reviewer's answer.
    review = interrupt({"use_cases": state["use_cases"]})
    return {
        "selected_ids": review["selected_ids"],
        "use_case_notes": review["use_case_notes"],
        "review_notes": review["review_notes"],
    }


def build_discovery_pack(state: AgentState, writer: Runnable) -> dict:
    """writer is the LLM with DiscoveryPack as its structured output."""
    # The consultant's order decides: the use cases kept first are covered, the later ones are parked.
    # dict.fromkeys drops an id that was sent twice and keeps the order.
    by_id = {use_case["id"]: use_case for use_case in state["use_cases"]}
    kept = [by_id[use_case_id] for use_case_id in dict.fromkeys(state["selected_ids"])]
    covered, parked = kept[:MAX_COVERED], kept[MAX_COVERED:]
    selection = {
        "use_cases": [{**use_case, "note": state["use_case_notes"].get(use_case["id"], "")} for use_case in covered],
        "notes": state["review_notes"],
    }
    prompt = SystemMessage(PACK_PROMPT.format(language=state["language"]))
    # The selection is sent with the request and not stored in the messages: the state already holds it.
    request = HumanMessage("Write the discovery pack now.\n" + json.dumps(selection, ensure_ascii=False, indent=2))
    pack = writer.invoke([prompt, *state["messages"], request]).model_dump()
    # A first proof for a use case the pack does not cover is an answer that does not fit: the step is tried again.
    first_proof = pack["proof_of_value_plan"]["use_case_id"]
    if first_proof not in [use_case["id"] for use_case in covered]:
        raise ValueError(f"The proof of value plan names {first_proof}, which the pack does not cover")

    links = found_links(state["messages"])
    blocks = {}
    for block in pack["use_cases"]:
        # A link the searches did not return is emptied: the LLM may have invented it.
        if block["source"].rstrip("/") not in links:
            block["source"] = ""
        # One block per use case: the first one written for an id is kept.
        blocks.setdefault(block["use_case_id"], block)
    # In the order of the selection, and without a block for a use case that is not covered.
    pack["use_cases"] = [blocks[use_case["id"]] for use_case in covered if use_case["id"] in blocks]
    pack["parked_ids"] = [use_case["id"] for use_case in parked]
    return {"discovery_pack": pack}
