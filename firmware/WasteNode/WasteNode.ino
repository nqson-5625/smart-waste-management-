// Node ESP32-C3 đọc HC-SR04, gửi LoRa P2P rồi ngủ sâu để tiết kiệm pin.
#include <Arduino.h>
#include <Preferences.h>
#include <esp_sleep.h>
#include <esp_system.h>
#include <sys/time.h>

#include "Config.h"
#include "Logic.h"
#include "Protocol.h"
#include "RadioConfig.h"
#include "Sensor.h"

// RTC_DATA_ATTR giữ trạng thái qua timer wake/deep sleep, nhưng mất khi tắt nguồn.
RTC_DATA_ATTR uint32_t rtcMagic = 0;
RTC_DATA_ATTR uint32_t bootId = 0;
RTC_DATA_ATTR uint32_t sequence = 0;
RTC_DATA_ATTR int64_t bootUs = 0;
RTC_DATA_ATTR int64_t nextReportUs = 0;
RTC_DATA_ATTR int64_t nextRetryUs = 0;
RTC_DATA_ATTR sw::Alarm alarmState = {false, false, 0, 0};
RTC_DATA_ATTR uint8_t queueCount = 0;
RTC_DATA_ATTR uint8_t failCycles = 0;
RTC_DATA_ATTR uint8_t badCount = 0;
RTC_DATA_ATTR uint8_t goodCount = 0;
RTC_DATA_ATTR bool healthGood = true;
RTC_DATA_ATTR uint16_t droppedReports = 0;
RTC_DATA_ATTR uint8_t pending[NODE_QUEUE_SIZE][sw::WIRE_SIZE];

bool radioReady = false;

// Trả thời gian hệ thống theo micro giây; vẫn tiến khi ESP32 ngủ sâu bằng RTC.
int64_t nowUs() {
  timeval currentTime;
  gettimeofday(&currentTime, nullptr);
  return int64_t(currentTime.tv_sec) * 1000000 + currentTime.tv_usec;
}

// Số giây từ cold boot hiện tại, dùng làm mốc cho tuổi của phép đo.
uint32_t uptimeS() {
  return uint32_t((nowUs() - bootUs) / 1000000);
}

// Dừng node ở trạng thái lỗi không thể tự khôi phục, tránh gửi ID/seq sai.
void fatal(const char* message) {
  Serial.println(message);
  Serial.flush();
  while (true) {
    delay(1000);
  }
}

// Bỏ bản tin cũ nhất trong queue RTC; các bản tin sau dịch lên một vị trí.
void removeOldest() {
  for (uint8_t index = 1; index < queueCount; index++) {
    memcpy(pending[index - 1], pending[index], sw::WIRE_SIZE);
  }

  if (queueCount) {
    --queueCount;
  }
}

// Tạo khung telemetry từ phép đo và đưa vào queue chờ ACK của gateway.
// Queue đầy sẽ bỏ bản cũ nhất và tăng bộ đếm mất báo cáo.
void enqueue(const sw::Measurement& measurement, uint8_t reason) {
  if (queueCount >= NODE_QUEUE_SIZE) {
    removeOldest();
    if (droppedReports < 65535) {
      ++droppedReports;
    }
  }

  // Tránh seq quay vòng và tái sử dụng message_id trong cùng boot_id.
  if (sequence == UINT32_MAX) {
    ESP.restart();
  }

  sw::Frame frame;
  frame.device = DEVICE_NUMBER;
  frame.boot = bootId;
  frame.seq = ++sequence;
  frame.uptime_s = uptimeS();
  frame.distance_mm = measurement.distance_mm;
  frame.fill_x10 = measurement.fill_x10;
  frame.quality = measurement.quality;
  frame.valid_samples = measurement.valid_samples;
  frame.reason = reason;
  // Các bit biểu diễn trạng thái cảnh báo/nắp và mức độ đã biết của chúng.
  frame.flags = (alarmState.active ? 1 : 0) | (PIN_LID >= 0 ? 2 : 0)
      | (measurement.quality == sw::LID_OPEN ? 4 : 0)
      | (alarmState.known ? 8 : 0);
  frame.config_rev = CONFIG_REV;
  frame.dropped = droppedReports;

  sw::encode(frame, pending[queueCount++]);
  // Sự kiện cần gửi sớm; boot/periodic giữ lịch giãn phát hoặc backoff hiện có.
  if (reason != sw::PERIODIC && reason != sw::BOOT) {
    nextRetryUs = 0;
  }

  if (DEBUG_SERIAL) {
    char messageId[48];
    sw::messageId(frame, messageId, sizeof(messageId));
    Serial.printf(
        "QUEUED %s reason=%s quality=%s distance=%u fill_x10=%u pending=%u\n",
        messageId,
        sw::reasonName(reason),
        sw::qualityName(measurement.quality),
        measurement.distance_mm,
        measurement.fill_x10,
        queueCount
    );
  }
}

