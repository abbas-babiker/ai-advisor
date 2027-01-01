import json

import pytest
from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph.state import CompiledStateGraph
from pydantic import Field

from app import tools
from app.agent import MAX_SEARCH_STEPS, build_graph

CONFIG = {"configurable": {"thread_id": "test-run"}}
RESEARCH_INPUT = {"organization": "Acme", "sector": "Retail", "notes": "", "language": "English"}
TOOL_CALL = {"name": "search_web", "args": {"query": "cats"}, "id": "call_1"}
SECOND_TOOL_CALL = {"name": "search_web", "args": {"query": "dogs"}, "id": "call_2"}
READ_CALL = {"name": "read_page", "args": {"link": "https://example.com/report"}, "id": "call_3"}
# What the fake model proposes. The first link is the one a search for "cats" returns, the second one no search returns.
USE_CASE = {
    "id": "from-the-llm",
    "title": "Forecast demand",
    "problem": "Stock runs out.",
    "approach": "predictive",
    "data_needed": "Sales history",
    "value_score": 4,
    "value_reason": "Fewer lost sales.",
    "feasibility_score": 3,
    "feasibility_reason": "The data exists.",
    "sources": ["https://example.com/cats", "https://invented.example/page"],
}
# The block of one use case in the pack. Its source is the link a search for "cats" returns.
BLOCK = {
    "use_case_id": "uc-1",
    "hypothesis": "Forecasts would cut the days out of stock for the planners.",
    "source": "https://example.com/cats",
    "questions": [
        {"stakeholder": "business owner", "question": "What does a day out of stock cost?"},
        {"stakeholder": "data owner", "question": "Where is the sales history kept?"},
        {"stakeholder": "IT", "question": "Which system places the orders?"},
    ],
    "data_items": ["Two years of sales history", "Stock levels per day", "Supplier lead times"],
    "metric": "Days out of stock",
}
# The pack the fake model writes. "uc-9" is a use case that was never proposed.
PACK = {
    "agenda": [{"minutes": 60, "topic": "The use cases", "goal": "Pick one to prove."}],
    "use_cases": [BLOCK, {**BLOCK, "use_case_id": "uc-9"}],
    "proof_of_value_plan": {
        "use_case_id": "uc-1",
        "reason": "The data exists.",
        "scope": "One product line",
        "duration": "8 weeks",
        "risks": ["Gaps in the history"],
    },
}
REVIEW = {"selected_ids": ["uc-1"], "use_case_notes": {"uc-1": "Stress the cost."}, "review_notes": "45 minutes."}


class FakeLLM(FakeMessagesListChatModel):
    # Every list of messages the graph sent to the model, in order.
    received: list = Field(default_factory=list)
    proposals: list = Field(default_factory=lambda: [USE_CASE])
    # The packs the fake model writes, one per attempt. The last one is written again when more are asked.
    packs: list = Field(default_factory=lambda: [PACK])
    # Every list of messages sent for the use case proposal and for the pack, kept apart from the research calls above.
    proposal_requests: list = Field(default_factory=list)
    pack_requests: list = Field(default_factory=list)

    # The fake model has no tool support. The canned responses already contain the tool calls.
    def bind_tools(self, tools, **kwargs):
        return self

    # The fake model has no structured output either: each of the two models gets its canned answer.
    def with_structured_output(self, schema, **kwargs):
        requests = {"UseCaseList": self.proposal_requests, "DiscoveryPack": self.pack_requests}

        def answer(messages):
            requests[schema.__name__].append(messages)
            pack = self.packs[min(len(self.pack_requests), len(self.packs)) - 1]
            canned = {"UseCaseList": {"use_cases": self.proposals}, "DiscoveryPack": pack}
            return schema(**canned[schema.__name__])

        return RunnableLambda(answer)

    def _generate(self, messages, *args, **kwargs):
        self.received.append(messages)
        return super()._generate(messages, *args, **kwargs)


def start_run(responses: list[AIMessage], graph_input: dict = RESEARCH_INPUT) -> CompiledStateGraph:
    graph = build_graph(FakeLLM(responses=responses), InMemorySaver())
    graph.invoke(graph_input, CONFIG)
    return graph


def message_types(graph: CompiledStateGraph) -> list[str]:
    return [message.type for message in graph.get_state(CONFIG).values["messages"]]


