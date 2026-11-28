"""Package locally generated provider schemas and module contracts for xdocs."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("schema", type=Path, help="Output of terraform providers schema -json")
parser.add_argument("output", type=Path)
parser.add_argument("--name", required=True)
parser.add_argument("--versions", type=Path, required=True, help="JSON map of provider names or full source addresses to installed versions")
parser.add_argument("--modules", type=Path, help="Optional JSON array of module input/output metadata")
args = parser.parse_args()


def trim_block(block):
    attributes = {}
    for name, item in block.get("attributes", {}).items():
        if not (item.get("optional") or item.get("required")):
            continue
        entry = {key: item[key] for key in ("type", "optional", "required", "sensitive") if key in item}
        if "nested_type" in item:
            nested = item["nested_type"]
            entry["nested_type"] = {"nesting_mode": nested["nesting_mode"], **trim_block(nested)}
        attributes[name] = entry
    blocks = {}
    for name, item in block.get("block_types", {}).items():
        blocks[name] = {
            "nesting_mode": item["nesting_mode"],
            "block": trim_block(item["block"]),
            **({"min_items": item["min_items"]} if "min_items" in item else {}),
        }
    return {"attributes": attributes, **({"block_types": blocks} if blocks else {})}


raw = json.loads(args.schema.read_text(encoding="utf-8"))["provider_schemas"]
versions = json.loads(args.versions.read_text(encoding="utf-8"))
providers = []
for source, provider in sorted(raw.items()):
    exact = versions.get(source) or versions.get(source.rsplit("/", 1)[-1])
    if not isinstance(exact, str):
        parser.error(f"Missing installed version for {source}")
    resources = {name: {"block": trim_block(spec["block"])}
                 for name, spec in sorted(provider.get("resource_schemas", {}).items())}
    providers.append({"source": source, "version": exact, "resource_schemas": resources})

modules = []
if args.modules:
    allowed_fields = ("name", "type", "required", "sensitive")
    for module in json.loads(args.modules.read_text(encoding="utf-8")):
        modules.append({
            "source": module["source"],
            "version": module["version"],
            **{kind: [{key: field[key] for key in allowed_fields if key in field}
                      for field in module[kind]] for kind in ("inputs", "outputs")},
        })

pack = json.dumps({"format": "xdocs.schema/v1", "name": args.name, "providers": providers, "modules": modules},
                  ensure_ascii=False, separators=(",", ":")).encode("utf-8")
if len(pack) > 32 * 1024 * 1024:
    parser.error("Pack exceeds 32 MiB. Build smaller provider packs.")
args.output.write_bytes(pack + b"\n")
