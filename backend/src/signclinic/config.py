from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    database_url: str
    pipeline_mode: str = "mock"
    data_dir: Path = ROOT / "var"
    mock_segment_seconds: float = Field(default=3, gt=0)
    poll_seconds: float = Field(default=0.3, gt=0)

    def check_pipeline(self):
        if self.pipeline_mode != "mock":
            raise ValueError(
                "Only PIPELINE_MODE=mock is implemented; live recognition is not wired."
            )


class TestDatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    test_database_url: str


def get_test_database_url():
    url = TestDatabaseSettings().test_database_url
    parsed = make_url(url)
    if (
        parsed.get_backend_name() != "mysql"
        or not parsed.database
        or not parsed.database.endswith("_test")
    ):
        raise ValueError("TEST_DATABASE_URL must be a dedicated MySQL database ending _test")
    return url
