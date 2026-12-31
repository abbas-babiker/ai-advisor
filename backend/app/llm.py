from langchain_core.language_models import BaseChatModel
from langchain_openai import ChatOpenAI

from app.config import Settings


def get_llm() -> BaseChatModel:
    # Settings are read here, not at import time, so tests can import the app without a .env file.
    settings = Settings()
    return ChatOpenAI(
        model=settings.llm_model,
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key,
        truncation="auto",
    )
