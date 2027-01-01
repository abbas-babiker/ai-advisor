# AI Use Case Advisor

An AI agent that prepares a consultant for a first discovery session with an organization.

**This version (0.4.0)**: enter an organization, watch the agent search the web, and get a short
profile in which every fact links to its source, followed by 5 to 8 AI use cases, each scored on
business value and feasibility and linked to its sources. The run then waits for you: keep the
use cases worth discussing, add notes, and the agent writes the discovery pack for the meeting,
with an agenda, one block per use case (a hypothesis with its source, three questions, three data
items, one metric) and a proof of value plan.

- **Agent**: a LangGraph graph with an intake step, a research loop (one LLM node with two tools:
  search the web, and open a page), a limit on the number of research rounds, a system prompt with
  the agent's rules, a step that proposes scored AI use cases as structured output, a pause for
  the user review, and a step that writes the discovery pack.
- **Backend**: a FastAPI app that stores the runs and streams the agent steps to the browser.
- **Frontend**: one React page with two views: the list of discoveries with a card that opens the
  form for a new one and a delete button on each run, and the view of one run. A run has three
  stages, chosen in the header: the research (live timeline, profile, and the pages found, with
  the ones that are linked to listed first), your review (the proposed use cases as cards, with a
  tick box and a note field while the run waits) and the discovery pack. The views also fit a
  phone screen.

## How it works

```
START -> intake -> research --(asks for searches)--> tools -> research -> ...
                           \--(writes the profile)--> propose_use_cases
propose_use_cases -> human_review (the run pauses) -> build_discovery_pack -> END
```

1. **intake** turns the form into the request. Only the organization is required; sector, notes
   and language are optional.
2. **research** calls the LLM. It asks for web searches, asks to open a page, or writes the
   profile.
3. **tools** runs the searches and opens the pages. A search result has a title, a link and a
   snippet. An opened page comes back as its text, cut to 6,000 characters. A search that fails
   is tried again, three times in all.
4. After 5 rounds the LLM is called without the tools, so it writes the profile from what it has.
5. **propose_use_cases** reads the research (the request, every search result, every opened page
   and the profile) and returns 5 to 8 AI use cases as structured output. Each has a title, the
   problem, an approach (predictive, generative or agentic), the data needed, a value score and a
   feasibility score from 1 to 5 with a reason each, and source links. A link that is neither a
   search result nor an opened page is removed.
6. **human_review** pauses the run. The user keeps the use cases worth discussing and can
   add a note to each and one overall note. The run continues with that answer.
7. **build_discovery_pack** reads the research, the kept use cases and the notes, and returns the
   discovery pack as structured output. The pack is built around the use cases and covers three at
   most: the first three the consultant ticked. The other kept ones are listed as parked. Each
   covered use case gets one block: a hypothesis with the page it rests on, three questions, each
   tagged with who should answer it (business owner, data owner, IT or security), three data items
   and one metric. Around the blocks: an agenda with minutes, and a proof of value plan (the use
   case to prove first and why, scope, duration, risks). The limits (three blocks, three
   questions, three data items) are part of the Pydantic model. A source that no search returned
   is emptied, and a block for a use case that is not covered is removed. A first proof for a use
   case that is not covered is refused, and the pack is asked again.

The rules in the system prompt: start with the organization's own website, open a page when its
snippet is not enough, use only what the search results and the opened pages say, give a source
link for every fact, mark anything else as an assumption,
treat the consultant's notes as guidance and not as facts, and write in the chosen language.
The pack has one more: never invent a number, and start an estimate with "Assumption:".

Runs are stored in a SQLite file. They survive a backend restart, a page reload brings the
current one back, and the home view lists the earlier ones. The address of a run is
`/conversation/<id>`.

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

This starts the backend on http://localhost:8000 and the frontend on http://localhost:5173.
Open the frontend, press "New discovery", type an organization and press "Start research".
When the use cases are proposed the run waits: tick the ones to keep, add notes if you like, and
press "Generate discovery pack". The first three you tick go into the pack; each card says
"In the pack" or "Parked".
Press Ctrl+C to stop both.

