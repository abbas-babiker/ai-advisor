# AI agent application skeleton

A small full-stack AI agent application, meant as a starting point for a real use case:

- **Agent**: a LangGraph graph with one LLM node, one tool node with a dummy tool, and a human
  approval step before the tool runs.
- **Backend**: a FastAPI app that keeps conversations and streams the agent steps to the browser.
- **Frontend**: one React page with a list of conversations, an input box, the current
  conversation, a timeline of agent steps, and Approve / Edit / Reject controls when the agent
  is waiting for a decision.

## How it works

```
START -> llm --(asks for a tool)--> approval -> tools -> llm -> ... -> END
              \--(answers directly)--> END
```

1. The LLM either answers or asks to call the tool.
2. Before the tool runs, the graph pauses and the page shows the tool call.
3. You decide:
   - **Approve** runs the tool as the LLM asked.
   - **Edit** runs it with your arguments. The agent adds a note to the conversation so the
     LLM knows the arguments were changed by a person.
   - **Reject** does not run it. The LLM is told the call was rejected, with your reason if
     you gave one.
4. The LLM continues with the result.

A conversation can hold many questions: a follow-up goes to the same conversation, so the LLM
sees what was said before. Conversations are stored in a SQLite file. They survive a backend
restart, a page reload brings the current one back, and the sidebar lists the earlier ones.
The address of a conversation is `/conversation/<id>`.

## Requirements

- [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 and the backend packages by itself)
- Node.js 20.19 or newer, with npm
- make

## Setup

```
cp .env.example .env
```

Then fill in `.env`: the base URL, API key and model name of an OpenAI-compatible endpoint.
The model must support tool calling. `.env` is ignored by git.

## Run

```
make dev
```

This starts the backend on http://localhost:8000 and the page on http://localhost:5173.
Open the page, ask something like "Use the lookup tool to find information about cats",
and approve, edit or reject the tool call. Press Ctrl+C to stop both.

The agent also runs from the command line, without the backend or the page:

```
cd backend && uv run python -m app.agent "Use the lookup tool to find information about cats"
```

## Tests

```
make test
```

The tests use a fake LLM, so they need no `.env` and no API key.

## API

| Route | What it does |
|---|---|
| `POST /conversations` | Starts a conversation. Body: `{"message": "..."}`. Returns `{"conversation_id": "..."}`. |
| `GET /conversations` | Lists the conversations, newest first, with a title and a date. |
| `GET /conversations/{id}` | Returns the stored messages and the tool call waiting for a decision, if any. |
| `POST /conversations/{id}/messages` | Adds a follow-up question. Body: `{"message": "..."}`. |
| `GET /conversations/{id}/stream` | Streams the steps as server-sent events until the agent pauses or finishes. |
| `POST /conversations/{id}/resume` | Sends the decision for a waiting tool call: `{"action": "approve"}`, `{"action": "edit", "args": {...}}` or `{"action": "reject", "reason": "..."}`. |

After starting a conversation, adding a message or sending a decision, open the stream to see
what the agent does next. Stream events are JSON with a `type`: `step`, `interrupt`, `done`
or `error`.

Interactive API documentation is at http://localhost:8000/docs while the backend is running.

## Project layout

```
backend/app/
  main.py           FastAPI app and routes
  agent.py          graph definition and command line entry point
  state.py          state types
  tools.py          tools (one dummy tool for now)
  llm.py            get_llm(), the one place that picks the LLM provider
  conversations.py  the list of conversations (titles and dates)
  config.py         settings read from .env
backend/tests/
frontend/src/
  App.tsx           the page: state and event handling
  Sidebar.tsx       the list of conversations
  Approval.tsx      the Approve / Edit / Reject panel
  Panels.tsx        the conversation and the agent steps
  steps.ts          the wording of the agent steps
  api.ts            the calls to the backend
```

## Known limits

- Edited arguments are not checked before the tool runs. If they are wrong, the tool
  reports the error to the LLM, which usually corrects the call.
- The whole conversation is sent to the LLM on every question. When it no longer fits the
  model's context, the provider drops the oldest messages.
- A conversation reopened from the sidebar shows its messages, but not your earlier
  approve and reject decisions.
- No authentication: everyone who can open the page sees every conversation. This is for
  local development only.
