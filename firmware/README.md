# Firmware theo sơ đồ chân IoT

Nguồn chân: `docs/source/So_do_chan_IoT.pdf` (3 trang). Các số dưới đây là **GPIO ESP32-C3**, không phải số chân vật lý. Sơ đồ này thay cho bảng chân cũ trong `docs/02_Dau_noi_va_Arduino_IDE.md` đối với bản mạch đang triển khai.

| Chức năng | Node | Gateway |
| --- | --- | --- |
| SX1276 SCK / MISO / MOSI / NSS | GPIO4 / 5 / 6 / 7 | GPIO4 / 5 / 6 / 7 |
| SX1276 RST / DIO0 | GPIO1 / 3 | GPIO1 / 3 |
| HC-SR04 TRIG / ECHO | GPIO10 / GPIO20 | Không có |

ECHO 5 V phải đi qua cầu chia áp 10 kΩ nối tiếp và 15 kΩ xuống GND, cho mức tại GPIO20 khoảng 3 V. Cảm biến dùng nguồn 5 V cố định theo PDF; sơ đồ không có công tắc nguồn cảm biến hoặc công tắc nắp. Vì vậy `PIN_SENSOR_POWER` và `PIN_LID` đều là `-1`; GPIO3 dành cho DIO0, GPIO20 dành cho ECHO. Thư viện vẫn dùng `LoRa.parsePacket()` để nhận theo kiểu polling dù DIO0 đã nối dây.

## Cấu hình cục bộ trước khi biên dịch

Firmware **không đọc `.env` khi ESP32 đang chạy**. Arduino IDE/CLI biên dịch các header `Config.h` và `Secrets.h` vào file `.bin`; sau khi sửa cấu hình phải Verify và nạp lại. File `*.example.h` là mẫu có thể đưa lên repository, còn các file cục bộ tương ứng được `.gitignore` bỏ qua.

| Sketch | File mẫu | File cục bộ cần tạo |
| --- | --- | --- |
| WasteNode | `WasteNode/Config.example.h` | `WasteNode/Config.h` |
| SensorDiagnostics | `SensorDiagnostics/Config.example.h` | `SensorDiagnostics/Config.h` |
| WasteGateway | `WasteGateway/Config.example.h`, `WasteGateway/Secrets.example.h` | `WasteGateway/Config.h`, `WasteGateway/Secrets.h` |

Trên bản clone mới, sao chép từng file mẫu sang tên cục bộ tương ứng **một lần**. Không chép đè nếu file cục bộ đã được cấu hình; các file hiện có trong workspace này được giữ nguyên. Đặt `DEVICE_NUMBER=1..200` riêng cho từng Node và `GATEWAY_NUMBER=1..8` riêng cho Gateway; giá trị `0` trong hai template sẽ làm `static_assert` chặn biên dịch cho tới khi được cấp ID. Điền Wi-Fi, MQTT và CA broker vào `Secrets.h`; placeholder trong template không kết nối được broker thật. Với Diagnostics, chỉnh mốc hiệu chuẩn giống Node đang đo.

Ví dụ lần đầu trên PowerShell (chỉ chạy khi bốn file đích chưa tồn tại):

```powershell
Copy-Item firmware/WasteNode/Config.example.h firmware/WasteNode/Config.h
Copy-Item firmware/SensorDiagnostics/Config.example.h firmware/SensorDiagnostics/Config.h
Copy-Item firmware/WasteGateway/Config.example.h firmware/WasteGateway/Config.h
Copy-Item firmware/WasteGateway/Secrets.example.h firmware/WasteGateway/Secrets.h
```

### Điền `WasteNode/Config.h`

