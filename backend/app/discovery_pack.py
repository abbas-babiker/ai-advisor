import json
from typing import Literal

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.runnables import Runnable
from langgraph.types import interrupt
from pydantic import BaseModel

from app.state import AgentState


class AgendaItem(BaseModel):
    minutes: int
    topic: str
    goal: str


class WhyBuildIt(BaseModel):
    use_case_id: str
    benefits: list[str]


class StakeholderQuestions(BaseModel):
    stakeholder: Literal["business owner", "data owner", "IT", "security"]
    questions: list[str]


class SuccessMetric(BaseModel):
    use_case_id: str
    metric: str


class ProofOfValuePlan(BaseModel):
    use_case_id: str
    reason: str
    scope: str
    duration: str
    risks: list[str]


class DiscoveryPack(BaseModel):
    agenda: list[AgendaItem]
    why_build_it: list[WhyBuildIt]
    questions: list[StakeholderQuestions]
    data_checklist: list[str]
    success_metrics: list[SuccessMetric]
    proof_of_value_plan: ProofOfValuePlan


PACK_PROMPT = """You help a consultant prepare a first AI discovery session with an organization.
The conversation holds the research. The last message lists the use cases the consultant kept and
the consultant's notes. Write the discovery pack for the session. The consultant wants to convince
the organization to build these use cases, and will only be believed if every claim holds.

Rules:
- Use only the kept use cases. A use_case_id field holds the id. In every text, name a use case
  by its title, never by its id.
- why_build_it: 2 to 3 benefits for each kept use case. A benefit is one sentence that names who
  in the organization gains and what improves, and rests on a fact from the research.
- Never invent a number. Use a figure only when the search results give it. An estimate starts
  with "Assumption:".
- agenda: the session in order, with the minutes of each item. 60 minutes in total unless the
  notes say otherwise.
- questions: for each of business owner, data owner, IT and security, at most 5 questions to ask
  in the session, in plain language.
- data_checklist: the data to ask for, one item each, at most 10.
- success_metrics: one measurable metric for each kept use case. No baseline and no target: the
  consultant agrees those with the organization.
- proof_of_value_plan: the kept use case to prove first and why, its scope, its duration and its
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
    kept = [use_case for use_case in state["use_cases"] if use_case["id"] in state["selected_ids"]]
    selection = {
        "kept_use_cases": [{**use_case, "note": state["use_case_notes"].get(use_case["id"], "")} for use_case in kept],
        "notes": state["review_notes"],
    }
    prompt = SystemMessage(PACK_PROMPT.format(language=state["language"]))
    # The selection is sent with the request and not stored in the messages: the state already holds it.
    request = HumanMessage("Write the discovery pack now.\n" + json.dumps(selection, ensure_ascii=False, indent=2))
    pack = writer.invoke([prompt, *state["messages"], request]).model_dump()
    # An entry for a use case the consultant did not keep is dropped: the LLM may have added it.
    kept_ids = {use_case["id"] for use_case in kept}
    for section in ("why_build_it", "success_metrics"):
        pack[section] = [entry for entry in pack[section] if entry["use_case_id"] in kept_ids]
    return {"discovery_pack": pack}
