#pragma once

#include <stddef.h>
#include <stdint.h>
#include "Capacity.h"

// Bỏ chú thích để đặt giới hạn công suất phát riêng cho bo đã kiểm tra.
// #define SW_GATEWAY_WIFI_TX_POWER WIFI_POWER_8_5dBm

// TEMPLATE: đặt số 1..8 riêng cho mỗi gateway trước khi Verify/Upload.
constexpr uint32_t GATEWAY_NUMBER = 0;
constexpr uint32_t LORA_GATEWAY_NUMBER = GATEWAY_NUMBER;
static_assert(GATEWAY_NUMBER >= 1 && GATEWAY_NUMBER <= sw::GATEWAY_COUNT,
              "Gateway number is outside the 200-node deployment");
constexpr uint8_t GATEWAY_QUEUE_SIZE = 32;
// Queue phải chứa ít nhất một bản tin từ mỗi node của nhóm khi MQTT gián đoạn.
static_assert(GATEWAY_QUEUE_SIZE >= sw::NODES_PER_GATEWAY,
              "Queue must hold at least one report per assigned node");
// Khoảng cách giữa hai lần thử publish, nhịp status và bộ đệm JSON/MQTT.
constexpr uint32_t MQTT_RETRY_MS = 10000;
constexpr uint32_t STATUS_INTERVAL_MS = 60000;
constexpr size_t MQTT_BUFFER_SIZE = 1536;
constexpr bool USE_TLS = true;  // Chỉ tắt khi thử trong LAN kín với cổng 1883.
