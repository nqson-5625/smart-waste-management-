#pragma once

#include <Arduino.h>

#include "Config.h"
#include "Logic.h"

// Thiết lập chân siêu âm và các chân tùy chọn; TRIG luôn ở LOW khi chờ đo.
inline void sensorBegin() {
  pinMode(PIN_TRIG, OUTPUT);
  digitalWrite(PIN_TRIG, LOW);
  pinMode(PIN_ECHO, INPUT);

  if (PIN_SENSOR_POWER >= 0) {
    pinMode(PIN_SENSOR_POWER, OUTPUT);
    digitalWrite(PIN_SENSOR_POWER, LOW);
  }
  if (PIN_LID >= 0) {
    pinMode(PIN_LID, INPUT_PULLUP);
  }
}

// Trả true khi công tắc nắp được cấu hình và tiếp điểm cho biết nắp mở.
// Với sơ đồ hiện tại PIN_LID=-1 nên hàm luôn trả false.
inline bool lidIsOpen() {
  return PIN_LID >= 0 && digitalRead(PIN_LID) == HIGH;
}

// Phát bảy xung siêu âm, đổi độ rộng ECHO sang mm rồi lọc/hiệu chuẩn.
// raw (nếu có) nhận bảy mẫu thô để sketch chẩn đoán in ra Serial.
inline sw::Measurement readSensor(uint16_t* raw = nullptr) {
  uint16_t samples[7] = {};
  bool lidOpen = lidIsOpen();

  if (PIN_SENSOR_POWER >= 0) {
    digitalWrite(PIN_SENSOR_POWER, HIGH);
  }
  delay(100);  // Chờ HC-SR04 ổn định sau khi bật nguồn hoặc thức dậy.

  for (int index = 0; index < 7; index++) {
    lidOpen |= lidIsOpen();
    digitalWrite(PIN_TRIG, LOW);
    delayMicroseconds(3);
    digitalWrite(PIN_TRIG, HIGH);
    delayMicroseconds(10);
    digitalWrite(PIN_TRIG, LOW);

    // Giới hạn 30 ms để dây ECHO hỏng không làm treo cả chu kỳ đo.
    const uint32_t pulseDurationUs = pulseIn(PIN_ECHO, HIGH, 30000UL);
    samples[index] = pulseDurationUs
        ? uint16_t(pulseDurationUs * 343UL / 2000UL)
        : 0;
    if (raw) {
      raw[index] = samples[index];
    }
    delay(70);  // Cách hai xung hơn 60 ms để dư âm của lần trước tắt hẳn.
  }

  lidOpen |= lidIsOpen();
  digitalWrite(PIN_TRIG, LOW);
  if (PIN_SENSOR_POWER >= 0) {
    digitalWrite(PIN_SENSOR_POWER, LOW);
  }

  // Bộ lọc trả sentinel NA khi phép đo không đủ tin cậy, tránh báo đầy giả.
  return sw::filter(
      samples,
      7,
      EMPTY_DISTANCE_MM,
      FULL_DISTANCE_MM,
      lidOpen
  );
}
