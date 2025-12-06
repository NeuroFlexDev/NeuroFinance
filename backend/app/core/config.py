import os
from pydantic import BaseSettings


class Settings(BaseSettings):
    app_name: str = "NeuroFlex Finance API"
    database_url: str = os.getenv("DATABASE_URL", "postgresql://user:password@db:5432/neuroflex")
    api_prefix: str = ""

    class Config:
        env_file = ".env"


settings = Settings()
