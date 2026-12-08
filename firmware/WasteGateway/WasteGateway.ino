// Gateway cầu nối LoRa P2P -> MQTT; đây không phải bộ thu LoRaWAN nhiều kênh.
// Wi-Fi/MQTT chạy trong FreeRTOS task riêng để vòng nhận LoRa ít bị chặn.
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_system.h>
#include <atomic>
#include <time.h>
#include <sys/time.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/semphr.h>

#include "Config.h"
#include "Protocol.h"
#include "RadioConfig.h"
#include "Secrets.h"

struct StoredMessage {
  // Bản ghi bền vững trong NVS: khung gốc và metadata lúc gateway nhận.
  uint32_t magic;
  uint32_t order;
  uint8_t wire[sw::WIRE_SIZE];
  int16_t rssi_dbm;
  int16_t snr_x10;
  uint64_t rx_epoch_ms;
  uint32_t rx_uptime_ms;
  uint32_t gateway_boot;
};

// Khai báo trước để bộ tiền xử lý Arduino không đặt prototype trước StoredMessage.
bool peekOldest(StoredMessage& message);
bool publishTelemetry(const StoredMessage& message);

Preferences storage;
// queueItems/used được chia sẻ giữa loop LoRa và task MQTT; mọi truy cập sửa đổi
// phải giữ queueMutex để không xóa/ghi đè bản tin khi task kia đang dùng.
StoredMessage queueItems[GATEWAY_QUEUE_SIZE]{};
bool used[GATEWAY_QUEUE_SIZE]{};
SemaphoreHandle_t queueMutex = nullptr;
uint32_t nextOrder = 0;
uint32_t gatewayBoot = 0;
std::atomic<uint32_t> invalidPackets{0};
std::atomic<uint32_t> queueFull{0};
std::atomic<uint32_t> storageErrors{0};
WiFiClient plainClient;
WiFiClientSecure tlsClient;
PubSubClient mqtt;
char ackTopic[100];
char statusTopic[100];
char clientId[64];
char gatewayId[7];


// Tạo khóa NVS q00..q31 cho một ô queue; key phải còn chỗ cho ký tự kết thúc.
void keyFor(int slot, char* key, size_t length) {
  snprintf(key, length, "q%02d", slot);
}

// Đọc thời gian epoch theo ms; trả 0 khi NTP chưa đồng bộ để không gán giờ giả.
uint64_t epochMs() {
  timeval currentTime;
  gettimeofday(&currentTime, nullptr);
  if (currentTime.tv_sec < 1704067200) {
    return 0;
  }

  return uint64_t(currentTime.tv_sec) * 1000 + currentTime.tv_usec / 1000;
}

// Chỉ chấp nhận node thuộc nhóm 25 ID của gateway này.
bool allowed(uint32_t deviceNumber) {
  return sw::assignedGateway(deviceNumber) == GATEWAY_NUMBER;
}

// Đếm số ô queue đang dùng dưới mutex, phục vụ status MQTT.
uint32_t depth() {
  xSemaphoreTake(queueMutex, portMAX_DELAY);
  uint32_t count = 0;
  for (bool isUsed : used) {
    if (isUsed) {
      ++count;
    }
  }
  xSemaphoreGive(queueMutex);
  return count;
}

// Dừng gateway khi NVS/queue/radio ở trạng thái không an toàn để tiếp tục ACK.
void fatal(const char* message) {
  Serial.println(message);
  while (true) {
    delay(1000);
  }
}

