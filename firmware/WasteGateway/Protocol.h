#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

// Khung vô tuyến v1 ghi từng byte theo little-endian; không gửi thẳng struct C++.
namespace sw {

// Khung cố định 44 byte; NA=65535 là giá trị thiếu của các trường uint16.
constexpr size_t WIRE_SIZE = 44;
constexpr uint16_t NA = 65535;

// Chất lượng phép đo; thứ tự giá trị phải khớp schema MQTT/backend.
enum Quality : uint8_t {
  OK = 0,
  TIMEOUT = 1,
  UNSTABLE = 2,
  LID_OPEN = 3,
  OUT_OF_RANGE = 4,
};

// Lý do tạo bản tin; dùng để ưu tiên sự kiện trước báo cáo định kỳ.
enum Reason : uint8_t {
  BOOT = 0,
  PERIODIC = 1,
  FULL = 2,
  CLEARED = 3,
  SENSOR_FAULT = 4,
  SENSOR_RECOVERED = 5,
};

// Dữ liệu logic của một khung telemetry/ACK. encode/decode mới xác định bố cục byte.
struct Frame {
  uint8_t kind = 1;
  uint32_t device = 1;
  uint32_t boot = 0;
  uint32_t seq = 0;
  uint32_t uptime_s = 0;
  uint16_t distance_mm = NA;
  uint16_t fill_x10 = NA;
  uint16_t battery_mv = NA;
  uint8_t reason = BOOT;
  uint8_t quality = TIMEOUT;
  uint8_t flags = 0;
  uint8_t valid_samples = 0;
  uint16_t config_rev = 1;
  uint16_t dropped = 0;
  uint8_t fw_major = 1;
  uint8_t fw_minor = 0;
  uint8_t fw_patch = 0;
  uint32_t sample_age_s = 0;
};

// Ghi số 16 bit vào hai byte little-endian; buffer phải còn ít nhất hai byte.
inline void put16(uint8_t* buffer, uint16_t value) {
  buffer[0] = value;
  buffer[1] = value >> 8;
}

// Ghi số 32 bit vào bốn byte little-endian; buffer phải còn ít nhất bốn byte.
inline void put32(uint8_t* buffer, uint32_t value) {
  for (int index = 0; index < 4; index++) {
    buffer[index] = value >> (8 * index);
  }
}

// Đọc số 16 bit từ hai byte little-endian đã kiểm tra độ dài ở hàm gọi.
inline uint16_t get16(const uint8_t* buffer) {
  return uint16_t(buffer[0]) | uint16_t(buffer[1]) << 8;
}

// Đọc số 32 bit từ bốn byte little-endian đã kiểm tra độ dài ở hàm gọi.
inline uint32_t get32(const uint8_t* buffer) {
  uint32_t value = 0;
  for (int index = 0; index < 4; index++) {
    value |= uint32_t(buffer[index]) << (8 * index);
  }
  return value;
}

// Tính CRC-16/CCITT-FALSE (poly 0x1021, init 0xffff) trên length byte.
// CRC ứng dụng bổ sung cho CRC radio để phát hiện khung sai định dạng/nội dung.
inline uint16_t crc16(const uint8_t* buffer, size_t length) {
  uint16_t crc = 0xffff;
  while (length--) {
    crc ^= uint16_t(*buffer++) << 8;
    for (int bit = 0; bit < 8; bit++) {
      crc = (crc & 0x8000)
          ? uint16_t((crc << 1) ^ 0x1021)
          : uint16_t(crc << 1);
    }
  }
  return crc;
}

// Đóng gói Frame thành đúng 44 byte; buffer do hàm gọi cấp phát đủ WIRE_SIZE.
// Các offset được giữ cố định để node và gateway hiểu cùng phiên bản giao thức.
inline void encode(const Frame& frame, uint8_t* buffer) {
  // Header 0..3: chữ ký SW, phiên bản 1 và loại telemetry/ACK.
  buffer[0] = 'S';
  buffer[1] = 'W';
  buffer[2] = 1;
  buffer[3] = frame.kind;
  // 4..19: định danh thiết bị, phiên khởi động, số thứ tự, uptime lúc đo.
  put32(buffer + 4, frame.device);
  put32(buffer + 8, frame.boot);
  put32(buffer + 12, frame.seq);
  put32(buffer + 16, frame.uptime_s);
  // 20..36: số đo, trạng thái, hiệu chuẩn và phiên bản firmware.
  put16(buffer + 20, frame.distance_mm);
  put16(buffer + 22, frame.fill_x10);
  put16(buffer + 24, frame.battery_mv);
  buffer[26] = frame.reason;
  buffer[27] = frame.quality;
  buffer[28] = frame.flags;
  buffer[29] = frame.valid_samples;
  put16(buffer + 30, frame.config_rev);
  put16(buffer + 32, frame.dropped);
  buffer[34] = frame.fw_major;
  buffer[35] = frame.fw_minor;
  buffer[36] = frame.fw_patch;
  // Byte 37 để dành; 38..41 là tuổi mẫu; 42..43 là CRC của byte 0..41.
  buffer[37] = 0;
  put32(buffer + 38, frame.sample_age_s);
  put16(buffer + 42, crc16(buffer, 42));
}

// Giải mã khung, xác thực header/CRC và các ràng buộc ngữ nghĩa.
// Kiểm tra độ dài trước khi đọc, rồi giải mã và trả false nếu bất kỳ ràng buộc
// nào sai. Khi trả false, hàm gọi không được sử dụng nội dung frame đầu ra.
inline bool decode(const uint8_t* buffer, size_t length, Frame& frame) {
  // Kiểm tra độ dài trước khi đọc bất kỳ offset nào để tránh truy cập ngoài mảng.
  if (
      length != WIRE_SIZE
      || buffer[0] != 'S'
      || buffer[1] != 'W'
      || buffer[2] != 1
      || (buffer[3] != 1 && buffer[3] != 2)
      || buffer[37] != 0
      || get16(buffer + 42) != crc16(buffer, 42)
  ) {
    return false;
  }

  // Đọc trường theo đúng offset đã dùng trong encode().
  frame.kind = buffer[3];
  frame.device = get32(buffer + 4);
  frame.boot = get32(buffer + 8);
  frame.seq = get32(buffer + 12);
  frame.uptime_s = get32(buffer + 16);
  frame.distance_mm = get16(buffer + 20);
  frame.fill_x10 = get16(buffer + 22);
  frame.battery_mv = get16(buffer + 24);
  frame.reason = buffer[26];
  frame.quality = buffer[27];
  frame.flags = buffer[28];
  frame.valid_samples = buffer[29];
  frame.config_rev = get16(buffer + 30);
  frame.dropped = get16(buffer + 32);
  frame.fw_major = buffer[34];
  frame.fw_minor = buffer[35];
  frame.fw_patch = buffer[36];
  frame.sample_age_s = get32(buffer + 38);

  // Chặn định danh, enum, cờ và số mẫu nằm ngoài miền giao thức v1.
  if (
      !frame.device
      || frame.device > 999999
      || !frame.boot
      || !frame.seq
      || frame.quality > OUT_OF_RANGE
      || frame.reason > SENSOR_RECOVERED
      || frame.flags > 15
      || frame.valid_samples > 7
      || !frame.config_rev
  ) {
    return false;
  }
  // Cờ nắp mở chỉ có nghĩa khi trạng thái nắp đã biết.
  if ((frame.flags & 4) && !(frame.flags & 2)) {
    return false;
  }
  // Cảnh báo đang bật chỉ hợp lệ khi trạng thái cảnh báo đã được xác định.
  if ((frame.flags & 1) && !(frame.flags & 8)) {
    return false;
  }
  // Pin có thể vắng mặt (NA); nếu có thì phải nằm trong miền điện áp dự kiến.
  if (
      frame.battery_mv != NA
      && (frame.battery_mv < 2000 || frame.battery_mv > 4500)
  ) {
    return false;
  }
  // Sự kiện full/cleared phải khớp phép đo tốt và bit trạng thái cảnh báo.
  if (frame.reason == FULL && (frame.quality != OK || (frame.flags & 9) != 9)) {
    return false;
  }
  if (
      frame.reason == CLEARED
      && (frame.quality != OK || (frame.flags & 9) != 8)
  ) {
    return false;
  }
  // Số đo OK cần đủ năm mẫu; phép đo lỗi phải dùng NA cho distance/fill.
  if (frame.quality == OK) {
    return frame.distance_mm >= 20
        && frame.distance_mm <= 4000
        && frame.fill_x10 <= 1000
        && frame.valid_samples >= 5;
  }
  return frame.distance_mm == NA && frame.fill_x10 == NA;
}

// So khớp ID bản tin radio để chỉ nhận ACK của đúng node, boot và seq.
inline bool sameId(const Frame& left, const Frame& right) {
  return left.device == right.device
      && left.boot == right.boot
      && left.seq == right.seq;
}

// Định dạng định danh hiển thị/topic dạng bin-NNN; output cần đủ chỗ cho NUL.
inline void deviceId(uint32_t id, char* output, size_t length) {
  snprintf(output, length, "bin-%03lu", (unsigned long)id);
}

// Ghép ID bất biến của bản tin từ device, boot và seq để chống ghi trùng.
inline void messageId(const Frame& frame, char* output, size_t length) {
  snprintf(
      output,
      length,
      "bin-%03lu-%08lx-%08lx",
      (unsigned long)frame.device,
      (unsigned long)frame.boot,
      (unsigned long)frame.seq
  );
}

// Đổi mã quality thành chuỗi schema MQTT; mã lạ trả "invalid".
inline const char* qualityName(uint8_t value) {
  static const char* names[] = {
      "ok", "timeout", "unstable", "lid_open", "out_of_range"};
  return value <= OUT_OF_RANGE ? names[value] : "invalid";
}

// Đổi mã reason thành chuỗi schema MQTT; mã lạ trả "invalid".
inline const char* reasonName(uint8_t value) {
  static const char* names[] = {
      "boot", "periodic", "full", "cleared", "sensor_fault", "sensor_recovered"};
  return value <= SENSOR_RECOVERED ? names[value] : "invalid";
}

}  // Kết thúc không gian tên sw.
