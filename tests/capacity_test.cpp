#include <cassert>

#include "../firmware/WasteNode/Capacity.h"

int main() {
  static_assert(sw::GATEWAY_COUNT == 8, "Expected eight gateways");
  assert(sw::assignedGateway(0) == 0);
  assert(sw::assignedGateway(201) == 0);
  assert(sw::assignedGateway(1) == 1);
  assert(sw::assignedGateway(25) == 1);
  assert(sw::assignedGateway(26) == 2);
  assert(sw::assignedGateway(200) == 8);
  assert(sw::frequencyForGateway(1) == 920600000L);
  assert(sw::frequencyForGateway(8) == 922350000L);

  bool seenBootSlot[sw::BOOT_SPREAD_S] = {};
  uint32_t previousPhase = 0;
  for (uint32_t device = 1; device <= sw::MAX_DEVICE_NUMBER; ++device) {
    const uint32_t bootSlot = sw::bootDelayS(device);
    assert(bootSlot < sw::BOOT_SPREAD_S && !seenBootSlot[bootSlot]);
    seenBootSlot[bootSlot] = true;
    const uint32_t phase = sw::reportPhaseS(device, 21600);
    assert(phase < 21600);
    assert(device == 1 || phase > previousPhase);
    previousPhase = phase;
    assert(sw::assignedGateway(device) >= 1);
    assert(sw::assignedGateway(device) <= sw::GATEWAY_COUNT);
  }
}
