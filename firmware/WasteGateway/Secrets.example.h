#pragma once

// TEMPLATE: sao chép thành Secrets.h và điền giá trị của môi trường triển khai.
// Không commit mật khẩu/chứng thư riêng. Các placeholder không kết nối broker thật.
// Mỗi gateway cần tài khoản MQTT và ACL đúng gateway ID của nó.
constexpr char WIFI_SSID[] = "CHANGE_ME_WIFI_2G4";
constexpr char WIFI_PASSWORD[] = "CHANGE_ME";
constexpr char MQTT_HOST[] = "mqtt.example.com";
constexpr uint16_t MQTT_PORT = 8883;
constexpr char MQTT_USERNAME[] = "gw-001";
constexpr char MQTT_PASSWORD[] = "CHANGE_ME";

// CA gốc phải khớp chuỗi chứng thư broker. Placeholder sẽ làm TLS thất bại.
// Không dùng setInsecure() để bỏ kiểm tra chứng thư trong triển khai thật.
static const char MQTT_ROOT_CA[] PROGMEM = R"PEM(
PASTE_BROKER_ROOT_CA_PEM_HERE
)PEM";
