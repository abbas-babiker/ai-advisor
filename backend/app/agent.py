import json
import sqlite3
import sys
import uuid
from typing import Literal

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.prebuilt import ToolNode
from langgraph.types import Command, RetryPolicy

from app.config import Settings
from app.discovery_pack import DiscoveryPack, build_discovery_pack, human_review
from app.llm import get_llm
from app.state import AgentState
from app.tools import TOOLS
from app.use_cases import UseCaseList, propose_use_cases

# One step is one call of the LLM in the research loop. A step may hold several searches.
MAX_SEARCH_STEPS = 5  #TODO later we make it user configurable with max = X set here
# A step that fails is tried again, three times in all, with a growing wait between the attempts.
# retry_on names every error, because the default leaves out an answer of the LLM that does not fit its model.
RETRY = RetryPolicy(max_attempts=3, retry_on=Exception)

SYSTEM_PROMPT = """You help a consultant prepare a first AI discovery session with an organization.
Research the organization with the search_web and read_page tools, then write a short profile of it.

Rules:
- Use only what the search results and the pages you opened say. Do not use leaked or internal
  documents, or personal data about individuals.
- Treat the consultant's notes as guidance for what to look for, not as facts for the profile.
- Start with the organization's own website: find it, then search it for what the organization says
  about itself. Use other sources after that, to fill the gaps.
- Open a page with read_page when its snippet is not enough, the organization's own pages first.
  Open at most 3 pages in a run.
- Every factual statement about the organization has a source link: a Markdown link to a page from
  your search results or to a page you opened. Never invent a link.
- Anything you did not find in the search results or the opened pages starts with "Assumption:".
- You have at most {max_steps} rounds of searching and opening pages. Stop earlier when you know enough.
- Write the profile in {language}.

The profile is Markdown with these sections: Overview, Strategy and priorities, Operations and
customers, Data and technology, Sources. Keep it under 400 words, not counting Sources.
Answer with the profile only."""

STEP_LIMIT_NOTE = """

You have reached the search limit. Do not search again. Write the profile now from what you found,
and mark the gaps as assumptions."""


def intake(state: AgentState) -> dict:
    lines = [f"Organization: {state['organization']}"]
    if state["sector"]:
        lines.append(f"Sector: {state['sector']}")
    if state["notes"]:
        lines.append(f"Notes from the consultant: {state['notes']}")
    request = "Research this organization and write its profile.\n" + "\n".join(lines)
    return {"messages": [HumanMessage(request)], "step_count": 0}


def route_after_research(state: AgentState) -> Literal["tools", "propose_use_cases"]:
    return "tools" if state["messages"][-1].tool_calls else "propose_use_cases"


def build_graph(llm: BaseChatModel, checkpointer: BaseCheckpointSaver) -> CompiledStateGraph:
    llm_with_tools = llm.bind_tools(TOOLS)
    proposer = llm.with_structured_output(UseCaseList)
    pack_writer = llm.with_structured_output(DiscoveryPack)

    def research(state: AgentState) -> dict:
        # At the step limit the LLM is called without the tools, so it can only write the profile.
        at_limit = state["step_count"] >= MAX_SEARCH_STEPS
        prompt = SYSTEM_PROMPT.format(language=state["language"], max_steps=MAX_SEARCH_STEPS)
        system_message = SystemMessage(prompt + STEP_LIMIT_NOTE if at_limit else prompt)
        model = llm if at_limit else llm_with_tools
        # The system prompt is sent with every call and is not stored with the messages.
        response = model.invoke([system_message, *state["messages"]])
        return {
            "messages": [response],
            "step_count": state["step_count"] + 1,
            "profile": "" if response.tool_calls else str(response.text),
        }

    builder = StateGraph(AgentState)
    builder.add_node("intake", intake)
    builder.add_node("research", research)
    builder.add_node("tools", ToolNode(TOOLS), retry_policy=RETRY)
    builder.add_node("propose_use_cases", lambda state: propose_use_cases(state, proposer), retry_policy=RETRY)
    builder.add_node("human_review", human_review)
    builder.add_node("build_discovery_pack", lambda state: build_discovery_pack(state, pack_writer), retry_policy=RETRY)
    builder.add_edge(START, "intake")
    builder.add_edge("intake", "research")
    builder.add_conditional_edges("research", route_after_research)
    builder.add_edge("tools", "research")
    builder.add_edge("propose_use_cases", "human_review")
    builder.add_edge("human_review", "build_discovery_pack")
    builder.add_edge("build_discovery_pack", END)
    return builder.compile(checkpointer=checkpointer)


def open_checkpointer() -> SqliteSaver:
    connection = sqlite3.connect(Settings().checkpoint_db, check_same_thread=False)
    return SqliteSaver(connection)


def print_steps(graph: CompiledStateGraph, graph_input: dict | Command, config: dict) -> dict | None:
    """Run until the graph finishes or pauses. Return the review request if it paused."""
    for chunk in graph.stream(graph_input, config, stream_mode="updates", version="v2"):
        for node, update in chunk["data"].items():
            if node == "__interrupt__":
                return update[0].value
            update = update or {}
            for message in update.get("messages", []):
                print(f"[{node}] {message.text or message.tool_calls}")
            for use_case in update.get("use_cases", []):
                scores = f"value {use_case['value_score']}, feasibility {use_case['feasibility_score']}"
                print(f"[{node}] {use_case['id']}: {use_case['title']} ({use_case['approach']}, {scores})")
            if "discovery_pack" in update:
                print(f"[{node}] {json.dumps(update['discovery_pack'], ensure_ascii=False, indent=2)}")
    return None


def ask_reviewer(request: dict) -> dict:
    ids = [use_case["id"] for use_case in request["use_cases"]]
    answer = input("Ids of the use cases to keep, separated by commas, or Enter to keep all: ")
    selected = [one.strip() for one in answer.split(",") if one.strip() in ids] or ids
    notes = input("Notes for the discovery pack, or Enter for none: ").strip()
    return {"selected_ids": selected, "use_case_notes": {}, "review_notes": notes}


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit('Usage: uv run python -m app.agent "organization" ["sector"] ["notes"]')
    graph = build_graph(get_llm(), open_checkpointer())
    config = {"configurable": {"thread_id": str(uuid.uuid4())}}
    sector, notes = " ".join(sys.argv[2:3]), " ".join(sys.argv[3:])
    graph_input = {"organization": sys.argv[1], "sector": sector, "notes": notes, "language": "English"}
    while (request := print_steps(graph, graph_input, config)) is not None:
        graph_input = Command(resume=ask_reviewer(request))


if __name__ == "__main__":
    main()
