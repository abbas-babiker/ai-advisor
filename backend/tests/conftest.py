import pytest

from app import tools


@pytest.fixture(autouse=True)
def fake_search(monkeypatch):
    # No test reaches the real search provider: every search returns one result built from the query.
    def search(query: str) -> list[dict]:
        return [{"title": f"About {query}", "link": f"https://example.com/{query}", "snippet": f"Facts about {query}"}]

    monkeypatch.setattr(tools, "tavily_search", search)
