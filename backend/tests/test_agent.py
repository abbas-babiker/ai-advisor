from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage, AnyMessage, HumanMessage

from app.agent import build_graph


class FakeLLM(FakeMessagesListChatModel):
    # The fake model has no tool support. The canned responses already contain the tool calls.
    def bind_tools(self, tools, **kwargs):
        return self


def run_agent(responses: list[AIMessage]) -> list[AnyMessage]:
    graph = build_graph(FakeLLM(responses=responses))
    return graph.invoke({"messages": [HumanMessage("hi")]})["messages"]


def test_answers_directly_when_no_tool_is_called():
    messages = run_agent([AIMessage("Hello!")])

    assert [m.type for m in messages] == ["human", "ai"]
    assert messages[-1].content == "Hello!"


def test_runs_the_dummy_tool_and_returns_to_the_llm():
    tool_call = {"name": "dummy_lookup", "args": {"query": "cats"}, "id": "call_1"}

    messages = run_agent([AIMessage("", tool_calls=[tool_call]), AIMessage("Done.")])

    assert [m.type for m in messages] == ["human", "ai", "tool", "ai"]
    assert messages[2].content == "Dummy result for 'cats'"
    assert messages[-1].content == "Done."
