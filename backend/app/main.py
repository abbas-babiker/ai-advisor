import uuid
from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException
from fastapi.sse import EventSourceResponse
from langchain_core.messages import AnyMessage
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Command
from pydantic import BaseModel, Field, StringConstraints

from app import conversations
from app.agent import build_graph, open_checkpointer
from app.config import Settings
from app.llm import get_llm

app = FastAPI(title="AI Use Case Advisor")

# The next input of each conversation, kept until the browser opens the stream.
# HACK: a plain dict in this process, so it is lost on restart and not shared between server processes.
# Use a shared store if the server runs with more than one worker.
# Paused conversations are not affected: they live in the SQLite checkpointer.
pending_inputs: dict[str, dict | Command] = {}


# Only the organization is required. Leading and trailing spaces are removed, so a name made of spaces
# is refused as empty.
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Note = Annotated[str, StringConstraints(max_length=2000)]


class ResearchRequest(BaseModel):
    organization: ShortText = Field(min_length=1)
    sector: ShortText = ""
    notes: Note = ""
    language: Literal["English", "Arabic"] = "English"


# The user answer to the review: at least one use case to keep, a note per kept use case
# (id -> note) and one overall note.
class Review(BaseModel):
    selected_ids: list[str] = Field(min_length=1)
    use_case_notes: dict[str, Note] = {}
    review_notes: Note = ""


@lru_cache
def get_graph() -> CompiledStateGraph:
    # Built on first use, not at import time, so tests can import this module without a .env file.
    return build_graph(get_llm(), open_checkpointer())


def database_path() -> str:
    # The conversation list is stored in the same SQLite file as the checkpoints.
    return Settings().checkpoint_db


def thread_config(conversation_id: str) -> dict:
    return {"configurable": {"thread_id": conversation_id}}


def message_to_dict(message: AnyMessage) -> dict:
    return {"role": message.type, "text": str(message.text), "tool_calls": getattr(message, "tool_calls", [])}


@app.post("/conversations")
def start_conversation(request: ResearchRequest) -> dict:
    conversation_id = str(uuid.uuid4())
    # The title is the organization on one line, cut to 60 characters.
    conversations.add_conversation(database_path(), conversation_id, " ".join(request.organization.split())[:60])
    pending_inputs[conversation_id] = request.model_dump()
    return {"conversation_id": conversation_id}


def describe_run(conversation_id: str) -> dict:
    state = get_graph().get_state(thread_config(conversation_id))
    use_cases = len(state.values.get("use_cases", []))
    # "waiting": paused for the review. A run that ended before its pack, as every run of an earlier version
    # did, is "unfinished".
    status = "ready" if state.values.get("discovery_pack") else "waiting" if state.interrupts else "unfinished"
    calls = [call for message in state.values.get("messages", []) for call in getattr(message, "tool_calls", [])]
    searches = sum(call["name"] == "search_web" for call in calls)
    return {"sector": state.values.get("sector", ""), "status": status, "searches": searches, "use_cases": use_cases}


@app.get("/conversations")
def list_conversations() -> list[dict]:
    # HACK: one read of the stored state per conversation. Move these values to columns in the
    # conversations table when the list grows long.
    rows = conversations.list_conversations(database_path())
    return [{**row, **describe_run(row["conversation_id"])} for row in rows]


# What the page needs to show a conversation again after a reload. It is read from the checkpointer.
@app.get("/conversations/{conversation_id}")
def get_conversation(conversation_id: str) -> dict:
    state = get_graph().get_state(thread_config(conversation_id))
    if not state.values:
        raise HTTPException(404, "Conversation not found")
    return {
        "organization": state.values.get("organization", ""),
        "sector": state.values.get("sector", ""),
        "profile": state.values.get("profile", ""),
        "use_cases": state.values.get("use_cases", []),
        "selected_ids": state.values.get("selected_ids", []),
        "use_case_notes": state.values.get("use_case_notes", {}),
        "review_notes": state.values.get("review_notes", ""),
        "discovery_pack": state.values.get("discovery_pack"),
        "messages": [message_to_dict(message) for message in state.values.get("messages", [])],
        "waiting_for_review": bool(state.interrupts),
        # False while the run is paused, and also when it stopped half-way because of an error.
        "finished": not state.next,
    }


#TODO stopping the stream before the delete
@app.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: str) -> None:
    if not conversations.delete_conversation(database_path(), conversation_id):
        raise HTTPException(404, "Conversation not found")
    get_graph().checkpointer.delete_thread(conversation_id)
    pending_inputs.pop(conversation_id, None)


def take_pending_input(conversation_id: str) -> dict | Command:
    graph_input = pending_inputs.pop(conversation_id, None)
    if graph_input is None:
        raise HTTPException(404, "Nothing to stream for this conversation")
    return graph_input


# The input is taken in a dependency because a 404 raised inside the generator comes too late:
# by then the 200 response has already started.
@app.get("/conversations/{conversation_id}/stream", response_class=EventSourceResponse)
def stream_conversation(
    conversation_id: str, graph_input: Annotated[dict | Command, Depends(take_pending_input)]
) -> Iterator[dict]:
    try:
        config = thread_config(conversation_id)
        for chunk in get_graph().stream(graph_input, config, stream_mode="updates", version="v2"):
            for node, update in chunk["data"].items():
                if node == "__interrupt__":
                    # The run waits for the review. The use cases were sent with the step before.
                    yield {"type": "interrupt"}
                    return
                update = update or {}
                # Each result is filled by one step: the profile by the last research step, then the use cases,
                # then the discovery pack.
                yield {
                    "type": "step",
                    "node": node,
                    "messages": [message_to_dict(message) for message in update.get("messages", [])],
                    "profile": update.get("profile", ""),
                    "use_cases": update.get("use_cases", []),
                    "discovery_pack": update.get("discovery_pack"),
                }
        yield {"type": "done"}
    except Exception as error:
        # The response has already started, so the failure is reported as an event instead of a status code.
        yield {"type": "error", "message": str(error)}


@app.post("/conversations/{conversation_id}/resume")
def resume_conversation(conversation_id: str, review: Review) -> dict:
    state = get_graph().get_state(thread_config(conversation_id))
    if not state.interrupts:
        raise HTTPException(404, "This conversation is not waiting for a review")
    proposed_ids = {use_case["id"] for use_case in state.values.get("use_cases", [])}
    if not proposed_ids.issuperset(review.selected_ids):
        raise HTTPException(422, "A selected use case is not among the proposed ones")
    pending_inputs[conversation_id] = Command(resume=review.model_dump())
    return {"conversation_id": conversation_id}
