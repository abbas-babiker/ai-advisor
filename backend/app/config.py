from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    llm_base_url: str
    llm_api_key: str
    llm_model: str
    tavily_api_key: str
    checkpoint_db: str = "checkpoints.sqlite"
