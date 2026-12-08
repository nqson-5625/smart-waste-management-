"""Exercise the real ingestion functions with an in-memory storage boundary.

The consumer script connects to MongoDB and MQTT during import. Extracting its
function definitions lets this test run the production validation/ACK path
without silently claiming that a real database or broker was exercised.
"""

import ast
import copy
import hashlib
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[1]
INGESTION = ROOT / "iot-ingestion"
sys.path.insert(0, str(INGESTION))
from contract import validate  # noqa: E402


class DuplicateKeyError(Exception):
    pass


class TelemetryCollection:
    def __init__(self):
        self.documents = {}
        self.fail_writes = False

    def update_one(self, query, update, upsert=False):
        assert upsert and set(update) == {"$setOnInsert"}
        if self.fail_writes:
            raise ConnectionError("simulated MongoDB write failure")
        message_id = query["_id"]
        if message_id in self.documents:
            return SimpleNamespace(upserted_id=None)
        self.documents[message_id] = copy.deepcopy(update["$setOnInsert"])
        return SimpleNamespace(upserted_id=message_id)

    def find_one(self, query, projection):
        document = self.documents.get(query["_id"])
        return (
            {key: document[key] for key, include in projection.items()
             if include and key in document}
            if document else None
        )


class RegistryCollection:
    def __init__(self, known):
        self.known = known

    def find_one(self, query, projection):
        item = self.known.get(query["_id"])
        if item and query.get("enabled") is True:
            return item if item.get("enabled") else None
        return item


class AssignmentCursor:
    def limit(self, count):
        assert count == 2
        return iter([{"_id": "asgn-bin-001-1", "bin_id": "WB-001"}])


class AssignmentsCollection:
    def find_one(self, query, projection):
        return None  # No installation/removal within the boundary window.

    def find(self, query, projection):
        assert query["device_id"] == "bin-001"
        return AssignmentCursor()


class MqttClient:
    def __init__(self):
        self.published = []

    def publish(self, topic, payload, qos, retain):
        assert qos == 1 and retain is False
        self.published.append((topic, json.loads(payload)))
        return SimpleNamespace(rc=0)


def load_consumer_functions():
    """Compile selected production functions without running module startup."""
    source = ast.parse((INGESTION / "consumer.py").read_text(encoding="utf-8"))
    names = {
        "utc_now",
        "epoch_ms_to_datetime",
        "parse_json_payload",
        "node_content_hash",
        "resolve_assignment",
        "require_registered_route",
        "build_telemetry_document",
        "store_telemetry",
        "handle_telemetry",
        "on_connect",
        "on_subscribe",
    }
    functions = [
        node for node in source.body
        if isinstance(node, ast.FunctionDef) and node.name in names
    ]
    assert {node.name for node in functions} == names

    telemetry = TelemetryCollection()
    mqtt = MqttClient()
    database = SimpleNamespace(
        telemetry=telemetry,
        devices=RegistryCollection({
            "bin-001": {"enabled": True, "gateway_ids": ["gw-001"]}
        }),
        gateways=RegistryCollection({"gw-001": {"enabled": True}}),
        device_assignments=AssignmentsCollection(),
    )
    namespace = {
        "hashlib": hashlib,
        "json": json,
        "datetime": datetime,
        "timedelta": timedelta,
        "timezone": timezone,
        "DuplicateKeyError": DuplicateKeyError,
        "validate": validate,
        "database": database,
        "majority_telemetry": telemetry,
        "mqtt_client": mqtt,
        "DATABASE_SCHEMA_VERSION": 2,
        "ASSIGNMENT_BOUNDARY_WINDOW": timedelta(seconds=120),
        "TRANSPORT_FIELDS": {
            "gateway_id", "gateway_fw", "rssi_dbm", "snr_db",
            "gateway_boot_id", "gateway_rx_uptime_ms",
            "gateway_received_at_ms", "sampled_at_ms", "time_quality",
            "sample_age_at_rx_s",
        },
        "TELEMETRY_TOPIC": "smartwaste/v1/devices/+/telemetry",
        "STATUS_TOPIC": "smartwaste/v1/gateways/+/status",
        "MQTT_ERR_SUCCESS": 0,
        "logging": SimpleNamespace(
            info=lambda *args, **kwargs: None,
            error=lambda *args, **kwargs: None,
        ),
    }
    module = ast.fix_missing_locations(ast.Module(body=functions, type_ignores=[]))
    exec(compile(module, str(INGESTION / "consumer.py"), "exec"), namespace)
    return namespace, telemetry, mqtt


