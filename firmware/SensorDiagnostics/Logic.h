#pragma once

#include "Protocol.h"

namespace sw {

struct Measurement {
  // NA biểu thị chưa có phép đo hợp lệ; không được hiểu là mức đầy 0%.
  uint16_t distance_mm = NA;
  uint16_t fill_x10 = NA;
  uint8_t quality = TIMEOUT;
  uint8_t valid_samples = 0;
};

// Sắp xếp tại chỗ bằng insertion sort; mảng chỉ tối đa bảy phần tử.
// values: mảng sẽ bị thay đổi; count: số phần tử thực sự cần sắp xếp.
inline void sortValues(uint16_t* values, int count) {
  for (int index = 1; index < count; index++) {
    uint16_t value = values[index];
    int insertionIndex = index - 1;
    while (insertionIndex >= 0 && values[insertionIndex] > value) {
      values[insertionIndex + 1] = values[insertionIndex];
      --insertionIndex;
    }
    values[insertionIndex + 1] = value;
  }
}

// Lọc các mẫu siêu âm và đổi khoảng cách thành mức đầy theo hiệu chuẩn.
// rawValues có sampleCount mẫu; hai mốc empty/full tính bằng mm.
// Trả quality khác OK và giá trị NA nếu không đủ năm mẫu ổn định.
inline Measurement filter(
    const uint16_t* rawValues,
    size_t sampleCount,
    uint16_t emptyDistanceMm,
    uint16_t fullDistanceMm,
    bool lidOpen = false
) {
  Measurement measurement;
  // Nắp mở làm số đo khoảng cách không còn đại diện cho mức rác.
  if (lidOpen) {
    measurement.quality = LID_OPEN;
    return measurement;
  }
  // Chặn mốc hiệu chuẩn đảo chiều và số mẫu vượt kích thước mảng cục bộ.
  if (emptyDistanceMm <= fullDistanceMm || sampleCount > 7) {
    measurement.quality = OUT_OF_RANGE;
    return measurement;
  }

  // Chỉ nhận khoảng đo hợp lệ của HC-SR04; 0 là timeout.
  uint16_t validValues[7];
  int validCount = 0;
  for (size_t index = 0; index < sampleCount; index++) {
    if (rawValues[index] >= 20 && rawValues[index] <= 4000) {
      validValues[validCount++] = rawValues[index];
    }
  }
  // Ít hơn năm mẫu hợp lệ thì giữ quality=TIMEOUT mặc định.
  measurement.valid_samples = validCount;
  if (validCount < 5) {
    return measurement;
  }

  // Trung vị chống hai ngoại lai; ngưỡng dung sai là max(5%, 30 mm).
  sortValues(validValues, validCount);
  uint16_t median = validValues[validCount / 2];
  uint16_t tolerance = median / 20;
  if (tolerance < 30) {
    tolerance = 30;
  }

  // Loại các mẫu cách trung vị quá xa, rồi yêu cầu ít nhất năm mẫu còn lại.
  uint16_t inlierValues[7];
  int inlierCount = 0;
  for (int index = 0; index < validCount; index++) {
    uint16_t value = validValues[index];
    uint16_t difference = value > median ? value - median : median - value;
    if (difference <= tolerance) {
      inlierValues[inlierCount++] = value;
    }
  }
  measurement.valid_samples = inlierCount;
  if (inlierCount < 5) {
    measurement.quality = UNSTABLE;
    return measurement;
  }

  // Điểm đo xa hơn đáy thùng quá 150 mm được coi là sai vị trí/cảm biến.
  measurement.distance_mm = inlierValues[inlierCount / 2];
  if (measurement.distance_mm > emptyDistanceMm + 150) {
    measurement.distance_mm = NA;
    measurement.quality = OUT_OF_RANGE;
    return measurement;
  }

  // fill_x10 là phần trăm nhân 10; ép về [0,1000] ở ngoài hai mốc.
  int32_t fill =
      (int32_t(emptyDistanceMm) - measurement.distance_mm) * 1000
      / (emptyDistanceMm - fullDistanceMm);
  if (fill < 0) {
    measurement.fill_x10 = 0;
  } else if (fill > 1000) {
    measurement.fill_x10 = 1000;
  } else {
    measurement.fill_x10 = uint16_t(fill);
  }
  measurement.quality = OK;
  return measurement;
}

struct Alarm {
  // known=false sau cold boot: chưa đủ dữ liệu để kết luận trạng thái cảnh báo.
  bool active = false;
  bool known = false;
  uint8_t high_count = 0;
  uint8_t low_count = 0;
};

// Cập nhật cảnh báo từ một phép đo: trả 1 khi xác nhận đầy, -1 khi hết đầy,
// 0 nếu chưa đổi trạng thái. Cần hai mẫu liên tiếp >80% hoặc <=70%; mẫu lỗi
// ngắt chuỗi xác nhận nhưng không tự xóa trạng thái cảnh báo hiện tại.
inline int updateAlarm(Alarm& alarm, const Measurement& measurement) {
  if (measurement.quality != OK) {
    alarm.high_count = alarm.low_count = 0;
    return 0;
  }

  // Hai ngưỡng khác nhau tạo hysteresis, tránh bật/tắt liên tục gần 80%.
  alarm.high_count = measurement.fill_x10 > 800
      ? uint8_t(alarm.high_count < 2 ? alarm.high_count + 1 : 2)
      : 0;
  alarm.low_count = measurement.fill_x10 <= 700
      ? uint8_t(alarm.low_count < 2 ? alarm.low_count + 1 : 2)
      : 0;

  if ((!alarm.known || !alarm.active) && alarm.high_count >= 2) {
    alarm.active = true;
    alarm.known = true;
    alarm.high_count = 0;
    return 1;
  }
  if ((!alarm.known || alarm.active) && alarm.low_count >= 2) {
    alarm.active = false;
    alarm.known = true;
    alarm.low_count = 0;
    return -1;
  }
  return 0;
}

}  // Kết thúc không gian tên sw.
