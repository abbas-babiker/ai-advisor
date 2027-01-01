import pytest
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver
from pydantic import ValidationError

from app import main
from app.agent import build_graph
from app.use_cases import UseCase
from tests.test_agent import CONFIG, READ_CALL, RESEARCH_INPUT, TOOL_CALL, USE_CASE, FakeLLM, message_types, start_run

# conversation_id is a fixture: pytest finds it through this import.
from tests.test_main import conversation_id, stream_events  # noqa: F401

SEARCH_THEN_PROFILE = [AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")]


def test_the_use_cases_get_their_ids_here_and_lose_a_link_no_search_returned():
    graph = start_run(SEARCH_THEN_PROFILE)

    state = graph.get_state(CONFIG)
    assert state.values["use_cases"] == [{**USE_CASE, "id": "uc-1", "sources": ["https://example.com/cats"]}]


def test_a_use_case_is_kept_when_none_of_its_links_was_found():
    graph = start_run([AIMessage("Profile.")])

    assert graph.get_state(CONFIG).values["use_cases"][0]["sources"] == []


def test_a_link_to_a_page_that_was_opened_counts_as_found():
    opened = {**USE_CASE, "sources": [READ_CALL["args"]["link"]]}
    llm = FakeLLM(responses=[AIMessage("", tool_calls=[READ_CALL]), AIMessage("Profile.")], proposals=[opened])
    graph = build_graph(llm, InMemorySaver())

    graph.invoke(RESEARCH_INPUT, CONFIG)

    assert graph.get_state(CONFIG).values["use_cases"][0]["sources"] == ["https://example.com/report"]


def test_the_proposal_request_holds_the_research_and_is_not_stored():
    llm = FakeLLM(responses=SEARCH_THEN_PROFILE)
    graph = build_graph(llm, InMemorySaver())

    graph.invoke({**RESEARCH_INPUT, "language": "Arabic"}, CONFIG)

    system_message, *research, instruction = llm.proposal_requests[0]
    assert system_message.type == "system"
    assert "Write in Arabic." in system_message.content
    assert [message.type for message in research] == ["human", "ai", "tool", "ai"]
    assert research[-1].content == "Profile."
    assert instruction.type == "human"
    assert message_types(graph) == ["human", "ai", "tool", "ai"]


def test_a_score_outside_1_to_5_is_refused():
    with pytest.raises(ValidationError):
        UseCase(**{**USE_CASE, "value_score": 6})


def test_use_cases_that_do_not_fit_the_model_are_asked_three_times():
    llm = FakeLLM(responses=[AIMessage("Profile.")], proposals=[{**USE_CASE, "value_score": 6}])
    graph = build_graph(llm, InMemorySaver())

    with pytest.raises(ValidationError):
        graph.invoke(RESEARCH_INPUT, CONFIG)

    assert len(llm.proposal_requests) == 3


def test_the_stream_the_stored_conversation_and_the_list_carry_the_use_cases(conversation_id):  # noqa: F811
    events = stream_events(conversation_id)

    assert events[4]["node"] == "propose_use_cases"
    assert [len(event["use_cases"]) for event in events[:5]] == [0, 0, 0, 0, 1]
    assert events[4]["use_cases"][0]["title"] == "Forecast demand"
    assert main.get_conversation(conversation_id)["use_cases"] == events[4]["use_cases"]
    listed = main.list_conversations()[0]
    assert (listed["status"], listed["use_cases"]) == ("waiting", 1)


def test_a_run_that_stopped_at_the_profile_is_unfinished_and_still_opens(conversation_id):  # noqa: F811
    # What a run of the version before the use cases left in the database.
    old_state = {"messages": [HumanMessage("hi"), AIMessage("Profile.")], "profile": "Profile."}
    main.get_graph().update_state(main.thread_config(conversation_id), old_state, as_node="research")

    listed = main.list_conversations()[0]
    assert (listed["status"], listed["use_cases"]) == ("unfinished", 0)
    stored = main.get_conversation(conversation_id)
    assert (stored["profile"], stored["use_cases"]) == ("Profile.", [])
