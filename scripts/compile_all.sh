#!/usr/bin/env bash
set -euo pipefail
root_dir="$(cd "$(dirname "$0")/.." && pwd)"
# Chỉ compile, không nạp; cần arduino-cli và các file cấu hình cục bộ.
for local_header in \
  firmware/SensorDiagnostics/Config.h \
  firmware/WasteNode/Config.h \
  firmware/WasteGateway/Config.h \
  firmware/WasteGateway/Secrets.h; do
  if [[ ! -f "$root_dir/$local_header" ]]; then
    echo "Thiếu $local_header; sao chép file .example.h tương ứng và điền cấu hình trước khi compile." >&2
    exit 1
  fi
done
index_url='https://espressif.github.io/arduino-esp32/package_esp32_index.json'
arduino-cli core update-index --additional-urls "$index_url"
arduino-cli core install esp32:esp32@3.3.1 --additional-urls "$index_url"
arduino-cli lib install 'LoRa@0.8.0' 'ArduinoJson@7.4.2' 'PubSubClient@2.8'
for sketch in SensorDiagnostics WasteNode WasteGateway; do
  arduino-cli compile --fqbn 'esp32:esp32:esp32c3:CDCOnBoot=cdc' "$root_dir/firmware/$sketch"
done
