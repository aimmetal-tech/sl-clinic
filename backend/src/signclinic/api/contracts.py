import json

from pydantic import TypeAdapter

from signclinic.api.app import create_app
from signclinic.api.schemas import ClientEvent, ServerEvent
from signclinic.config import ROOT, Settings


def main():
    app = create_app(Settings(database_url="mysql+pymysql://unused", _env_file=None))
    schema = app.openapi()
    components = schema["components"]["schemas"]
    for name, model in (("ClientEvent", ClientEvent), ("ServerEvent", ServerEvent)):
        message = TypeAdapter(model).json_schema(ref_template="#/components/schemas/{model}")
        components.update(message.pop("$defs", {}))
        components[name] = message
    target = ROOT / "contracts" / "openapi.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(
        json.dumps(schema, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    app.state.store.close()
    print("Exported REST and WebSocket schemas to contracts/openapi.json")