- `DEVICE_NUMBER`: ID thùng được cấp trong registry, từ `1` đến `200`, duy nhất trên toàn hệ thống. Ví dụ thùng `bin-026` dùng `26`; không dùng cùng ID cho hai board. Gateway được suy ra tự động từ ID, nên không sửa `LORA_GATEWAY_NUMBER`.
- `EMPTY_DISTANCE_MM` và `FULL_DISTANCE_MM`: khoảng cách đo từ cảm biến đến mặt rác khi thùng rỗng và ở mức đầy thiết kế, tính bằng mm. Đo trên thùng thật bằng Diagnostics; giá trị rỗng phải lớn hơn giá trị đầy, và mức đầy tối thiểu là 20 mm. Mặc định `1000`/`100` chỉ là giá trị mẫu, cần thay theo thùng thực.
- `CONFIG_REV`: tăng ít nhất 1 mỗi khi đổi hiệu chuẩn/cấu hình cần backend nhận biết; cập nhật cùng revision trong registry/backend.
- `SAMPLE_INTERVAL_S` và `REPORT_INTERVAL_S`: chu kỳ đo và chu kỳ báo cáo, tính bằng giây. Mặc định lần lượt 60 giây và 21600 giây (6 giờ). Không giảm chu kỳ trên thiết bị chạy pin nếu chưa đánh giá mức tiêu thụ.
- Cấu hình cục bộ `WasteNode/Config.h` của `bin-001` hiện đặt cả hai chu kỳ là 30 giây để theo dõi thử nghiệm. Gateway in `MQTT TELEMETRY {…}` mỗi lần publish thành công; cần nạp lại cả Node và Gateway để áp dụng. Chế độ này gửi nhiều hơn đáng kể và chưa dùng để đánh giá thời lượng pin.
- Các mục còn lại như GPIO, `ACK_WAIT_MS`, số lần thử và kích thước queue phải giữ theo sơ đồ/firmware, trừ khi có thay đổi phần cứng hoặc thiết kế đã được kiểm thử.

### Điền `SensorDiagnostics/Config.h`

Đặt `DEVICE_NUMBER`, `EMPTY_DISTANCE_MM`, `FULL_DISTANCE_MM` và `CONFIG_REV` giống cấu hình của Node sẽ dùng cảm biến đó. Khi chọn mốc hiệu chuẩn, nạp Diagnostics lên chính board Node để kiểm tra phép đo, sau đó nạp lại `WasteNode.ino`. Diagnostics không phải firmware để để lại trên Node khi vận hành.

### Điền `WasteGateway/Config.h`

- `GATEWAY_NUMBER`: số gateway được cấp, từ `1` đến `8`. Ví dụ gateway `gw-003` dùng `3`; số này phải khớp nhóm ID node trong bảng phân kênh phía dưới. Trên cùng board đã chạy, không đổi số này tùy tiện: firmware lưu ID trong NVS và sẽ dừng nếu phát hiện thay đổi.
- `USE_TLS`: để `true` khi dùng TLS (mặc định port `8883`). Chỉ đặt `false` khi thử trong LAN kín; khi đó đổi `MQTT_PORT` trong Secrets thành `1883`. Không tắt TLS khi kết nối qua Internet.
- Queue, chu kỳ retry/status và buffer giữ mặc định trừ khi đã đánh giá lại dung lượng bộ nhớ và khả năng lưu bản tin.

### Điền `WasteGateway/Secrets.h`

Thay placeholder bằng thông tin do người quản trị Wi-Fi/broker cấp; không dùng ví dụ giả làm thông tin kết nối:

| Khai báo | Điền giá trị |
| --- | --- |
| `WIFI_SSID`, `WIFI_PASSWORD` | Tên và mật khẩu Wi-Fi 2,4 GHz mà Gateway được phép tham gia. |
| `MQTT_HOST` | Hostname broker có trong chứng thư TLS; không dùng `localhost`. |
| `MQTT_PORT` | `8883` khi `USE_TLS=true`; chỉ dùng `1883` cho thử nghiệm LAN khi TLS tắt. |
| `MQTT_USERNAME`, `MQTT_PASSWORD` | Tài khoản riêng cho Gateway. Username/ACL cần đúng Gateway ID, ví dụ `gw-003` cho `GATEWAY_NUMBER=3`, và được cấp quyền trên các topic gateway tương ứng. |
| `MQTT_ROOT_CA` | PEM CA gốc do đơn vị vận hành broker cung cấp. Giữ nguyên dấu `-----BEGIN CERTIFICATE-----` / `-----END CERTIFICATE-----` và đặt toàn bộ chứng thư vào giữa dấu ngoặc `R"PEM(` và `)PEM"`; không dán chứng thư server/client khác loại. |

