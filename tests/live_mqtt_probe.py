"""Send one firmware-shaped telemetry message to a running MQTT ingestion stack.

This probes MQTT -> ingestion -> application ACK. Query MongoDB separately to
verify persistence; this script never represents physical sensor/LoRa testing.
"""

import argparse
import json
import sys
import time
from pathlib import Path
from threading import Event


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "iot-ingestion"))
from contract import validate  # noqa: E402
from mqtt_client import connect, make_client  # noqa: E402


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--boot-id", type=int, required=True)
    parser.add_argument("--seq", type=int, required=True)
    parser.add_argument("--expect", choices=("stored", "duplicate", "none"), required=True)
    parser.add_argument("--variant", choices=("valid", "invalid-route", "conflict"), default="valid")
    args = parser.parse_args()

    payload = json.loads(
        (ROOT / "iot-ingestion" / "fixtures" / "boot.json").read_text()
    )
    payload["boot_id"] = args.boot_id
    payload["seq"] = args.seq
    payload["message_id"] = f"bin-001-{args.boot_id:08x}-{args.seq:08x}"
    now_ms = int(time.time() * 1000)
    payload["gateway_received_at_ms"] = now_ms - 60_000
    payload["sampled_at_ms"] = now_ms - 60_000
    if args.variant == "invalid-route":
        payload["gateway_id"] = "gw-002"
    elif args.variant == "conflict":
        payload["distance_mm"] = 774
        payload["fill_pct"] = 25.1

    topic = "smartwaste/v1/devices/bin-001/telemetry"
    validate(topic, payload)
    ack_topic = f"smartwaste/v1/gateways/{payload['gateway_id']}/ack"
    connected = Event()
    ack_received = Event()
    observed = []
    client = make_client(f"smartwaste-probe-{time.time_ns()}")

    def on_connect(client, userdata, flags, reason_code, properties):
        if reason_code.is_failure:
            return
        client.subscribe(ack_topic, qos=1)
        connected.set()

    def on_message(client, userdata, message):
        try:
            ack = json.loads(message.payload)
        except (ValueError, UnicodeDecodeError):
            return
        if message.topic == ack_topic and ack.get("message_id") == payload["message_id"]:
            observed.append(ack.get("status"))
            ack_received.set()

    client.on_connect = on_connect
    client.on_message = on_message
    connect(client)
    client.loop_start()
    try:
        if not connected.wait(10):
            raise RuntimeError("MQTT connection or ACK subscription failed")
        info = client.publish(topic, json.dumps(payload), qos=0, retain=False)
        info.wait_for_publish(5)
        ack_received.wait(5)
    finally:
        client.disconnect()
        client.loop_stop()

    actual = observed[0] if observed else "none"
    print(f"message_id={payload['message_id']} expected={args.expect} actual={actual}")
    if actual != args.expect:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
