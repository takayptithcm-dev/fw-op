# Design: FW.Op

## Bối cảnh và hướng thiết kế
Người dùng ngồi ở văn phòng xưởng, đèn sáng, mở app cạnh SketchUp / Rhino và bản vẽ A4 in giấy. Vì vậy nền **sáng** là mặc định, nền tối là lựa chọn (nút trên thanh trên cùng, app nhớ lại ở `localStorage: fwop_theme`).

Ý chính: **một tờ bản vẽ gọn gàng**. Thanh trên cùng màu xanh đậm của logo, phần còn lại trắng và xám lạnh, mô hình 3D là thứ nhiều màu nhất trên màn hình.

## Màu (biến trong `src/index.css`)
Mỗi màu chỉ làm một việc, không dùng để trang trí.

| Màu | Biến | Dùng cho |
|---|---|---|
| Xanh đậm | `--bar` | Thanh trên cùng, thông báo nổi, nhãn quy cách trên hình, loại vật liệu đang chọn |
| Xanh | `--accent-*` | Nút chính của màn hình, công cụ đang cầm, dòng đang chọn (nền nhạt) |
| Lục | `--status-success-*` | Khối đã gắn quy cách |
| Cam | `--status-warning-*` | Khối đang chọn trên hình, khối đang ẩn, lời nhắc chưa lưu |
| Đỏ | `--status-danger-*` | Xoá và lỗi |
| Ô nổi trắng | `--chip` trên `--track` | Mục đang chọn trong dải lựa chọn (đơn vị, bộ lọc, tab nhỏ) |

- Mỗi màn hình chỉ có **một** nút xanh đặc (`btn-main`).
- Chữ nhỏ đạt tương phản từ 4,5 ở cả hai nền.
- Nền khung 3D nằm ở hằng `VIEWPORT` trong `Booth3DViewerModal.tsx`.

## Chữ
- **Hanken Grotesk**, file để trong `src/assets/fonts` nên không cần mạng. Đủ dấu tiếng Việt, chữ số rộng đều nhau nên cột kích thước thẳng hàng.
- Cỡ: 13 px (nhỏ nhất) · 13,5 · 14,5 · 18 (tiêu đề hộp thoại) · 22 đến 30 (tiêu đề trang). Tờ A4 (`.paper-sheet`) giữ cỡ in riêng 12 px.
- Kích thước dùng `tabular-nums`, không dùng phông mono.

## Thành phần dùng chung (`src/index.css`, `@layer components`)
- Nút: `btn` + một trong `btn-main`, `btn-line` (viền), `btn-bare` (không viền), `btn-stop` (xoá). Thêm `btn-sm`, `btn-icon` khi cần. Dưới 1024 px nút tự cao 42 px cho ngón tay.
- Dải lựa chọn: `seg`, mục đang chọn thêm `picked`.
- Ô nhập: `field`.
- Bo góc: nút 7 px, bảng nổi 10 đến 12 px, hộp thoại 14 px. Không dùng viên thuốc.
- Bóng chỉ dùng cho thứ thật sự nổi trên nền (`shadow-float`, `shadow-modal`). Không làm mờ nền sau khung 3D để giữ độ mượt.

## Bố cục
- **Trang chủ**: tờ bản vẽ "Mở mô hình gian hàng" với hình booth có đường kích thước, bên dưới là 3 bước (lần đầu) hoặc danh sách file gần đây.
- **Màn 3D**: thanh file (tên, kích thước, đơn vị, Trợ lý AI, rồi Chụp ảnh · Bản vẽ AutoCAD · Xuất BVKT) → công cụ bên trái → mô hình → bảng Thuộc tính / Danh sách bên phải. Dưới 1024 px, ba nút xuất chuyển xuống dải dưới cùng.
- **Bản vẽ AutoCAD**: dùng khung `src/components/cad/StudioShell.tsx` (danh sách bên trái, hình ở giữa, thiết lập bên phải; dưới 1024 px danh sách thành ô chọn, thiết lập thành tấm trượt).
- **Khung tên bản in**: một dải ở đáy tờ (A4 hai hàng), ô bỏ trống thì không vẽ. Lề trái 20 mm, nét chỉ có 0,5 và 0,25, chữ chỉ dùng 1,8 · 2,5 · 3,5 (TCVN, có test khoá lại). Hình phải lấp đầy trang, không chừa ô trống khi trang thiếu tấm.
- **Danh sách nhóm**: dạng cây, mỗi cấp thụt 10 px, mũi tên để mở nhóm, số chi tiết đứng cạnh tên. Nút Gộp / Tách nằm ở đáy danh sách và trong bảng Thuộc tính.
- **Dải giữa phía trên khung 3D**: từ trên xuống là đường đi tới nhóm đang mở, dải "Đang chỉ hiện", rồi lời báo ngắn. Chúng nằm chung một cột nên không đè nhau.
- **Bảng Thuộc tính**: vừa màn hình laptop cao 625 px mà không phải cuộn. Nội dung nằm trong `PanelScroll`, còn phần dưới thì mép dưới mờ dần kèm mũi tên. Thêm mục mới thì đo lại chiều cao này.
- **Quy cách**: bảng Thuộc tính có thanh tiến độ và nút "Gắn khối tiếp theo" để làm lần lượt.

## Chuyển động
120 đến 200 ms, chỉ để báo trạng thái. Tôn trọng `prefers-reduced-motion`.