`MQTT_HOST` phải khớp hostname trên chứng thư; gateway cần DNS, mạng Internet/LAN phù hợp và đồng bộ giờ NTP để xác thực TLS. Không thay bằng `setInsecure()` hoặc bỏ kiểm tra chứng thư. Mỗi gateway triển khai thật cần credential/ACL riêng; không đăng nội dung `Secrets.h`, mật khẩu hoặc PEM riêng trong chat, issue hay repository.

`Secrets.h` không nằm trong Git nhưng mật khẩu/CA vẫn được nhúng vào firmware đã nạp. Chỉ chia sẻ `.bin` qua kênh phù hợp và cấp quyền MQTT riêng cho từng gateway. File `.env` ở gốc repository chỉ phục vụ Docker Compose, không tự chuyển vào ESP32.

## Mở và nạp firmware bằng Arduino IDE

Các thư mục dưới đây đã có cấu trúc sketch Arduino IDE; **không cần chuyển đổi hoặc chép riêng file `.ino`**. Mỗi sketch cần các file `.h` nằm cạnh nó để biên dịch:

| Chức năng | Mở file |
| --- | --- |
| Kiểm tra/hiệu chuẩn cảm biến | `SensorDiagnostics/SensorDiagnostics.ino` |
| Gateway LoRa -> MQTT | `WasteGateway/WasteGateway.ino` |
| Node cảm biến | `WasteNode/WasteNode.ino` |

1. Cài Arduino IDE 2.x, gói **esp32 by Espressif Systems 3.3.1**, rồi cài các thư viện cần cho sketch: **LoRa 0.8.0** cho Node/Gateway; thêm **ArduinoJson 7.4.2** và **PubSubClient 2.8** cho Gateway. Chi tiết cài đặt và phiên bản board nằm trong [hướng dẫn đấu nối và Arduino IDE](../docs/02_Dau_noi_va_Arduino_IDE.md).
2. Tạo các file cục bộ theo bảng trên nếu chưa có, rồi sửa `WasteNode/Config.h` để đặt `DEVICE_NUMBER` duy nhất và hiệu chuẩn cảm biến; sửa `WasteGateway/Config.h` để đặt `GATEWAY_NUMBER` đúng nhóm. Với Gateway, điền Wi-Fi, MQTT và CA broker vào `WasteGateway/Secrets.h`.
3. Trong Arduino IDE chọn **Tools → Board → esp32 → ESP32C3 Dev Module**, bật **USB CDC On Boot = Enabled**, chọn đúng cổng COM của board và giữ Flash Size/partition phù hợp với board thực tế.
4. Mở một trong các file `.ino` ở bảng trên bằng **File → Open**. Kết nối board bằng cáp USB có dây dữ liệu, bấm **Verify** trước, rồi **Upload**. Nếu upload không kết nối được, xem hướng dẫn thao tác BOOT/RESET trong tài liệu đấu nối.
5. Để đưa hệ thống lên chạy, nạp theo thứ tự **SensorDiagnostics** (hiệu chuẩn) → **WasteGateway** → **WasteNode**. Mở Serial Monitor ở 115200 baud để xem log; Gateway cần Wi-Fi 2,4 GHz và cấu hình MQTT hợp lệ.

