from langchain_core.tools import tool
from tavily import TavilyClient

from app.config import Settings

MAX_RESULTS = 5
# An opened page is cut to this length. The start of a page usually says what it is about.
MAX_PAGE_CHARACTERS = 6000


def tavily_search(query: str) -> list[dict]:
    # The only code that knows the search provider: swap the provider here.
    response = TavilyClient(api_key=Settings().tavily_api_key).search(query, max_results=MAX_RESULTS)
    return [
        {"title": result["title"], "link": result["url"], "snippet": result["content"]}
        for result in response["results"]
    ]


def tavily_extract(link: str) -> dict | None:
    # The only code that knows how a page is read: swap the provider here. None when the page cannot be read.
    response = TavilyClient(api_key=Settings().tavily_api_key).extract(urls=[link], format="text")
    if not response["results"]:
        return None
    page = response["results"][0]
    return {"title": page.get("title") or "", "link": link, "content": page["raw_content"]}


@tool
def search_web(query: str) -> list[dict]:
    """Search the public web. Returns the title, link and snippet of the top results."""
    # The docstring above is the tool description the LLM sees.
    return tavily_search(query)


@tool
def read_page(link: str) -> dict | str:
    """Open one page and return its title, link and text. Give the link of a search result."""
    page = tavily_extract(link)
    if page is None:
        # Said as a result and not raised, so the research goes on without this page.
        return "The page could not be read."
    return {**page, "content": page["content"][:MAX_PAGE_CHARACTERS]}


TOOLS = [search_web, read_page]
