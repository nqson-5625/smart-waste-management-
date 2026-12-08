"""Self-contained seed of 15 simulated bins in the new Bạch Mai ward.

Run: python -m smartwaste_backend.scripts.seed_demo
"""

import os
from datetime import datetime, timezone

from ..core.db import get_database
from ..core.security import hash_password

GATEWAY_ID = "gw-simulator"
WARD_CODE = "00292"
ACTOR = "usr-admin"
INSTALLED_AT = datetime(2026, 10, 1, tzinfo=timezone.utc)
SEED_NOTE = "Thùng mô phỏng (seed_demo)"

# Names, addresses and coordinates synchronized from the current bins collection.
# name, street, latitude, longitude, fill percentage, waste type
# None exercises the map's "chưa có dữ liệu" state.
BINS = (
    ("Cổng Parabol Đại học Bách khoa", "Đại Cồ Việt", 21.005101250043474, 105.84155666818336, 8, "general"),
    ("Phố Lê Thanh Nghị", "KFC Lê Thanh Nghị", 21.001888118235964, 105.84431934346868, 15, "recyclable"),
    ("Phố Tạ Quang Bửu", "A1-5 Bách Khoa, Tạ Quang Bửu", 21.00446624139203, 105.84725475291636, 4, "organic"),
    ("Ngã ba Trần Đại Nghĩa - Đại Cồ Việt", "Trần Đại Nghĩa", 21.00751105353447, 105.84396314581683, 19, "general"),
    ("Ngõ Quỳnh", "Bạch Mai", 21.00571922908343, 105.8511643408747, 20, "general"),
    ("Phố Hồng Mai", "Hồng Mai", 20.998821155516424, 105.85030174235727, 39, "organic"),
    ("Phố 8/3", "Phố 8/3", 20.99893834627212, 105.86167860021308, 55, "recyclable"),
    ("Công viên Tuổi trẻ", "Võ Thị Sáu", 21.005461821611185, 105.85497951487925, 68, "general"),
    ("Phố Quỳnh Lôi", "Quỳnh Lôi", 21.002754508772142, 105.85964226725994, 79, "general"),
    ("Phố Thanh Nhàn", "Thanh Nhàn", 21.003145134074014, 105.85095191005169, 80, "organic"),
    ("Phố Quỳnh Mai", "Quỳnh Mai", 21.001096843872197, 105.86145007613595, 86, "general"),
    ("Ngõ Hòa Bình 7", "Hòa Bình 7", 20.99528735933289, 105.85575306418835, 92, "hazardous"),
    ("Ngã tư Minh Khai - Bạch Mai", "Minh Khai", 20.99583225861721, 105.84995841993079, 97, "general"),
    ("Phố Vọng", "Phố Vọng", 20.997214530735526, 105.84272718442664, 100, "recyclable"),
    ("Ngõ Tự do", "Trần Đại Nghĩa", 20.998192129864293, 105.84669256213604, None, "general"),
)

DEMO_USERS = (
    ("usr-admin", "admin@smartwaste.local", "Quản trị viên", ["admin"]),
    ("usr-collector", "collector@smartwaste.local", "Nhân viên thu gom", ["collector"]),
)


def insert_if_missing(collection, document):
    collection.update_one({"_id": document["_id"]}, {"$setOnInsert": document}, upsert=True)


def seed_users(database, now):
    password = os.environ.get("DEMO_PASSWORD", "")
    if not password:
        return
    if len(password) < 8:
        raise SystemExit("DEMO_PASSWORD must be at least 8 characters")
    for user_id, email, display_name, roles in DEMO_USERS:
        insert_if_missing(database.users, {
            "_id": user_id, "email_normalized": email,
            "display_name": display_name, "password_hash": hash_password(password),
            "roles": roles, "status": "active", "phone": None,
            "last_login_at": None, "created_at": now, "updated_at": now,
        })


