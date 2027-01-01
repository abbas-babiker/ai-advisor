import pytest
from fastapi import HTTPException
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command
from pydantic import ValidationError

from app import main
from app.agent import build_graph
from app.discovery_pack import DiscoveryPack
from tests.test_agent import BLOCK, CONFIG, PACK, RESEARCH_INPUT, REVIEW, TOOL_CALL, USE_CASE, FakeLLM, message_types, start_run

# conversation_id is a fixture: pytest finds it through this import.
from tests.test_main import conversation_id, nodes, stream_events  # noqa: F401


def search_then_profile() -> list[AIMessage]:
    return [AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")]


def test_the_run_pauses_after_the_proposal_and_hands_over_the_use_cases():
    graph = start_run([AIMessage("Profile.")])

    state = graph.get_state(CONFIG)
    assert state.next == ("human_review",)
    assert state.interrupts[0].value["use_cases"][0]["id"] == "uc-1"
    assert "discovery_pack" not in state.values


def test_the_review_reaches_the_state_and_the_pack_has_a_block_for_the_kept_use_case_only():
    graph = start_run(search_then_profile())

    graph.invoke(Command(resume=REVIEW), CONFIG)

    state = graph.get_state(CONFIG)
    assert state.next == ()
    assert state.values["selected_ids"] == ["uc-1"]
    assert state.values["use_case_notes"] == {"uc-1": "Stress the cost."}
    assert state.values["review_notes"] == "45 minutes."
    pack = state.values["discovery_pack"]
    assert pack["agenda"] == PACK["agenda"]
    # The fake model also wrote a block for "uc-9", which nobody kept.
    assert pack["use_cases"] == [BLOCK]
    assert pack["parked_ids"] == []


def test_a_source_that_no_search_returned_is_emptied():
    # No search in this run, so the link of the block was not found by the research.
    graph = start_run([AIMessage("Profile.")])

    graph.invoke(Command(resume=REVIEW), CONFIG)

    assert graph.get_state(CONFIG).values["discovery_pack"]["use_cases"][0]["source"] == ""


def test_the_pack_covers_the_first_three_in_the_order_of_the_review_and_parks_the_rest():
    proposals = [{**USE_CASE, "title": title} for title in ("First", "Second", "Third", "Fourth")]
    llm = FakeLLM(responses=[AIMessage("Profile.")], proposals=proposals)
    graph = build_graph(llm, InMemorySaver())
    graph.invoke(RESEARCH_INPUT, CONFIG)

    # The consultant ticked the fourth one first. "uc-4" is sent twice and counts once.
    graph.invoke(Command(resume={**REVIEW, "selected_ids": ["uc-4", "uc-1", "uc-3", "uc-2", "uc-4"]}), CONFIG)

    request = llm.pack_requests[0][-1].content
    covered = [request.index(f'"title": "{title}"') for title in ("Fourth", "First", "Third")]
    assert covered == sorted(covered)
    assert '"title": "Second"' not in request
    pack = graph.get_state(CONFIG).values["discovery_pack"]
    assert pack["parked_ids"] == ["uc-2"]
    assert [block["use_case_id"] for block in pack["use_cases"]] == ["uc-1"]


def test_the_limits_of_the_pack_are_part_of_the_model():
    four_questions = {**BLOCK, "questions": [*BLOCK["questions"], BLOCK["questions"][0]]}
    two_data_items = {**BLOCK, "data_items": BLOCK["data_items"][:2]}
    for blocks in ([four_questions], [two_data_items], [BLOCK] * 4, []):
        with pytest.raises(ValidationError):
            DiscoveryPack(**{**PACK, "use_cases": blocks})


def test_a_pack_that_breaks_a_limit_is_asked_again():
    no_blocks = {**PACK, "use_cases": []}
    llm = FakeLLM(responses=search_then_profile(), packs=[no_blocks, PACK])
    graph = build_graph(llm, InMemorySaver())
    graph.invoke(RESEARCH_INPUT, CONFIG)

    graph.invoke(Command(resume=REVIEW), CONFIG)

    assert len(llm.pack_requests) == 2
    assert graph.get_state(CONFIG).values["discovery_pack"]["use_cases"] == [BLOCK]


def test_a_pack_that_never_fits_ends_the_run_after_three_attempts():
    llm = FakeLLM(responses=[AIMessage("Profile.")], packs=[{**PACK, "use_cases": []}])
    graph = build_graph(llm, InMemorySaver())
    graph.invoke(RESEARCH_INPUT, CONFIG)

    with pytest.raises(ValidationError):
        graph.invoke(Command(resume=REVIEW), CONFIG)

    assert len(llm.pack_requests) == 3
    # The review is kept: only the pack step failed.
    assert graph.get_state(CONFIG).values["selected_ids"] == ["uc-1"]


def test_a_first_proof_for_a_use_case_that_is_not_covered_is_asked_again_and_then_refused():
    wrong_first_proof = {**PACK, "proof_of_value_plan": {**PACK["proof_of_value_plan"], "use_case_id": "uc-9"}}
    llm = FakeLLM(responses=[AIMessage("Profile.")], packs=[wrong_first_proof])
    graph = build_graph(llm, InMemorySaver())
    graph.invoke(RESEARCH_INPUT, CONFIG)

    with pytest.raises(ValueError, match="uc-9"):
        graph.invoke(Command(resume=REVIEW), CONFIG)

    assert len(llm.pack_requests) == 3


def test_the_pack_request_holds_the_research_the_kept_use_cases_and_the_notes():
    llm = FakeLLM(responses=search_then_profile(), proposals=[USE_CASE, {**USE_CASE, "title": "Not kept"}])
    graph = build_graph(llm, InMemorySaver())
    graph.invoke({**RESEARCH_INPUT, "language": "Arabic"}, CONFIG)

    graph.invoke(Command(resume=REVIEW), CONFIG)

    system_message, *research, request = llm.pack_requests[0]
    assert "Write in Arabic." in system_message.content
    assert [message.type for message in research] == ["human", "ai", "tool", "ai"]
    assert "Forecast demand" in request.content
    assert "Not kept" not in request.content
    assert "Stress the cost." in request.content
    assert "45 minutes." in request.content
    assert message_types(graph) == ["human", "ai", "tool", "ai"]


def test_the_review_continues_the_run_to_the_pack(conversation_id):  # noqa: F811
    stream_events(conversation_id)
    assert main.list_conversations()[0]["status"] == "waiting"

    main.resume_conversation(conversation_id, main.Review(**REVIEW))
    events = stream_events(conversation_id)

    assert nodes(events) == ["human_review", "build_discovery_pack", "done"]
    assert events[1]["discovery_pack"]["use_cases"][0]["metric"] == "Days out of stock"
    stored = main.get_conversation(conversation_id)
    assert stored["discovery_pack"] == events[1]["discovery_pack"]
    assert (stored["selected_ids"], stored["use_case_notes"]) == (["uc-1"], {"uc-1": "Stress the cost."})
    assert (stored["review_notes"], stored["waiting_for_review"], stored["finished"]) == ("45 minutes.", False, True)
    assert main.list_conversations()[0]["status"] == "ready"


def test_a_review_keeps_at_least_one_use_case_and_only_proposed_ones(conversation_id):  # noqa: F811
    stream_events(conversation_id)

    with pytest.raises(ValidationError):
        main.Review(selected_ids=[])
    with pytest.raises(HTTPException) as error:
        main.resume_conversation(conversation_id, main.Review(selected_ids=["uc-1", "uc-9"]))
    assert error.value.status_code == 422


def test_resume_is_refused_when_the_run_is_not_waiting(conversation_id):  # noqa: F811
    with pytest.raises(HTTPException) as error:
        main.resume_conversation(conversation_id, main.Review(**REVIEW))
    assert error.value.status_code == 404


def test_a_run_that_ended_at_the_use_cases_is_unfinished_and_still_opens(conversation_id):  # noqa: F811
    # What a run of the version before the review left in the database: use cases, no pause, no pack.
    # Written as the last node, so nothing is left to run, as in a run that ended.
    old_state = {"messages": [HumanMessage("hi"), AIMessage("Profile.")], "profile": "Profile.", "use_cases": [USE_CASE]}
    main.get_graph().update_state(main.thread_config(conversation_id), old_state, as_node="build_discovery_pack")

    assert main.list_conversations()[0]["status"] == "unfinished"
    stored = main.get_conversation(conversation_id)
    assert (len(stored["use_cases"]), stored["discovery_pack"], stored["waiting_for_review"]) == (1, None, False)
    assert stored["finished"] is True