def deliver(handle, row):
    """Feed a fixture through the same MQTT message shape used by Paho."""
    message = SimpleNamespace(
        topic=row["topic"],
        payload=json.dumps(row["payload"]).encode("utf-8"),
        retain=False,
    )
    handle(message)


def expect_rejected(handle, row, mqtt):
    """Assert that a rejected message does not cause an application ACK."""
    previous = len(mqtt.published)
    try:
        deliver(handle, row)
    except (ValueError, ConnectionError):
        pass
    else:
        raise AssertionError("Expected the ingestion path to reject this message")
    assert len(mqtt.published) == previous


def main():
    namespace, telemetry, mqtt = load_consumer_functions()
    handle = namespace["handle_telemetry"]
    fixture = INGESTION / "fixtures" / "scenarios.jsonl"
    rows = [json.loads(line) for line in fixture.read_text().splitlines()]
    for row in rows:
        deliver(handle, row)

    assert len(rows) == 9 and len(telemetry.documents) == 7
    assert len(mqtt.published) == 9
    assert [ack[1]["status"] for ack in mqtt.published].count("stored") == 7
    assert [ack[1]["status"] for ack in mqtt.published].count("duplicate") == 2
    assert all(topic == "smartwaste/v1/gateways/gw-001/ack"
               for topic, _ in mqtt.published)
    assert telemetry.documents[rows[2]["payload"]["message_id"]]["bin_id"] == "WB-001"
    assert telemetry.documents[rows[4]["payload"]["message_id"]]["fill_pct"] is None

    conflict = copy.deepcopy(rows[0])
    conflict["payload"]["distance_mm"] = 774
    conflict["payload"]["fill_pct"] = 25.1
    expect_rejected(handle, conflict, mqtt)

    unregistered = copy.deepcopy(rows[0])
    unregistered["payload"]["gateway_id"] = "gw-002"
    expect_rejected(handle, unregistered, mqtt)

    telemetry.fail_writes = True
    failed_write = copy.deepcopy(rows[0])
    failed_write["payload"]["seq"] = 99
    failed_write["payload"]["message_id"] = "bin-001-00000001-00000063"
    expect_rejected(handle, failed_write, mqtt)
    assert failed_write["payload"]["message_id"] not in telemetry.documents

    # An ACK lost before device retirement must not strand an already stored
    # message in the old gateway's durable queue.
    telemetry.fail_writes = False
    namespace["database"].devices.known["bin-001"]["enabled"] = False
    deliver(handle, rows[0])
    assert mqtt.published[-1][1]["status"] == "duplicate"

    namespace["database"].devices.known["bin-001"]["enabled"] = True
    namespace["database"].devices.known["bin-001"]["gateway_ids"] = ["gw-002"]
    deliver(handle, rows[0])
    assert mqtt.published[-1][1]["status"] == "duplicate"
    expect_rejected(handle, failed_write, mqtt)

    # A rejected SUBACK or a failed subscribe request must not look ready.
    disconnected = []
    client = SimpleNamespace(
        subscribe=lambda topics: (0, 1),
        disconnect=lambda: disconnected.append(True),
    )
    namespace["on_connect"](client, None, None,
                            SimpleNamespace(is_failure=False), None)
    namespace["on_subscribe"](
        client, None, 1,
        [SimpleNamespace(is_failure=False), SimpleNamespace(is_failure=False)],
        None,
    )
    assert not disconnected
    namespace["on_subscribe"](
        client, None, 2,
        [SimpleNamespace(is_failure=True)], None,
    )
    assert disconnected == [True]

    print("PASS: 9 deliveries, 7 stored, 2 duplicate ACK, mapping/null, "
          "conflict/route/write failure without ACK, retired-route retry "
          "ACK, MQTT subscription checks (in-memory boundary)")


if __name__ == "__main__":
    main()
