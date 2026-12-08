#pragma once

#include <Arduino.h>
#include <SPI.h>
#include <LoRa.h>
#include "Config.h"

// Chân SPI/RST/DIO0 giống nhau trên node và gateway theo sơ đồ PDF.
constexpr int PIN_LORA_SCK = 4;
constexpr int PIN_LORA_MISO = 5;
constexpr int PIN_LORA_MOSI = 6;
constexpr int PIN_LORA_CS = 7;
constexpr int PIN_LORA_RST = 1;
constexpr int PIN_LORA_DIO0 = 3;

// Cấu hình RF thử nghiệm; cần đo nhiễu và kiểm tra điều kiện sử dụng tại hiện trường.
constexpr long LORA_FREQUENCY_HZ = sw::frequencyForGateway(LORA_GATEWAY_NUMBER);
constexpr int LORA_SF = 7;
constexpr int LORA_TX_DBM = 10;

// Khởi tạo SPI rồi SX1276; trả false nếu module không phản hồi lúc LoRa.begin().
// Hai đầu phải dùng cùng SF, băng thông, mã sửa lỗi, sync word và CRC.
inline bool startRadio() {
  SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_CS);
  LoRa.setPins(PIN_LORA_CS, PIN_LORA_RST, PIN_LORA_DIO0);
  // SPI 4 MHz giảm rủi ro lỗi khi dây nối module còn dài trong bản mẫu.
  LoRa.setSPIFrequency(4000000);
  if (!LoRa.begin(LORA_FREQUENCY_HZ)) {
    return false;
  }

  LoRa.setSpreadingFactor(LORA_SF);
  LoRa.setSignalBandwidth(125000L);
  LoRa.setCodingRate4(5);
  LoRa.setPreambleLength(8);
  LoRa.setSyncWord(0x12);
  LoRa.enableCrc();
  LoRa.setTxPower(LORA_TX_DBM);
  return true;
}
