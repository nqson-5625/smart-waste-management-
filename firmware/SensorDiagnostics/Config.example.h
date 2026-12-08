#pragma once

#include <stdint.h>
#include "Capacity.h"

// Số chân là GPIO của ESP32-C3 theo So_do_chan_IoT.pdf, không phải vị trí header.
constexpr int PIN_TRIG = 10;
constexpr int PIN_ECHO = 20;  // ECHO 5 V phải qua cầu chia áp 10k/15k trước GPIO20.
constexpr int PIN_SENSOR_POWER = -1;  // Cảm biến nối cố định với rail 5 V.
constexpr int PIN_LID = -1;  // Sơ đồ hiện tại không có công tắc nắp.

// Phải cấp ID riêng cho từng thùng trước khi nạp; không dùng trùng bin-001.
constexpr uint32_t DEVICE_NUMBER = 1;
// Kênh LoRa của node suy ra từ ID, phải khớp gateway được phân công.
constexpr uint32_t LORA_GATEWAY_NUMBER = sw::assignedGateway(DEVICE_NUMBER);
// Đổi phiên bản khi thay hiệu chuẩn/cấu hình để backend phân biệt dữ liệu.
constexpr uint16_t CONFIG_REV = 1;
constexpr uint16_t EMPTY_DISTANCE_MM = 1000;
constexpr uint16_t FULL_DISTANCE_MM = 100;  // Cần đo và hiệu chuẩn theo thùng thật.
constexpr uint32_t SAMPLE_INTERVAL_S = 60;
constexpr uint32_t REPORT_INTERVAL_S = 21600;  // Sáu giờ, tính từ cold boot và pha ID.
constexpr uint32_t ACK_WAIT_MS = 800;
constexpr uint8_t TX_ATTEMPTS = 2;
constexpr uint8_t NODE_QUEUE_SIZE = 4;
constexpr bool DEBUG_SERIAL = true;  // Tắt khi đo dòng tiêu thụ hoặc chạy pin.

// Chặn ngay lúc biên dịch các cấu hình không tạo được mức đầy hợp lệ.
static_assert(
    EMPTY_DISTANCE_MM > FULL_DISTANCE_MM && FULL_DISTANCE_MM >= 20,
    "Invalid calibration"
);
// Giữ chu kỳ đo đủ dài để cảm biến ổn định và không vượt chu kỳ báo cáo.
static_assert(
    SAMPLE_INTERVAL_S >= 5 && REPORT_INTERVAL_S >= SAMPLE_INTERVAL_S,
    "Invalid intervals"
);
// ID ngoài dải 200 sẽ không có gateway nhận; config_rev phải khác 0.
static_assert(
    DEVICE_NUMBER >= 1 && DEVICE_NUMBER <= sw::MAX_DEVICE_NUMBER && CONFIG_REV >= 1,
    "Invalid device identity/config version"
);
// GPIO3 đã cấp cho DIO0, GPIO20 cho ECHO; không tự bật tính năng chưa đấu dây.
static_assert(PIN_SENSOR_POWER < 0 && PIN_LID < 0,
              "This wiring has no free GPIO for sensor power or lid switch");