// Mở NVS, cố định số gateway, tăng boot_id và phục hồi các bản tin chưa được
// backend xác nhận. Bản ghi sai định dạng được giữ nguyên để xử lý thủ công.
void loadStorage() {
  if (!storage.begin("sw-gw", false)) {
    fatal("NVS open failed");
  }

  // Không đổi gateway ID trên board đã provision, tránh phát bản tin sai danh tính.
  const uint32_t storedGateway = storage.getUInt("gateway", 0);
  if (storedGateway && storedGateway != GATEWAY_NUMBER) {
    fatal("Gateway number changed: drain queue and reprovision NVS");
  }
  if (!storedGateway && GATEWAY_NUMBER != 1) {
    // Firmware cũ chưa lưu số gateway và luôn là gw-001.
    for (int slot = 0; slot < GATEWAY_QUEUE_SIZE; ++slot) {
      char key[8];
      keyFor(slot, key, sizeof(key));
      if (storage.getBytesLength(key)) {
        fatal("Legacy gw-001 queue must be drained before reassignment");
      }
    }
  }
  if (!storedGateway
      && storage.putUInt("gateway", GATEWAY_NUMBER) != sizeof(uint32_t)) {
    fatal("Gateway identity NVS write failed");
  }

  // boot_id của gateway tăng sau mỗi cold boot và được kèm vào metadata MQTT.
  uint32_t previousBoot = storage.getUInt("boot", 0);
  if (previousBoot == UINT32_MAX) {
    fatal("Gateway boot counter exhausted");
  }
  gatewayBoot = previousBoot + 1;
  if (storage.putUInt("boot", gatewayBoot) != sizeof(uint32_t)) {
    fatal("Gateway NVS write failed");
  }

  for (int slot = 0; slot < GATEWAY_QUEUE_SIZE; slot++) {
    char key[8];
    keyFor(slot, key, sizeof(key));

    // Kiểm tra magic, độ dài và CRC trước khi nhận một bản ghi là còn hiệu lực.
    size_t storedLength = storage.getBytesLength(key);
    if (!storedLength) {
      continue;
    }
    if (storedLength != sizeof(StoredMessage)) {
      fatal("Stored queue version mismatch: export before migration");
    }

    storage.getBytes(key, &queueItems[slot], sizeof(StoredMessage));
    sw::Frame frame;
    bool validFrame =
        sw::decode(queueItems[slot].wire, sw::WIRE_SIZE, frame) && frame.kind == 1;
    if (queueItems[slot].magic != 0x53574731 || !validFrame) {
      fatal("Corrupt queue record: service required; not erased");
    }

    used[slot] = true;
    if (queueItems[slot].order > nextOrder) {
      nextOrder = queueItems[slot].order;
    }
  }
}

// Ghi khung LoRa vào ô NVS trống; true chỉ khi đã lưu hoặc khung trùng đang nằm
// trong queue. Chỉ sau khi true, loop() mới gửi ACK radio cho node.
bool persistFrame(
    const sw::Frame& frame,
    const uint8_t* wire,
    int rssi,
    float snr
) {
  xSemaphoreTake(queueMutex, portMAX_DELAY);
  int freeSlot = -1;

  // Tìm ô trống và nhận diện retransmit bằng device/boot/seq.
  for (int slot = 0; slot < GATEWAY_QUEUE_SIZE; slot++) {
    if (!used[slot]) {
      if (freeSlot < 0) {
        freeSlot = slot;
      }
      continue;
    }

    sw::Frame existingFrame;
    sw::decode(queueItems[slot].wire, sw::WIRE_SIZE, existingFrame);
    if (sw::sameId(frame, existingFrame)) {
      xSemaphoreGive(queueMutex);
      return true;
    }
  }

  // Queue đầy: không ACK, để node áp dụng backoff và thử lại.
  if (freeSlot < 0) {
    ++queueFull;
    xSemaphoreGive(queueMutex);
    return false;
  }

  // Lưu cả khung gốc, RSSI/SNR và thời điểm nhận để MQTT có thể phát lại.
  StoredMessage message{};
  message.magic = 0x53574731;
  message.order = ++nextOrder;
  memcpy(message.wire, wire, sw::WIRE_SIZE);
  message.rssi_dbm = rssi;
  message.snr_x10 = int16_t(snr * 10);
  message.rx_epoch_ms = epochMs();
  message.rx_uptime_ms = millis();
  message.gateway_boot = gatewayBoot;

  char key[8];
  keyFor(freeSlot, key, sizeof(key));
  // Chỉ đánh dấu ô là used khi putBytes đã ghi đủ số byte vào NVS.
  bool saved = storage.putBytes(key, &message, sizeof(message)) == sizeof(message);
  if (saved) {
    queueItems[freeSlot] = message;
    used[freeSlot] = true;
  } else {
    ++storageErrors;
  }

  xSemaphoreGive(queueMutex);
  return saved;
}

