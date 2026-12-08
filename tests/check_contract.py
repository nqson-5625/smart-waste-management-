"""Static contract checks for the telemetry fixtures and shared firmware headers."""

import copy
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator


PROJECT_ROOT = Path(__file__).resolve().parents[1]
INGESTION_ROOT = PROJECT_ROOT / "iot-ingestion"
sys.path.insert(0, str(INGESTION_ROOT))

from contract import validate, validate_status  # noqa: E402


schema_directory = INGESTION_ROOT / "schemas"
for schema_path in schema_directory.glob("*.json"):
    Draft202012Validator.check_schema(json.loads(schema_path.read_text()))

fixture_path = INGESTION_ROOT / "fixtures" / "scenarios.jsonl"
rows = [json.loads(line) for line in fixture_path.read_text().splitlines()]
for row in rows:
    validate(row["topic"], row["payload"])

for name in ("ack", "status_online", "status_offline"):
    schema_name = "ack" if name == "ack" else "status"
    schema_path = schema_directory / f"{schema_name}.schema.json"
    fixture_path = INGESTION_ROOT / "fixtures" / f"{name}.json"
    schema = json.loads(schema_path.read_text())
    fixture = json.loads(fixture_path.read_text())
    Draft202012Validator(schema).validate(fixture)
    if schema_name == "status":
        status_topic = (
            f"smartwaste/v1/gateways/{fixture['gateway_id']}/status"
        )
        validate_status(status_topic, fixture)

invalid_changes = (
    {"fill_pct": 101},
    {"quality": "timeout"},
    {"message_id": "bin-001-00000002-00000001"},
    {"sampled_at_ms": 0},
    {"alarm_active": "false"},
    {"unexpected": True},
)
for changes in invalid_changes:
    row = copy.deepcopy(rows[0])
    row["payload"].update(changes)
    try:
        validate(row["topic"], row["payload"])
    except Exception:
        pass
    else:
        raise AssertionError(f"Accepted invalid payload: {changes}")

unique_message_ids = {row["payload"]["message_id"] for row in rows}
assert len(rows) == 9 and len(unique_message_ids) == 7

shared_headers = {
    "WasteGateway": ("Protocol.h", "RadioConfig.h", "Capacity.h"),
    "SensorDiagnostics": (
        "Protocol.h",
        "Logic.h",
        "Sensor.h",
        "Capacity.h",
    ),
}
node_firmware = PROJECT_ROOT / "firmware" / "WasteNode"
for firmware_folder, header_names in shared_headers.items():
    for header_name in header_names:
        reference = (node_firmware / header_name).read_bytes()
        shared = (
            PROJECT_ROOT / "firmware" / firmware_folder / header_name
        ).read_bytes()
        assert reference == shared

# Config.h của từng thiết bị là file cục bộ, có thể khác nhau sau hiệu chuẩn.
# Kiểm tra các template bắt buộc có mặt trong source repository.
for sketch in ("WasteNode", "SensorDiagnostics", "WasteGateway"):
    template = PROJECT_ROOT / "firmware" / sketch / "Config.example.h"
    assert template.is_file()
assert (PROJECT_ROOT / "firmware" / "WasteGateway" / "Secrets.example.h").is_file()

print(
    "PASS: schemas, 9 replay messages/7 unique, status/ACK, invalid payload "
    "rejection, matching shared headers"
)