def test_intake_turns_the_form_into_the_research_request():
    graph = start_run([AIMessage("Profile.")], {**RESEARCH_INPUT, "notes": "They sell online."})

    request = graph.get_state(CONFIG).values["messages"][0].content
    assert "Organization: Acme" in request
    assert "Sector: Retail" in request
    assert "Notes from the consultant: They sell online." in request


def test_intake_leaves_out_an_empty_sector():
    graph = start_run([AIMessage("Profile.")], {**RESEARCH_INPUT, "sector": ""})

    assert graph.get_state(CONFIG).values["messages"][0].content.endswith("Organization: Acme")


def test_the_answer_without_a_tool_call_is_the_profile():
    graph = start_run([AIMessage("Profile.")])

    state = graph.get_state(CONFIG)
    assert message_types(graph) == ["human", "ai"]
    assert state.values["profile"] == "Profile."


def test_a_search_runs_and_its_results_reach_the_llm():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")])

    state = graph.get_state(CONFIG)
    assert message_types(graph) == ["human", "ai", "tool", "ai"]
    assert '"link": "https://example.com/cats"' in state.values["messages"][2].content
    assert state.values["profile"] == "Profile."


def failing_search(monkeypatch, failures: int) -> list[str]:
    """Make the search fail that many times before it works. Return the list that collects its calls."""
    calls = []

    def search(query: str) -> list[dict]:
        calls.append(query)
        if len(calls) <= failures:
            raise ConnectionError("The search is down")
        return [{"title": "Found", "link": "https://example.com/found", "snippet": "Facts"}]

    monkeypatch.setattr(tools, "tavily_search", search)
    return calls


def test_a_search_that_fails_once_is_tried_again(monkeypatch):
    calls = failing_search(monkeypatch, failures=1)

    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")])

    assert len(calls) == 2
    assert graph.get_state(CONFIG).values["profile"] == "Profile."


def test_a_search_that_keeps_failing_ends_the_run_after_three_attempts(monkeypatch):
    calls = failing_search(monkeypatch, failures=99)

    with pytest.raises(ConnectionError):
        start_run([AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")])

    assert len(calls) == 3


def test_an_opened_page_reaches_the_llm_cut_to_the_maximum_length():
    graph = start_run([AIMessage("", tool_calls=[READ_CALL]), AIMessage("Profile.")])

    page = json.loads(graph.get_state(CONFIG).values["messages"][2].content)
    assert page["link"] == "https://example.com/report"
    assert page["content"].startswith("Text of https://example.com/report.")
    assert len(page["content"]) == tools.MAX_PAGE_CHARACTERS


def test_a_page_that_cannot_be_read_does_not_stop_the_research(monkeypatch):
    monkeypatch.setattr(tools, "tavily_extract", lambda link: None)

    graph = start_run([AIMessage("", tool_calls=[READ_CALL]), AIMessage("Profile.")])

    state = graph.get_state(CONFIG).values
    assert state["messages"][2].content == "The page could not be read."
    assert state["profile"] == "Profile."


def test_every_search_of_one_turn_runs():
    graph = start_run([AIMessage("", tool_calls=[TOOL_CALL, SECOND_TOOL_CALL]), AIMessage("Profile.")])

    assert message_types(graph) == ["human", "ai", "tool", "tool", "ai"]


def test_the_system_prompt_names_the_language_and_is_not_stored():
    llm = FakeLLM(responses=[AIMessage("Profile.")])
    graph = build_graph(llm, InMemorySaver())

    graph.invoke({**RESEARCH_INPUT, "language": "Arabic"}, CONFIG)

    system_message = llm.received[0][0]
    assert system_message.type == "system"
    assert "Write the profile in Arabic." in system_message.content
    assert message_types(graph) == ["human", "ai"]


def test_the_step_limit_ends_the_search():
    # The model would search forever: every answer but the last one asks for another search.
    searches = [AIMessage("", tool_calls=[{**TOOL_CALL, "id": f"call_{n}"}]) for n in range(MAX_SEARCH_STEPS)]
    llm = FakeLLM(responses=[*searches, AIMessage("Profile.")])
    graph = build_graph(llm, InMemorySaver())

    graph.invoke(RESEARCH_INPUT, CONFIG)

    state = graph.get_state(CONFIG).values
    assert message_types(graph).count("tool") == MAX_SEARCH_STEPS
    assert state["step_count"] == MAX_SEARCH_STEPS + 1
    assert state["profile"] == "Profile."
    assert "search limit" not in llm.received[-2][0].content
    assert "You have reached the search limit." in llm.received[-1][0].content
