import uuid
from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException
from fastapi.sse import EventSourceResponse
from langchain_core.messages import AnyMessage, HumanMessage
from langgraph.graph.state import CompiledStateGraph
from langgraph.types import Command
from pydantic import BaseModel

from app.agent import build_graph, open_checkpointer
from app.llm import get_llm

app = FastAPI(title="AI agent skeleton")

# The next input of each run, kept until the browser opens the stream.
# shortcut: a plain dict in this process, so it is lost on restart and not shared between server processes,
# upgrade to a shared store if the server runs with more than one worker.
# Paused runs are not affected: they live in the SQLite checkpointer.
pending_inputs: dict[str, dict | Command] = {}


class MessageRequest(BaseModel):
    message: str


class Approve(BaseModel):
    action: Literal["approve"]


class Edit(BaseModel):
    action: Literal["edit"]
    args: dict


class Reject(BaseModel):
    action: Literal["reject"]
    reason: str = ""


@lru_cache
def get_graph() -> CompiledStateGraph:
    # Built on first use, not at import time, so tests can import this module without a .env file.
    return build_graph(get_llm(), open_checkpointer())


def run_config(run_id: str) -> dict:
    return {"configurable": {"thread_id": run_id}}


def message_to_dict(message: AnyMessage) -> dict:
    # Nodes never emit the user's own message (it is the graph input), so a human message here is always the edit note.
    role = "note" if message.type == "human" else message.type
    return {"role": role, "text": str(message.text), "tool_calls": getattr(message, "tool_calls", [])}


@app.post("/runs")
def start_run(request: MessageRequest) -> dict:
    run_id = str(uuid.uuid4())
    pending_inputs[run_id] = {"messages": [HumanMessage(request.message)]}
    return {"run_id": run_id}


# A follow-up question goes to the same run: the checkpointer already holds the earlier messages,
# so the LLM sees the whole conversation.
@app.post("/runs/{run_id}/messages")
def add_message(run_id: str, request: MessageRequest) -> dict:
    state = get_graph().get_state(run_config(run_id))
    if not state.values:
        raise HTTPException(404, "Run not found")
    if state.next:
        raise HTTPException(409, "This run has not finished: it is paused, still working, or it failed")
    pending_inputs[run_id] = {"messages": [HumanMessage(request.message)]}
    return {"run_id": run_id}


def take_pending_input(run_id: str) -> dict | Command:
    graph_input = pending_inputs.pop(run_id, None)
    if graph_input is None:
        raise HTTPException(404, "Nothing to stream for this run")
    return graph_input


# The input is taken in a dependency because a 404 raised inside the generator comes too late:
# by then the 200 response has already started.
@app.get("/runs/{run_id}/stream", response_class=EventSourceResponse)
def stream_run(run_id: str, graph_input: Annotated[dict | Command, Depends(take_pending_input)]) -> Iterator[dict]:
    try:
        for chunk in get_graph().stream(graph_input, run_config(run_id), stream_mode="updates", version="v2"):
            for node, update in chunk["data"].items():
                if node == "__interrupt__":
                    yield {"type": "interrupt", "tool_call": update[0].value["tool_call"]}
                    return
                messages = (update or {}).get("messages", [])
                yield {"type": "step", "node": node, "messages": [message_to_dict(m) for m in messages]}
        yield {"type": "done"}
    except Exception as error:
        # The response has already started, so the failure is reported as an event instead of a status code.
        yield {"type": "error", "message": str(error)}


@app.post("/runs/{run_id}/resume")
def resume_run(run_id: str, decision: Approve | Edit | Reject) -> dict:
    if not get_graph().get_state(run_config(run_id)).interrupts:
        raise HTTPException(404, "This run is not waiting for approval")
    pending_inputs[run_id] = Command(resume=decision.model_dump())
    return {"run_id": run_id}