def seed_bin(database, index, item, now):
    name, street, lat, lng, fill, waste_type = item
    bin_id = f"WB-{100 + index}"
    device_id = f"bin-{90100 + index}"
    assignment_id = f"asgn-{device_id}-1"
    message_id = f"{device_id}-00000001-00000001"

    existing = database.bins.find_one({"_id": bin_id}, {"notes": 1})
    if existing and existing.get("notes") != SEED_NOTE:
        raise RuntimeError(f"{bin_id} already exists and is not a demo bin")
    location_fields = {
        "name": name, "address": f"{street}, phường Bạch Mai, Hà Nội",
        "ward_code": WARD_CODE,
        "location": {"type": "Point", "coordinates": [lng, lat]},
        "waste_type": waste_type, "capacity_l": 240,
    }
    insert_if_missing(database.bins, {
        "_id": bin_id, "code": bin_id, **location_fields,
        "status": "active", "environment": "field", "assignment_version": 1,
        "notes": SEED_NOTE, "created_at": now, "updated_at": now,
    })
    database.bins.update_one({"_id": bin_id, "notes": SEED_NOTE},
                             {"$set": {**location_fields, "updated_at": now}})
    insert_if_missing(database.devices, {
        "_id": device_id, "hardware_model": "Simulated ESP32-C3",
        "serial_number": None, "firmware_version": "1.0.0",
        "gateway_ids": [GATEWAY_ID], "enabled": True, "lifecycle": "installed",
        "applied_config_rev": 1,
        "sensors": [{"sensor_id": "level-01", "type": "ultrasonic",
                     "model": "HC-SR04", "status": "active"}],
        "commissioned_at": INSTALLED_AT, "notes": "Thiết bị mô phỏng (seed_demo)",
        "created_at": now, "updated_at": now,
    })
    insert_if_missing(database.device_configs, {
        "_id": f"{device_id}:1", "device_id": device_id, "config_rev": 1,
        "sensor_id": "level-01", "empty_distance_mm": 1000,
        "full_distance_mm": 100, "sample_interval_s": 60,
        "report_interval_s": 21600, "full_threshold_pct": 80,
        "clear_threshold_pct": 70, "confirm_cycles": 2,
        "status": "verified", "verified_at": now, "created_by": ACTOR,
        "created_at": now, "note": "Hiệu chuẩn mô phỏng (seed_demo)",
    })
    insert_if_missing(database.device_assignments, {
        "_id": assignment_id, "device_id": device_id, "bin_id": bin_id,
        "assignment_version": 1, "active": True, "installed_at": INSTALLED_AT,
        "removed_at": None, "installed_by": ACTOR, "removed_by": None,
        "reason": "Simulated install (seed_demo)", "created_at": now,
    })

    # API only displays a fill level when a recent trusted last_good exists.
    has_data = fill is not None
    state_fields = {
        "latest_boot_id": 1 if has_data else 0,
        "latest_seq": 1 if has_data else 0,
        "latest_message_id": message_id if has_data else None,
        "latest_quality": "ok" if has_data else "unknown",
        "latest_sampled_at": now if has_data else None,
        "latest_received_at": now if has_data else None,
        "last_contact_at": now if has_data else None,
        "last_good": ({
            "message_id": message_id, "fill_pct": fill,
            "distance_mm": round(1000 - 9 * fill),
            "sampled_at": now, "received_at": now,
            "time_quality": "gateway_estimated",
        } if has_data else None),
        "alarm_active": fill >= 80 if has_data else None,
        "updated_at": now,
    }
    insert_if_missing(database.bin_state, {
        "_id": bin_id, "device_id": device_id, "assignment_id": assignment_id,
        "assignment_version": 1, **state_fields,
    })
    # Reruns refresh the demo sample, but preserve subsequent MQTT telemetry.
    database.bin_state.update_one(
        {"_id": bin_id, "latest_message_id": {"$in": [None, message_id]}},
        {"$set": state_fields},
    )


def main():
    database = get_database()
    if not database.schema_migrations.find_one({"_id": "schema-v2_0_0"}):
        raise SystemExit("MongoDB schema v2 is missing; run db-schema first")
    now = datetime.now(timezone.utc)
    seed_users(database, now)
    insert_if_missing(database.gateways, {
        "_id": GATEWAY_ID, "name": "Bạch Mai demo gateway",
        "location": None, "enabled": True, "firmware_version": "1.0.0",
        "status": "unknown", "status_reported_at": None,
        "last_received_at": None, "boot_id": None, "queue_depth": None,
        "queue_capacity": 32, "invalid_packets": None,
        "queue_full_events": None, "storage_errors": None,
        "wifi_rssi_dbm": None, "created_at": now, "updated_at": now,
    })
    for index, item in enumerate(BINS, start=1):
        seed_bin(database, index, item, now)
    print("Ready: 15 Bạch Mai demo bins WB-101..WB-115 "
          "(4 empty, 5 mid, 5 full, 1 no data)")


if __name__ == "__main__":
    main()
