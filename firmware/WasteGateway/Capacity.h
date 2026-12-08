#pragma once

#include <stdint.h>

// Quy hoạch tối đa 200 thùng: mỗi gateway phụ trách 25 định danh liên tiếp.
namespace sw {
// Các hằng số này phải giống nhau trên node và gateway để chọn đúng kênh.
constexpr uint32_t MAX_DEVICE_NUMBER = 200;
constexpr uint32_t NODES_PER_GATEWAY = 25;
constexpr uint32_t GATEWAY_COUNT =
    (MAX_DEVICE_NUMBER + NODES_PER_GATEWAY - 1) / NODES_PER_GATEWAY;
constexpr uint32_t BOOT_SPREAD_S = 600;
constexpr long BASE_FREQUENCY_HZ = 920600000L;
constexpr long CHANNEL_SPACING_HZ = 250000L;

// Trả về số gateway 1..8 theo ID thùng; ID ngoài dải trả về 0 để bị từ chối.
constexpr uint32_t assignedGateway(uint32_t device) {
  return device >= 1 && device <= MAX_DEVICE_NUMBER
      ? (device - 1) / NODES_PER_GATEWAY + 1
      : 0;
}

// Tính tần số của nhóm. Mỗi nhóm cách nhau 250 kHz trong cấu hình thử nghiệm.
constexpr long frequencyForGateway(uint32_t gateway) {
  return BASE_FREQUENCY_HZ + long(gateway - 1) * CHANNEL_SPACING_HZ;
}

// Dời lần gửi boot theo ID trong 10 phút; hệ số 167 tránh trùng ô cho 200 ID.
constexpr uint32_t bootDelayS(uint32_t device) {
  return ((device - 1) * 167U) % BOOT_SPREAD_S;
}

// Tính pha báo cáo ổn định theo ID để các node boot cùng lúc không phát cùng lúc.
// Kết quả nằm trong [0, intervalS); lần đầu vẫn cách cold boot ít nhất một chu kỳ.
constexpr uint32_t reportPhaseS(uint32_t device, uint32_t intervalS) {
  return uint32_t((uint64_t(device - 1) * intervalS) / MAX_DEVICE_NUMBER);
}
}  // Kết thúc không gian tên sw.
