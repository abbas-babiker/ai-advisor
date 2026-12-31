from langchain_core.tools import tool


@tool
def dummy_lookup(query: str) -> str:
    """Look up information about a query."""
    # The docstring above is the tool description the LLM sees.
    return f"Dummy result for '{query}'"


TOOLS = [dummy_lookup]
