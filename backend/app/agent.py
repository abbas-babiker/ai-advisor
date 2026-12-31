import sys

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import HumanMessage
from langgraph.graph import START, StateGraph
from langgraph.graph.state import CompiledStateGraph
from langgraph.prebuilt import ToolNode, tools_condition

from app.llm import get_llm
from app.state import AgentState
from app.tools import TOOLS


def build_graph(llm: BaseChatModel) -> CompiledStateGraph:
    llm_with_tools = llm.bind_tools(TOOLS)

    def call_llm(state: AgentState) -> dict:
        return {"messages": [llm_with_tools.invoke(state["messages"])]}

    builder = StateGraph(AgentState)
    builder.add_node("llm", call_llm)
    builder.add_node("tools", ToolNode(TOOLS))
    builder.add_edge(START, "llm")
    builder.add_conditional_edges("llm", tools_condition)
    builder.add_edge("tools", "llm")
    return builder.compile()


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit('Usage: uv run python -m app.agent "your question"')
    graph = build_graph(get_llm())
    question = " ".join(sys.argv[1:])
    for chunk in graph.stream({"messages": [HumanMessage(question)]}, stream_mode="updates"):
        for node, update in chunk.items():
            for message in update["messages"]:
                print(f"[{node}] {message.content or message.tool_calls}")


if __name__ == "__main__":
    main()
