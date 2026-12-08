# IoT ingestion service

This service belongs to Firmware & IoT. It subscribes to telemetry and gateway status topics, validates wire payloads and provisioned relationships, writes schema-v2 documents to MongoDB, and publishes the application ACK only after telemetry storage succeeds. The gateway keeps retrying until that ACK arrives.

For the complete development stack, start from the repository root with `docker compose up -d --build`. Compose creates the `smartwaste_v2` schema. Run `docker compose run --rm api python -m smartwaste_backend.scripts.seed_demo` to provision 15 simulated bins before using `mock_publisher.py` (default device `bin-90101`). To run the consumer outside Docker, install this directory's `requirements.txt`, run `mql/01_schema.js`, then set `MQTT_HOST`, `MQTT_PORT`, `MQTT_TLS`, `MONGO_URI`, and `MONGO_DB`.

Backend reads `bins`, `bin_state`, `telemetry`, and registry collections directly. It does not use this service to query data and does not own MQTT ACK behavior.

The consumer waits for the broker's SUBACK before reporting successful subscriptions. A newly received telemetry message still requires an enabled device and an allowed gateway. If an ACK was lost before a device was disabled or reassigned, the original gateway may retry an already stored message: the consumer returns `duplicate` only when a majority-visible record has the same `message_id`, original `gateway_id`, and node content hash. This fallback never inserts a new message when route validation fails.
