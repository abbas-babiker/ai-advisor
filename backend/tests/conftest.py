import pytest

from app import agent, tools


@pytest.fixture(autouse=True)
def fake_search(monkeypatch):
    # No test reaches the real search provider: every search returns one result built from the query.
    def search(query: str) -> list[dict]:
        return [{"title": f"About {query}", "link": f"https://example.com/{query}", "snippet": f"Facts about {query}"}]

    monkeypatch.setattr(tools, "tavily_search", search)


@pytest.fixture(autouse=True)
def fake_page_reader(monkeypatch):
    # No test reaches the real page reader: every page is longer than the cut.
    def read(link: str) -> dict:
        return {"title": "A page", "link": link, "content": f"Text of {link}. " + "x" * tools.MAX_PAGE_CHARACTERS}

    monkeypatch.setattr(tools, "tavily_extract", read)


@pytest.fixture(autouse=True)
def no_wait_between_attempts(monkeypatch):
    # A step that fails is tried again after a wait of half a second and more. The tests do not wait.
    monkeypatch.setattr(agent, "RETRY", agent.RETRY._replace(initial_interval=0, jitter=False))