Cáp USB dùng để nạp và xem log; để chạy hệ thống thật cần đấu module SX1276 và cảm biến đúng sơ đồ, cấp nguồn phù hợp, gắn anten trước khi phát. Đặc biệt, không cấp 5 V vào SX1276 hoặc GPIO ESP32; chân ECHO HC-SR04 phải qua cầu chia áp. Xem đầy đủ chân nối, nguồn và trình tự nghiệm thu trong [hướng dẫn đấu nối](../docs/02_Dau_noi_va_Arduino_IDE.md). Không xóa NVS của node/gateway đang vận hành nếu chưa thực hiện quy trình reprovision.

## Cấp ID và triển khai tối đa 200 node

Mỗi thùng cần một `DEVICE_NUMBER` duy nhất từ 1 đến 200 trong `WasteNode/Config.h`. Ghi ID lên nhãn thiết bị và khai báo đúng `bin-NNN -> gw-NNN` trong registry/backend trước khi nạp. Không sao chép firmware có cùng ID sang hai thùng. Nếu xóa NVS của một node đang vận hành, phải reprovision ID/boot counter theo quy trình để tránh trùng `message_id`.

`WasteGateway/Config.h` có `GATEWAY_NUMBER` từ 1 đến 8. Giá trị này tự tạo gateway ID và chỉ nhận 25 ID được phân công. Node và Gateway tự chọn cùng kênh LoRa từ ID; cấu hình còn lại của radio phải giống nhau.

| Gateway | ID thùng | Tần số cấu hình |
| --- | --- | --- |
| gw-001 | bin-001…025 | 920.600 MHz |
| gw-002 | bin-026…050 | 920.850 MHz |
| gw-003 | bin-051…075 | 921.100 MHz |
| gw-004 | bin-076…100 | 921.350 MHz |
| gw-005 | bin-101…125 | 921.600 MHz |
| gw-006 | bin-126…150 | 921.850 MHz |
| gw-007 | bin-151…175 | 922.100 MHz |
| gw-008 | bin-176…200 | 922.350 MHz |

Giữ cả tám gateway hoạt động nếu triển khai đủ 200 node; phải cấp riêng Wi-Fi/MQTT credential, ACL và nguồn cho từng gateway. Một SX1276 chỉ nghe một kênh nên một gateway không thể thay thế cả tám. Node giãn bản tin boot trong 10 phút và dời pha báo cáo định kỳ theo ID; báo cáo định kỳ đầu tiên đến sau khoảng 6–12 giờ từ cold boot, sau đó cách nhau 6 giờ. Sự kiện đầy/lỗi được thử ngay. `GATEWAY_QUEUE_SIZE=32` chứa được một bản tin từ mỗi node của một nhóm (25) và còn 7 chỗ, **không** bảo đảm lưu mọi sự kiện hoặc nhiều chu kỳ khi mạng mất; queue đầy thì gateway không ACK để node retry theo giới hạn hiện có.

Gateway lưu số nhóm trong NVS và từ chối khởi động nếu firmware mới đổi `GATEWAY_NUMBER` trên cùng board. Trước khi chuyển board sang nhóm khác, xả hết queue, sao lưu dữ liệu cần giữ rồi reprovision NVS theo quy trình vận hành để không phát lại bản tin dưới gateway ID sai.

Đây là phương án mở rộng về định danh, phân nhóm, kênh và lịch phát. Cần thử va chạm/airtime, ACK half-duplex, vùng phủ, mất mạng, dung lượng NVS, dòng pin và điều kiện tần số tại nơi triển khai trước khi xác nhận hệ thống thật phục vụ 200 sensor. Kênh và khoảng cách 250 kHz là cấu hình đề xuất cho thử nghiệm, chưa phải kết quả đo nhiễu hoặc chứng nhận RF.

Kiểm tra nhanh: chạy `g++ -std=c++17 -Wall -Wextra -Werror -pedantic tests/capacity_test.cpp -o capacity_test` rồi chạy chương trình; dùng Arduino IDE Verify hoặc `scripts/compile_all.sh` khi đã cài Arduino CLI/core/thư viện. Không nạp trước khi đối chiếu nguồn 3,3 V của SX1276 và mức điện áp ECHO trên mạch thật.
