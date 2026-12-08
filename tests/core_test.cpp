#include <cassert>
#include <cstdio>
#include <cstring>

#include "../firmware/WasteNode/Logic.h"

int main() {
  using namespace sw;

  const uint8_t check[] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
  assert(crc16(check, 9) == 0x29b1);  // CRC-16/CCITT-FALSE standard check vector.

  const uint16_t empty[] = {998, 1000, 1002, 999, 1001, 50, 3500};
  auto measurement = filter(empty, 7, 1000, 100);
  assert(
      measurement.quality == OK && measurement.distance_mm == 1000
      && measurement.fill_x10 == 0 && measurement.valid_samples == 5
  );

  const uint16_t full[] = {235, 235, 235, 235, 235, 235, 235};
  measurement = filter(full, 7, 1000, 100);
  assert(measurement.fill_x10 == 850);

  Alarm alarm;
  assert(!alarm.known);
  assert(updateAlarm(alarm, measurement) == 0);
  assert(updateAlarm(alarm, measurement) == 1 && alarm.known && alarm.active);

  auto invalid_measurement = filter(full, 7, 1000, 100, true);
  assert(invalid_measurement.quality == LID_OPEN);
  assert(updateAlarm(alarm, invalid_measurement) == 0 && alarm.active);

  Measurement edge = measurement;
  edge.fill_x10 = 800;
  Alarm edge_alarm;
  assert(updateAlarm(edge_alarm, edge) == 0);
  assert(updateAlarm(edge_alarm, edge) == 0 && !edge_alarm.active);

  edge.fill_x10 = 801;
  assert(updateAlarm(edge_alarm, edge) == 0);
  assert(updateAlarm(edge_alarm, edge) == 1);

  edge.fill_x10 = 701;
  assert(updateAlarm(alarm, edge) == 0);
  assert(updateAlarm(alarm, edge) == 0 && alarm.active);

  edge.fill_x10 = 700;
  assert(updateAlarm(alarm, edge) == 0);
  assert(updateAlarm(alarm, edge) == -1 && !alarm.active);

  Alarm interrupted_alarm;
  assert(updateAlarm(interrupted_alarm, measurement) == 0);
  updateAlarm(interrupted_alarm, invalid_measurement);
  assert(updateAlarm(interrupted_alarm, measurement) == 0);
  assert(updateAlarm(interrupted_alarm, measurement) == 1);

  const uint16_t bad[] = {0, 0, 0, 0, 235, 235, 235};
  assert(filter(bad, 7, 1000, 100).quality == TIMEOUT);

  const uint16_t mixed[] = {100, 200, 300, 400, 500, 600, 700};
  assert(filter(mixed, 7, 1000, 100).quality == UNSTABLE);

  const uint16_t far[] = {1600, 1600, 1600, 1600, 1600, 1600, 1600};
  assert(filter(far, 7, 1000, 100).quality == OUT_OF_RANGE);

  const uint16_t near[] = {30, 30, 30, 30, 30, 30, 30};
  assert(filter(near, 7, 1000, 100).fill_x10 == 1000);

  Frame frame;
  frame.boot = 0x12345678;
  frame.seq = 1;
  frame.distance_mm = 235;
  frame.fill_x10 = 850;
  frame.quality = OK;
  frame.reason = FULL;
  frame.flags = 9;
  frame.valid_samples = 7;
  frame.uptime_s = 61;

  uint8_t wire[WIRE_SIZE];
  encode(frame, wire);
  Frame decoded_frame;
  assert(decode(wire, sizeof(wire), decoded_frame));
  assert(sameId(frame, decoded_frame));
  assert(wire[8] == 0x78 && wire[11] == 0x12);
  assert(decoded_frame.fill_x10 == 850);

  char message_id[48];
  messageId(decoded_frame, message_id, sizeof(message_id));
  assert(strcmp(message_id, "bin-001-12345678-00000001") == 0);

  for (size_t index = 0; index < WIRE_SIZE; index++) {
    wire[index] ^= 1;
    assert(!decode(wire, sizeof(wire), decoded_frame));
    wire[index] ^= 1;
  }
  assert(!decode(wire, WIRE_SIZE - 1, decoded_frame));

  frame.kind = 2;
  encode(frame, wire);
  assert(decode(wire, sizeof(wire), decoded_frame));
  assert(decoded_frame.kind == 2);

  frame.flags = 1;
  encode(frame, wire);
  assert(!decode(wire, sizeof(wire), decoded_frame));

  puts(
      "PASS: calibration, robust median, invalid/lid handling, threshold/"
      "hysteresis, interrupted confirmation, CRC corruption, wire endian, "
      "IDs, ACK"
  );
}
