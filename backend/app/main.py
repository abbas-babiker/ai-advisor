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

from app import conversations
from app.agent import build_graph, open_checkpointer
from app.config import Settings
from app.llm import get_llm

app = FastAPI(title="AI agent skeleton")

# The next input of each conversation, kept until the browser opens the stream.
# shortcut: a plain dict in this process, so it is lost on restart and not shared between server processes,
# upgrade to a shared store if the server runs with more than one worker.
# Paused conversations are not affected: they live in the SQLite checkpointer.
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


def database_path() -> str:
    # The conversation list is stored in the same SQLite file as the checkpoints.
    return Settings().checkpoint_db


def thread_config(conversation_id: str) -> dict:
    return {"configurable": {"thread_id": conversation_id}}


def message_to_dict(message: AnyMessage) -> dict:
    # The edit note is stored as a human message with a marker, see call_llm in agent.py.
    role = "note" if message.additional_kwargs.get("note") else message.type
    return {"role": role, "text": str(message.text), "tool_calls": getattr(message, "tool_calls", [])}


@app.post("/conversations")
def start_conversation(request: MessageRequest) -> dict:
    conversation_id = str(uuid.uuid4())
    # The title is the first question on one line, cut to 60 characters.
    conversations.add_conversation(database_path(), conversation_id, " ".join(request.message.split())[:60])
    pending_inputs[conversation_id] = {"messages": [HumanMessage(request.message)]}
    return {"conversation_id": conversation_id}


@app.get("/conversations")
def list_conversations() -> list[dict]:
    return conversations.list_conversations(database_path())


# What the page needs to show a conversation again after a reload. It is read from the checkpointer.
@app.get("/conversations/{conversation_id}")
def get_conversation(conversation_id: str) -> dict:
    state = get_graph().get_state(thread_config(conversation_id))
    if not state.values:
        raise HTTPException(404, "Conversation not found")
    return {
        "messages": [message_to_dict(message) for message in state.values["messages"]],
        "pending_tool_call": state.interrupts[0].value["tool_call"] if state.interrupts else None,
        # False while the last question is paused, and also when it stopped half-way because of an error.
        "finished": not state.next,
    }


# A follow-up question goes to the same conversation: the checkpointer already holds the earlier messages,
# so the LLM sees the whole conversation.
@app.post("/conversations/{conversation_id}/messages")
def add_message(conversation_id: str, request: MessageRequest) -> dict:
    state = get_graph().get_state(thread_config(conversation_id))
    if not state.values:
        raise HTTPException(404, "Conversation not found")
    if state.next:
        raise HTTPException(409, "The last question has not finished: it is paused, still working, or it failed")
    pending_inputs[conversation_id] = {"messages": [HumanMessage(request.message)]}
    return {"conversation_id": conversation_id}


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
                    yield {"type": "interrupt", "tool_call": update[0].value["tool_call"]}
                    return
                messages = (update or {}).get("messages", [])
                yield {"type": "step", "node": node, "messages": [message_to_dict(m) for m in messages]}
        yield {"type": "done"}
    except Exception as error:
        # The response has already started, so the failure is reported as an event instead of a status code.
        yield {"type": "error", "message": str(error)}


@app.post("/conversations/{conversation_id}/resume")
def resume_conversation(conversation_id: str, decision: Approve | Edit | Reject) -> dict:
    if not get_graph().get_state(thread_config(conversation_id)).interrupts:
        raise HTTPException(404, "This conversation is not waiting for approval")
    pending_inputs[conversation_id] = Command(resume=decision.model_dump())
    return {"conversation_id": conversation_id}