// Gửi bản đầu queue tối đa TX_ATTEMPTS lần và chỉ thành công khi nhận ACK đúng ID.
// ACK radio xác nhận gateway đã ghi queue, chưa xác nhận MongoDB lưu thành công.
bool transmitOldest() {
  sw::Frame frame;
  if (!sw::decode(pending[0], sw::WIRE_SIZE, frame)) {
    removeOldest();
    return false;
  }

  for (uint8_t attempt = 0; attempt < TX_ATTEMPTS; attempt++) {
    delay(50 + esp_random() % 451);  // Jitter giảm va chạm khi nhiều node cùng thử lại.
    // Cập nhật tuổi mẫu lúc phát lại để gateway suy ra thời điểm đo.
    frame.sample_age_s = uptimeS() - frame.uptime_s;

    uint8_t wire[sw::WIRE_SIZE];
    sw::encode(frame, wire);
    if (!LoRa.beginPacket()) {
      continue;
    }

    // LoRa.endPacket() phát đồng bộ; sau đó mới bắt đầu cửa sổ chờ ACK.
    LoRa.write(wire, sizeof(wire));
    LoRa.endPacket();

    uint32_t start = millis();
    while (uint32_t(millis() - start) < ACK_WAIT_MS) {
      int packetSize = LoRa.parsePacket();
      if (packetSize) {
        uint8_t reply[sw::WIRE_SIZE];
        size_t replyLength = 0;
        while (LoRa.available()) {
          int byteValue = LoRa.read();
          if (replyLength < sizeof(reply)) {
            reply[replyLength++] = uint8_t(byteValue);
          }
        }

        // Phải khớp độ dài, CRC, loại ACK và bộ ba device/boot/seq.
        sw::Frame acknowledgement;
        if (
            packetSize == int(sizeof(reply))
            && sw::decode(reply, replyLength, acknowledgement)
            && acknowledgement.kind == 2
            && sw::sameId(frame, acknowledgement)
        ) {
          return true;
        }
      }

      delay(2);
    }
  }

  return false;
}

