import argparse

from alembic import command
from alembic.config import Config

from signclinic.config import ROOT, get_test_database_url


def migrate(url: str | None = None):
    config = Config(ROOT / "backend" / "alembic.ini")
    if url is not None:
        config.attributes["database_url"] = url
    command.upgrade(config, "head")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--test", action="store_true")
    args = parser.parse_args()
    migrate(get_test_database_url() if args.test else None)