// Sao chép bản tin có order nhỏ nhất; không xóa, vì còn chờ ACK ứng dụng.
bool peekOldest(StoredMessage& message) {
  xSemaphoreTake(queueMutex, portMAX_DELAY);
  int oldestSlot = -1;

  for (int slot = 0; slot < GATEWAY_QUEUE_SIZE; slot++) {
    if (
        used[slot]
        && (oldestSlot < 0 || queueItems[slot].order < queueItems[oldestSlot].order)
    ) {
      oldestSlot = slot;
    }
  }

  if (oldestSlot >= 0) {
    message = queueItems[oldestSlot];
  }
  xSemaphoreGive(queueMutex);
  return oldestSlot >= 0;
}

// Xóa bản tin khỏi NVS và RAM sau ACK "stored"/"duplicate" từ ingestion.
// ACK này xác nhận backend đã xử lý, khác với ACK radio gửi cho node.
void acknowledge(const char* messageId) {
  xSemaphoreTake(queueMutex, portMAX_DELAY);

  for (int slot = 0; slot < GATEWAY_QUEUE_SIZE; slot++) {
    if (!used[slot]) {
      continue;
    }

    sw::Frame frame;
    sw::decode(queueItems[slot].wire, sw::WIRE_SIZE, frame);
    char currentMessageId[48];
    sw::messageId(frame, currentMessageId, sizeof(currentMessageId));
    if (strcmp(messageId, currentMessageId) != 0) {
      continue;
    }

    char key[8];
    keyFor(slot, key, sizeof(key));
    // Chỉ xóa dấu used khi việc xóa NVS thành công để không mất dữ liệu.
    if (storage.remove(key)) {
      used[slot] = false;
      Serial.printf("MONGODB STORED %s\n", messageId);
    } else {
      ++storageErrors;
    }
    break;
  }

  xSemaphoreGive(queueMutex);
}

// Callback MQTT: xác thực topic, JSON, schema và status trước khi xóa queue.
void onMqtt(char* topic, uint8_t* payload, unsigned int length) {
  if (strcmp(topic, ackTopic) != 0 || length > 256) {
    return;
  }

  JsonDocument document;
  if (deserializeJson(document, payload, length)) {
    return;
  }
  if (document["schema_version"].as<int>() != 1) {
    return;
  }

  const char* messageId = document["message_id"] | "";
  const char* status = document["status"] | "";
  if (strlen(messageId) > 43) {
    return;
  }
  // Chỉ "stored"/"duplicate" là xác nhận cuối; lỗi backend phải giữ bản tin.
  if (strcmp(status, "stored") == 0 || strcmp(status, "duplicate") == 0) {
    acknowledge(messageId);
  }
}