// Một lần chạy sau boot hoặc timer wake: đo, cập nhật sự kiện, gửi rồi ngủ tiếp.
// loop() không làm việc vì deep sleep khởi động lại chương trình mỗi chu kỳ.
void setup() {
  if (DEBUG_SERIAL) {
    Serial.begin(115200);
    delay(150);  // Không chờ máy tính USB để node vẫn chạy độc lập.
  }

  // RTC chỉ đáng tin khi thức từ timer và magic còn đúng; trường hợp khác là cold boot.
  const bool cold =
      esp_sleep_get_wakeup_cause() != ESP_SLEEP_WAKEUP_TIMER
      || rtcMagic != 0x53574E31;
  if (cold) {
    Preferences preferences;
    if (!preferences.begin("sw-node", false)) {
      fatal("NVS open failed");
    }

    // NVS giữ boot_id qua mất nguồn để message_id không trùng giữa các phiên.
    uint32_t previousBootId = preferences.getUInt("boot", 0);
    if (previousBootId == UINT32_MAX) {
      fatal("Boot counter exhausted; reprovision identity");
    }

    bootId = previousBootId + 1;
    if (preferences.putUInt("boot", bootId) != sizeof(uint32_t)) {
      fatal("NVS boot write failed");
    }
    preferences.end();

    // Cold boot xóa queue RTC cũ và trạng thái cảnh báo chưa được xác nhận.
    rtcMagic = 0x53574E31;
    sequence = 0;
    queueCount = 0;
    failCycles = 0;
    droppedReports = 0;
    alarmState = sw::Alarm{};
    healthGood = true;
    badCount = goodCount = 0;
    bootUs = nowUs();
    // Pha theo ID dàn đều báo cáo định kỳ; boot được dời tối đa 10 phút.
    nextReportUs = bootUs + int64_t(REPORT_INTERVAL_S
        + sw::reportPhaseS(DEVICE_NUMBER, REPORT_INTERVAL_S)) * 1000000;
    nextRetryUs = bootUs + int64_t(sw::bootDelayS(DEVICE_NUMBER)) * 1000000;
  }

  // Đo trước khi bật radio để routine wake không tốn dòng khởi động LoRa.
  int64_t cycleStart = nowUs();
  sensorBegin();
  const sw::Measurement measurement = readSensor();
  int transition = sw::updateAlarm(alarmState, measurement);
  int healthEvent = 0;

  // Ba mẫu lỗi liên tiếp báo fault; hai mẫu tốt liên tiếp báo recovered.
  if (measurement.quality == sw::OK) {
    badCount = 0;
    if (goodCount < 2) {
      ++goodCount;
    }
    if (!healthGood && goodCount >= 2) {
      healthGood = true;
      healthEvent = sw::SENSOR_RECOVERED;
    }
  } else {
    goodCount = 0;
    if (badCount < 3) {
      ++badCount;
    }
    if (healthGood && badCount >= 3) {
      healthGood = false;
      healthEvent = sw::SENSOR_FAULT;
    }
  }

  // Đẩy lịch sang tương lai, kể cả khi một chu kỳ bị trễ nhiều kỳ báo cáo.
  bool due = nowUs() >= nextReportUs;
  if (due) {
    do {
      nextReportUs += int64_t(REPORT_INTERVAL_S) * 1000000;
    } while (nextReportUs <= nowUs());
  }

  // Mỗi phép đo sinh tối đa một bản tin: alarm > health > boot/periodic.
  if (transition > 0) {
    enqueue(measurement, sw::FULL);
  } else if (transition < 0) {
    enqueue(measurement, sw::CLEARED);
  } else if (healthEvent) {
    enqueue(measurement, uint8_t(healthEvent));
  } else if (cold || due) {
    enqueue(measurement, cold ? sw::BOOT : sw::PERIODIC);
  }

  // Chỉ bật radio khi có queue và đã đến hạn; wake chỉ đo thì bỏ qua LoRa.
  if (queueCount && nowUs() >= nextRetryUs) {
    radioReady = startRadio();
    bool failed = !radioReady;

    // Giới hạn hai bản/chu kỳ thức để node không thức quá lâu khi backlog lớn.
    for (int sent = 0; radioReady && queueCount && sent < 2; sent++) {
      if (!transmitOldest()) {
        failed = true;
        break;
      }

      if (DEBUG_SERIAL) {
        Serial.println("ACK gateway persisted");
      }
      removeOldest();
    }

    // Backoff 120/240/480/900 s khi không ACK hoặc radio không khởi tạo được.
    if (failed) {
      if (failCycles < 4) {
        ++failCycles;
      }
      uint32_t backoff = 60UL << failCycles;
      if (backoff > 900) {
        backoff = 900;
      }
      nextRetryUs = nowUs() + int64_t(backoff) * 1000000;
    } else {
      failCycles = 0;
      nextRetryUs = 0;
    }
  }

  // Đưa ngoại vi về trạng thái tiêu thụ thấp trước khi vào deep sleep.
  if (radioReady) {
    LoRa.sleep();
  }
  if (PIN_SENSOR_POWER >= 0) {
    digitalWrite(PIN_SENSOR_POWER, LOW);
  }
  digitalWrite(PIN_TRIG, LOW);

  // Bù thời gian đo/truyền đã trôi; ngủ ít nhất một giây để tránh vòng reset gấp.
  int64_t sleepUs =
      cycleStart + int64_t(SAMPLE_INTERVAL_S) * 1000000 - nowUs();
  if (sleepUs < 1000000) {
    sleepUs = 1000000;
  }
  if (DEBUG_SERIAL) {
    Serial.printf("SLEEP %lld us; pending=%u\n", (long long)sleepUs, queueCount);
    Serial.flush();
  }

  // Timer wake làm setup() chạy lại, còn biến RTC_DATA_ATTR giữ queue/trạng thái.
  esp_sleep_enable_timer_wakeup(uint64_t(sleepUs));
  esp_deep_sleep_start();
}

// Không chạy tác vụ trong loop: mỗi chu kỳ kết thúc bằng esp_deep_sleep_start().
void loop() {}
