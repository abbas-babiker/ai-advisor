import json
from typing import Literal

from langchain_core.messages import AnyMessage, HumanMessage, SystemMessage
from langchain_core.runnables import Runnable
from pydantic import BaseModel, Field

from app.state import AgentState


class UseCase(BaseModel):
    id: str
    title: str
    problem: str
    approach: Literal["predictive", "generative", "agentic"]
    data_needed: str
    value_score: int = Field(ge=1, le=5)
    value_reason: str
    feasibility_score: int = Field(ge=1, le=5)
    feasibility_reason: str
    sources: list[str]


# Structured output needs one object at the top, so the list is wrapped.
class UseCaseList(BaseModel):
    use_cases: list[UseCase]


PROPOSE_PROMPT = """You help a consultant prepare a first AI discovery session with an organization.
The conversation holds the research: the request, the search results, the pages that were opened
and the organization profile.
Propose 5 to 8 AI use cases for this organization.

Rules:
- Ground every use case in the research: its problem is one this organization has, according to
  the search results or the opened pages.
- approach is the main technique: predictive, generative or agentic.
- value_score and feasibility_score go from 1 (low) to 5 (high). Each reason is one or two
  sentences and names the fact behind the score.
- sources holds links copied from the search results or the opened pages that support the use case. Never invent a
  link. When nothing in the research supports a use case, leave sources empty and start its
  problem with "Assumption:".
- Treat the consultant's notes as guidance for what to propose, not as facts.
- Make the use cases different from each other. Order them by value, highest first.
- Write in {language}."""


def found_links(messages: list[AnyMessage]) -> set[str]:
    """Every link the searches returned and every page that was opened, without a trailing slash."""
    links = set()
    for message in messages:
        if message.type != "tool":
            continue
        try:
            results = json.loads(message.content)
        except ValueError:
            # Plain text: a page that could not be read.
            continue
        # A search answers with a list of results, an opened page with one object.
        pages = results if isinstance(results, list) else [results]
        links.update(page["link"].rstrip("/") for page in pages)
    return links


def propose_use_cases(state: AgentState, proposer: Runnable) -> dict:
    """proposer is the LLM with UseCaseList as its structured output."""
    prompt = SystemMessage(PROPOSE_PROMPT.format(language=state["language"]))
    # The closing instruction is not stored: the stored messages end with the profile.
    proposal = proposer.invoke([prompt, *state["messages"], HumanMessage("Propose the use cases now.")])
    links = found_links(state["messages"])
    use_cases = []
    for number, use_case in enumerate(proposal.use_cases, start=1):
        # A link the searches did not return is dropped: the LLM may have invented it.
        sources = [link for link in use_case.sources if link.rstrip("/") in links]
        # The ids are set here, so they are unique whatever the LLM wrote.
        use_cases.append({**use_case.model_dump(), "id": f"uc-{number}", "sources": sources})
    return {"use_cases": use_cases}
