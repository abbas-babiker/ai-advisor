import pytest
from fastapi import HTTPException
from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command
from pydantic import ValidationError

from app import main
from app.agent import build_graph
from tests.test_agent import CONFIG, PACK, RESEARCH_INPUT, REVIEW, TOOL_CALL, USE_CASE, FakeLLM, message_types, start_run

# conversation_id is a fixture: pytest finds it through this import.
from tests.test_main import conversation_id, nodes, stream_events  # noqa: F401


def test_the_run_pauses_after_the_proposal_and_hands_over_the_use_cases():
    graph = start_run([AIMessage("Profile.")])

    state = graph.get_state(CONFIG)
    assert state.next == ("human_review",)
    assert state.interrupts[0].value["use_cases"][0]["id"] == "uc-1"
    assert "discovery_pack" not in state.values


def test_the_review_reaches_the_state_and_the_pack_keeps_only_the_kept_use_cases():
    graph = start_run([AIMessage("Profile.")])

    graph.invoke(Command(resume=REVIEW), CONFIG)

    state = graph.get_state(CONFIG)
    assert state.next == ()
    assert state.values["selected_ids"] == ["uc-1"]
    assert state.values["use_case_notes"] == {"uc-1": "Stress the cost."}
    assert state.values["review_notes"] == "45 minutes."
    pack = state.values["discovery_pack"]
    assert pack["agenda"] == PACK["agenda"]
    # The fake model also wrote entries for "uc-9", which nobody kept.
    assert [entry["use_case_id"] for entry in pack["why_build_it"]] == ["uc-1"]
    assert [entry["use_case_id"] for entry in pack["success_metrics"]] == ["uc-1"]


def test_the_pack_request_holds_the_research_the_kept_use_cases_and_the_notes():
    responses = [AIMessage("", tool_calls=[TOOL_CALL]), AIMessage("Profile.")]
    llm = FakeLLM(responses=responses, proposals=[USE_CASE, {**USE_CASE, "title": "Not kept"}])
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
    assert events[1]["discovery_pack"]["data_checklist"] == ["Two years of sales history"]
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