// Chuyển một khung radio đã lưu thành JSON telemetry và publish QoS 0.
// Trả false nếu khung/JSON/publish lỗi; bản tin vẫn nằm trong NVS để thử lại.
bool publishTelemetry(const StoredMessage& message) {
  sw::Frame frame;
  if (!sw::decode(message.wire, sw::WIRE_SIZE, frame)) {
    return false;
  }

  char deviceId[24];
  char messageId[48];
  char topic[110];
  char firmwareVersion[24];
  // Topic và message_id được tạo từ ID trong khung, không từ dữ liệu MQTT đến.
  sw::deviceId(frame.device, deviceId, sizeof(deviceId));
  sw::messageId(frame, messageId, sizeof(messageId));
  snprintf(
      topic,
      sizeof(topic),
      "smartwaste/v1/devices/%s/telemetry",
      deviceId
  );
  snprintf(
      firmwareVersion,
      sizeof(firmwareVersion),
      "%u.%u.%u",
      frame.fw_major,
      frame.fw_minor,
      frame.fw_patch
  );

  JsonDocument document;
  document["schema_version"] = 1;
  document["message_id"] = messageId;
  document["device_id"] = deviceId;
  document["gateway_id"] = gatewayId;
  document["boot_id"] = frame.boot;
  document["seq"] = frame.seq;
  document["node_uptime_s"] = frame.uptime_s;
  document["sample_age_at_rx_s"] = frame.sample_age_s;
  document["reason"] = sw::reasonName(frame.reason);
  document["quality"] = sw::qualityName(frame.quality);

  // Khi cảm biến báo lỗi, không biến NA=65535 thành số đo giả ở JSON.
  if (frame.quality == sw::OK) {
    document["distance_mm"] = frame.distance_mm;
    document["fill_pct"] = frame.fill_x10 / 10.0;
  } else {
    document["distance_mm"] = nullptr;
    document["fill_pct"] = nullptr;
  }

  if (frame.battery_mv == sw::NA) {
    document["battery_mv"] = nullptr;
  } else {
    document["battery_mv"] = frame.battery_mv;
  }
  // Cờ known phân biệt "chưa biết" (null) với false thực sự.
  if (frame.flags & 8) {
    document["alarm_active"] = bool(frame.flags & 1);
  } else {
    document["alarm_active"] = nullptr;
  }
  if (frame.flags & 2) {
    document["lid_open"] = bool(frame.flags & 4);
  } else {
    document["lid_open"] = nullptr;
  }
  document["valid_samples"] = frame.valid_samples;
  document["config_rev"] = frame.config_rev;
  document["dropped_reports"] = frame.dropped;
  document["node_fw"] = firmwareVersion;
  document["gateway_fw"] = "1.0.0";
  document["rssi_dbm"] = message.rssi_dbm;
  document["snr_db"] = message.snr_x10 / 10.0;
  document["gateway_boot_id"] = message.gateway_boot;
  document["gateway_rx_uptime_ms"] = message.rx_uptime_ms;

  // Chỉ ước lượng thời điểm đo khi gateway đã đồng bộ NTP và tuổi mẫu hợp lệ.
  if (
      message.rx_epoch_ms
      && message.rx_epoch_ms >= uint64_t(frame.sample_age_s) * 1000
  ) {
    document["gateway_received_at_ms"] = message.rx_epoch_ms;
    document["sampled_at_ms"] =
        message.rx_epoch_ms - uint64_t(frame.sample_age_s) * 1000;
    document["time_quality"] = "gateway_estimated";
  } else {
    document["gateway_received_at_ms"] = nullptr;
    document["sampled_at_ms"] = nullptr;
    document["time_quality"] = "unsynced";
  }

  // Giới hạn kích thước payload trước khi serialize/publish qua PubSubClient.
  char json[1200];
  size_t jsonSize = measureJson(document);
  if (jsonSize >= sizeof(json)) {
    return false;
  }
  serializeJson(document, json, sizeof(json));
  // In đúng payload đã publish để theo dõi phép đo tại Serial Monitor.
  // QoS 0 chỉ xác nhận gửi vào client; ACK lưu MongoDB được in riêng.
  if (mqtt.publish(topic, json, false)) {
    Serial.printf("MQTT TELEMETRY %s\n", json);
    return true;
  }
  Serial.printf("MQTT PUBLISH FAILED %s\n", messageId);
  return false;
}

// Gửi trạng thái retained của gateway: queue, lỗi nhận/lưu và chất lượng Wi-Fi.
void publishStatus() {
  JsonDocument document;
  document["schema_version"] = 1;
  document["gateway_id"] = gatewayId;
  document["state"] = "online";
  document["gateway_fw"] = "1.0.0";
  document["gateway_boot_id"] = gatewayBoot;
  document["uptime_s"] = millis() / 1000;

  uint64_t currentTime = epochMs();
  if (currentTime) {
    document["reported_at_ms"] = currentTime;
  } else {
    document["reported_at_ms"] = nullptr;
  }

  document["queue_depth"] = depth();
  document["queue_capacity"] = GATEWAY_QUEUE_SIZE;
  document["invalid_packets"] = invalidPackets.load();
  document["queue_full_events"] = queueFull.load();
  document["storage_errors"] = storageErrors.load();
  document["wifi_rssi_dbm"] = WiFi.RSSI();

  char json[600];
  serializeJson(document, json, sizeof(json));
  mqtt.publish(statusTopic, json, true);
}

