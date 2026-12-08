#include <Arduino.h>

#include "Config.h"
#include "Sensor.h"

// Khởi tạo Serial và chân cảm biến để người lắp đo/hiệu chuẩn trên bàn.
void setup() {
  Serial.begin(115200);
  delay(300);
  sensorBegin();
  Serial.println("HC-SR04 calibration; raw distances in mm, 0=timeout");
}

// Mỗi vòng đọc bảy mẫu thô, in chất lượng và mức đầy đã lọc để kiểm tra mạch.
// Sketch chẩn đoán chạy liên tục, không dùng LoRa hoặc deep sleep.
void loop() {
  uint16_t rawValues[7];
  sw::Measurement measurement = readSensor(rawValues);

  // raw_mm=0 nghĩa là pulseIn timeout; không dùng 0 làm khoảng cách hợp lệ.
  Serial.print("raw_mm=");
  for (int index = 0; index < 7; index++) {
    Serial.print(rawValues[index]);
    Serial.print(index == 6 ? ' ' : ',');
  }

  Serial.printf(
      "quality=%s valid=%u distance_mm=%u fill_x10=%u\n",
      sw::qualityName(measurement.quality),
      measurement.valid_samples,
      measurement.distance_mm,
      measurement.fill_x10
  );
  delay(1200);
}
