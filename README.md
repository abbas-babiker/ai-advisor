# AI Use Case Advisor

An AI agent that prepares a consultant for a first discovery session with an organization.

**This version (0.2.0)**: enter an organization, watch the agent search the web, and get a short
profile in which every fact links to its source, followed by 5 to 8 AI use cases, each scored on
business value and feasibility and linked to its sources.

- **Agent**: a LangGraph graph with an intake step, a research loop (one LLM node and one web
  search tool), a limit on the number of search rounds, a system prompt with the agent's rules,
  and a step that proposes scored AI use cases as structured output.
- **Backend**: a FastAPI app that stores the runs and streams the agent steps to the browser.
- **Frontend**: one React page with two views: the list of discoveries with a card that opens the
  form for a new one and a delete button on each run, and the view of one run. A run has two stages, chosen in the header: the research
  (live timeline, pages found, profile) and the proposed use cases as cards. The views also fit
  a phone screen.

## How it works

```
START -> intake -> research --(asks for searches)--> tools -> research -> ...
                           \--(writes the profile)--> propose_use_cases -> END
```

1. **intake** turns the form into the request. Only the organization is required; sector, notes
   and language are optional.
2. **research** calls the LLM. It either asks for web searches or writes the profile.
3. **tools** runs the searches. Each result has a title, a link and a snippet.
4. After 5 rounds the LLM is called without the search tool, so it writes the profile from what
   it has.
5. **propose_use_cases** reads the research (the request, every search result and the profile)
   and returns 5 to 8 AI use cases as structured output. Each has a title, the problem, an
   approach (predictive, generative or agentic), the data needed, a value score and a feasibility
   score from 1 to 5 with a reason each, and source links. A link that no search returned is
   removed.

The rules in the system prompt: start with the organization's own website, use only what the
search results say, give a source link for every fact, mark anything else as an assumption,
treat the consultant's notes as guidance and not as facts, and write in the chosen language.

Runs are stored in a SQLite file. They survive a backend restart, a page reload brings the
current one back, and the home view lists the earlier ones. The address of a run is
`/conversation/<id>`.

The approval step of version 0.1.0 (approve, edit or reject each tool call) is still in the
code but switched off, because search only reads. `REVIEW_TOOL_CALLS` in `backend/app/agent.py`
switches it on.

## Requirements

- [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 and the backend packages by itself)
- Node.js 20.19 or newer, with npm
- make

## Setup

```
cp .env.example .env
```

Then fill in `.env`:

- the base URL, API key and model name of an OpenAI-compatible endpoint. The model must support
  tool calling.
- `TAVILY_API_KEY`, a key for the [Tavily](https://tavily.com) search API.

`.env` is ignored by git.

## Run

```
make dev
```

This starts the backend on http://localhost:8000 and the page on http://localhost:5173.
Open the page, press "New discovery", type an organization and press "Start research".
Press Ctrl+C to stop both.

The agent also runs from the command line, without the backend or the page:

```
cd backend && uv run python -m app.agent "IKEA" "optional sector" "optional notes"
```

## Tests

```
make test
```

The tests use a fake LLM and a fake search, so they need no `.env` and no API key.

## API

| Route | What it does |
|---|---|
| `POST /conversations` | Starts a run. Body: `{"organization": "...", "sector": "", "notes": "", "language": "English"}`. Only `organization` is required. `language` is `English` (the default) or `Arabic`. Returns `{"conversation_id": "..."}`. |
| `GET /conversations` | Lists the runs, newest first, with title, date, sector, status, number of searches and number of use cases. A run is `ready` when it has use cases. |
| `GET /conversations/{id}` | Returns the organization, the sector, the profile, the use cases and the stored messages. |
| `DELETE /conversations/{id}` | Deletes a run for good: its entry in the list and everything stored for it. Answers 204, or 404 for an unknown run. |
| `GET /conversations/{id}/stream` | Streams the steps as server-sent events until the agent finishes or pauses. |
| `POST /conversations/{id}/resume` | Sends the decision for a waiting tool call. Only used when the approval step is switched on. |

After starting a run, open the stream to see what the agent does. Stream events are JSON with a
`type`: `step`, `interrupt`, `done` or `error`. The `step` event that ends the research carries
the profile, and the `step` event after it carries the use cases.

Interactive API documentation is at http://localhost:8000/docs while the backend is running.

## Project layout

```
backend/app/
  main.py           FastAPI app and routes
  agent.py          graph, system prompt, step limit and command line entry point
  use_cases.py      the use case model, the proposal prompt and the step that proposes use cases
  approval.py       the approval step for tool calls (switched off)
  state.py          state types
  tools.py          the web search tool, and the one function that knows the search provider
  llm.py            get_llm(), the one place that picks the LLM provider
  conversations.py  the list of runs (titles and dates)
  config.py         settings read from .env
backend/tests/
frontend/src/
  App.tsx           the page: state, event handling, the header and the stage navigation
  Home.tsx          the list of discoveries and the dialog with the form that starts one
  Research.tsx      one run: status and counters, and the research stage (timeline, pages found, profile)
  UseCases.tsx      the use cases stage: one card per proposed use case
  Approval.tsx      the Approve / Edit / Reject panel (only with the approval step on)
  Icon.tsx          the icons and the logo
  steps.ts          turns the agent's messages into timeline rows
  api.ts            the calls to the backend
  styles.css        colours, fonts and shared parts
  research.css      the view of one run: research stage and use case cards
```

## Known limits

- A failed search ends the run with an error. There is no retry.
- The agent only searches: it sees the title, link and snippet of each result and does not open
  the pages.
- An answer of the LLM that does not fit the use case model ends the run with an error. The
  profile is kept. There is no retry.
- The prompt asks for 5 to 8 use cases. The number that comes back is not checked.
- A source link of a use case is compared with the search results as text, so a link the LLM
  rewrote is removed with the invented ones. A use case can end with no source.
- "Pages found" lists every search result, not only the ones the profile cites.
- A run stored by version 0.2.0 has a profile and no use cases. It is listed as "Not finished"
  and still opens.
- The stage on screen is not part of the address. A reload opens the use cases when the run has
  them, and the research otherwise.
- A run that is deleted while it is still streaming in another window stores its remaining steps
  again. They stay in the database without an entry in the list.
- While a run is streaming you cannot go back to the list. A page reload during a run loses the
  live view: the run then shows as "Not finished".
- The times in the timeline are measured in the browser and are not stored, so a reopened run
  shows none.
- The font (Google Sans Flex) is loaded from Google Fonts. Without a connection the page uses the
  system sans-serif font.
- No authentication: everyone who can open the page sees every run. This is for local
  development only.
