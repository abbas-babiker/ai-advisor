from langchain_core.tools import tool
from tavily import TavilyClient

from app.config import Settings

MAX_RESULTS = 5


def tavily_search(query: str) -> list[dict]:
    # The only code that knows the search provider: swap the provider here.
    # TODO: handle a failed search. Today it raises and ends the run with an error.
    response = TavilyClient(api_key=Settings().tavily_api_key).search(query, max_results=MAX_RESULTS)
    return [
        {"title": result["title"], "link": result["url"], "snippet": result["content"]}
        for result in response["results"]
    ]


@tool
def search_web(query: str) -> list[dict]:
    """Search the public web. Returns the title, link and snippet of the top results."""
    # The docstring above is the tool description the LLM sees.
    return tavily_search(query)


TOOLS = [search_web]