// Task mạng chạy liên tục: kết nối Wi-Fi/NTP/TLS/MQTT, xử lý ACK ứng dụng,
// phát lại bản cũ nhất và cập nhật status mà không chặn vòng nhận LoRa.
void networkTask(void*) {
  WiFi.mode(WIFI_STA);
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) {
    uint8_t reason = info.wifi_sta_disconnected.reason;
    Serial.printf("WiFi disconnected reason=%u (%s)\n", reason,
                  WiFi.STA.disconnectReasonName((wifi_err_reason_t)reason));
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t) {
    Serial.printf("WiFi connected ip=%s channel=%d rssi=%d\n",
                  WiFi.localIP().toString().c_str(), WiFi.channel(), WiFi.RSSI());
  }, ARDUINO_EVENT_WIFI_STA_GOT_IP);
  WiFi.setAutoReconnect(true);
#ifdef SW_GATEWAY_WIFI_TX_POWER
  // Đợi STA khởi động xong để đặt giới hạn trước lần xác thực đầu tiên.
  if (WiFi.STA.begin(false) && WiFi.setTxPower(SW_GATEWAY_WIFI_TX_POWER)) {
    Serial.printf("WiFi TX limit=%.2f dBm\n", static_cast<int>(WiFi.getTxPower()) / 4.0);
  } else {
    Serial.println("WiFi TX limit configuration failed");
  }