The agent also runs from the command line, without the backend or the frontend. At the pause it
asks which use cases to keep:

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
| `GET /conversations` | Lists the runs, newest first, with title, date, sector, status, number of searches and number of use cases. The status is `ready` (the pack is written), `waiting` (paused for the review) or `unfinished`. |
| `GET /conversations/{id}` | Returns the organization, the sector, the profile, the use cases, the review (kept ids and notes), the discovery pack, the stored messages and whether the run waits for the review. |
| `DELETE /conversations/{id}` | Deletes a run for good: its entry in the list and everything stored for it. Answers 204, or 404 for an unknown run. |
| `GET /conversations/{id}/stream` | Streams the steps as server-sent events until the agent finishes or pauses. |
| `POST /conversations/{id}/resume` | Sends the review of a waiting run. Body: `{"selected_ids": ["uc-1"], "use_case_notes": {"uc-1": "..."}, "review_notes": "..."}`. At least one id is required. Answers 404 when the run is not waiting and 422 for an id that was not proposed. Open the stream again to see the rest. |

After starting a run, open the stream to see what the agent does. Stream events are JSON with a
`type`: `step`, `interrupt`, `done` or `error`. The `step` event that ends the research carries
the profile, and the `step` event after it carries the use cases. `interrupt` means the run
waits for the review. After the resume, the last `step` event carries the discovery pack.

Interactive API documentation is at http://localhost:8000/docs while the backend is running.

## Project layout

```
backend/app/
  main.py           FastAPI app and routes
  agent.py          graph, system prompt, step limit and command line entry point
  use_cases.py      the use case model, the proposal prompt and the step that proposes use cases
  discovery_pack.py the pack models with their limits, the pack prompt, the review pause, the pack step
  state.py          state types
  tools.py          the two tools (search the web, open a page) and the two functions that know the provider
  llm.py            get_llm(), the one place that picks the LLM provider
  conversations.py  the list of runs (titles and dates)
  config.py         settings read from .env
backend/tests/
frontend/src/
  App.tsx           the app: the run on screen, event handling, and which view and stage is shown
  Header.tsx        the name of the app, the way back and the stage navigation of a run
  Home.tsx          the list of discoveries and the confirmation before a delete
  NewDiscovery.tsx  the card and the dialog with the form that starts a discovery
  Research.tsx      one run: status and counters, and the research stage (timeline, pages found, profile)
  UseCases.tsx      the review stage: one card per proposed use case, the tick boxes and the notes
  Pack.tsx          the discovery pack stage: the agenda, one block per use case, parked, proof of value
  Icon.tsx          the icons and the logo
  steps.ts          turns the agent's messages into timeline rows
  api.ts            the calls to the backend
  styles.css        colours, fonts and shared parts
  research.css      the view of one run: research, review and discovery pack
```

## Known limits

- A search that fails is tried three times, with a growing wait. After the third failure the run
  ends with the error.
- The agent opens only the pages it chooses, three at most by its instructions, and reads the
  first 6,000 characters of each. A page that cannot be read is skipped.
- An answer of the LLM that does not fit the use case model or the pack model, also one that
  breaks a limit of the pack, is asked again, three times in all. After the third the run ends
  with the error. What was stored before is kept (the profile, the review), but a run that failed
  after the review cannot be resumed a second time.
- The prompt asks for 5 to 8 use cases. The number that comes back is not checked.
- A source link of a use case is compared with the search results as text, so a link the LLM
  rewrote is removed with the invented ones. A use case can end with no source.
- The review is final: the selection cannot be changed once the pack is written.
- The ticks and notes of a review in progress live in the browser. A reload before "Generate
  discovery pack" clears them.
- The stage on screen is not part of the address. A reload opens the latest result of the run:
  the pack, else the review, else the research.
- A run that is deleted while it is still streaming in another window stores its remaining steps
  again. They stay in the database without an entry in the list.
- While a run is streaming you cannot go back to the list. A page reload during a run loses the
  live view: the run then shows as "Not finished".
- The times in the timeline are measured in the browser and are not stored, so a reopened run
  shows none.
- No authentication: everyone who can open the frontend sees every run. This is for local
  development only.