#endif
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, "pool.ntp.org", "time.google.com");

  // TLS chỉ kết nối khi NTP đã cho thời gian hợp lệ để kiểm tra chứng thư.
  if (USE_TLS) {
    tlsClient.setCACert(MQTT_ROOT_CA);
    tlsClient.setHandshakeTimeout(8);
    mqtt.setClient(tlsClient);
  } else {
    mqtt.setClient(plainClient);
  }

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqtt);
  if (!mqtt.setBufferSize(MQTT_BUFFER_SIZE)) {
    Serial.println("MQTT buffer allocation failed");
    vTaskDelete(nullptr);
  }
  mqtt.setKeepAlive(30);
  mqtt.setSocketTimeout(3);

  // Khoảng reconnect có jitter để nhiều gateway không đồng loạt vào broker.
  uint32_t nextConnect = 0;
  uint32_t lastPublish = 0;
  uint32_t lastStatus = 0;

  while (true) {
    uint32_t currentMillis = millis();
    if (WiFi.status() == WL_CONNECTED && (!USE_TLS || epochMs())) {
      if (
          !mqtt.connected()
          && int32_t(currentMillis - nextConnect) >= 0
      ) {
        nextConnect = currentMillis + 5000 + (esp_random() % 5000);
        // Last Will báo offline nếu gateway mất kết nối đột ngột.
        char will[160];
        snprintf(
            will,
            sizeof(will),
            "{\"schema_version\":1,\"gateway_id\":\"%s\","
            "\"state\":\"offline\"}",
            gatewayId
        );

        if (
            mqtt.connect(
                clientId,
                MQTT_USERNAME,
                MQTT_PASSWORD,
                statusTopic,
                1,
                true,
                will
            )
        ) {
          // Phải subscribe ACK trước khi coi kết nối là sẵn sàng xử lý queue.
          if (!mqtt.subscribe(ackTopic, 1)) {
            mqtt.disconnect();
          } else {
            publishStatus();
            lastStatus = millis();
            lastPublish = millis() - MQTT_RETRY_MS;
          }
        } else {
          Serial.printf("MQTT connect state=%d\n", mqtt.state());
        }
      }

      if (mqtt.connected()) {
        mqtt.loop();
        currentMillis = millis();

        // Chỉ phát một bản cũ nhất mỗi nhịp; chờ ACK rồi mới xóa queue.
        if (uint32_t(currentMillis - lastPublish) >= MQTT_RETRY_MS) {
          StoredMessage message;
          if (peekOldest(message)) {
            publishTelemetry(message);
          }
          lastPublish = currentMillis;
        }

        if (uint32_t(currentMillis - lastStatus) >= STATUS_INTERVAL_MS) {
          publishStatus();
          lastStatus = currentMillis;
        }
      }
    }

    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

// Khởi động mutex, phục hồi NVS, dựng topic/ID và chạy radio cùng task mạng.
void setup() {
  Serial.begin(115200);
  delay(250);

  queueMutex = xSemaphoreCreateMutex();
  if (!queueMutex) {
    fatal("Mutex allocation failed");
  }
  loadStorage();

  // ID gateway được suy ra từ GATEWAY_NUMBER để tránh lệch topic và dải node.
  snprintf(gatewayId, sizeof(gatewayId), "gw-%03lu",
           (unsigned long)GATEWAY_NUMBER);

  snprintf(
      ackTopic,
      sizeof(ackTopic),
      "smartwaste/v1/gateways/%s/ack",
      gatewayId
  );
  snprintf(
      statusTopic,
      sizeof(statusTopic),
      "smartwaste/v1/gateways/%s/status",
      gatewayId
  );
  snprintf(clientId, sizeof(clientId), "smartwaste-%s", gatewayId);

  if (!startRadio()) {
    fatal("LoRa init failed: check SX1276, 3V3, SPI pins");
  }
  if (
      xTaskCreate(networkTask, "network", 12288, nullptr, 1, nullptr)
      != pdPASS
  ) {
    fatal("Network task allocation failed");
  }

  Serial.printf("READY %s pending=%lu\n", gatewayId, (unsigned long)depth());
}

// Vòng nhận radio: kiểm tra khung và nhóm node, lưu NVS, rồi mới trả ACK.
void loop() {
  int packetSize = LoRa.parsePacket();
  if (!packetSize) {
    delay(2);
    return;
  }

  int rssi = LoRa.packetRssi();
  float snr = LoRa.packetSnr();
  uint8_t wire[sw::WIRE_SIZE];
  size_t wireLength = 0;
  // Đọc hết FIFO dù khung dài; chỉ giữ tối đa WIRE_SIZE để tránh tràn mảng.
  while (LoRa.available()) {
    int byteValue = LoRa.read();
    if (wireLength < sizeof(wire)) {
      wire[wireLength++] = uint8_t(byteValue);
    }
  }

  sw::Frame frame;
  // Chặn khung sai CRC/schema và node không thuộc gateway trước khi ghi NVS.
  bool validPacket =
      packetSize == int(sw::WIRE_SIZE)
      && sw::decode(wire, wireLength, frame)
      && frame.kind == 1
      && allowed(frame.device);
  if (!validPacket) {
    ++invalidPackets;
    return;
  }

  // Không ACK nếu queue đầy/NVS lỗi; node sẽ retry theo lịch của nó.
  if (!persistFrame(frame, wire, rssi, snr)) {
    Serial.println("NO ACK: queue full or NVS error");
    return;
  }

  delay(20);  // Chờ node chuyển từ TX sang RX sau lần phát đồng bộ.
  // ACK radio sao chép khung gốc và đổi kind=2, nên node kiểm tra cùng ID.
  frame.kind = 2;
  sw::encode(frame, wire);
  if (LoRa.beginPacket()) {
    LoRa.write(wire, sizeof(wire));
    LoRa.endPacket();
  }

  char messageId[48];
  sw::messageId(frame, messageId, sizeof(messageId));
  Serial.printf("PERSISTED %s RSSI=%d SNR=%.1f\n", messageId, rssi, snr);
}
