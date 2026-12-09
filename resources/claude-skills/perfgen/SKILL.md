---
name: perfgen
description: Tự sinh kịch bản kiểm thử hiệu năng (k6, xuất được JMeter/VuGen) từ bảng test case (tên chức năng + các bước) và URL hệ thống. Dùng khi người dùng đưa bảng/ảnh/MD/Excel test case và nói "sinh kịch bản hiệu năng", "tạo script k6 từ test case", "perfgen", "từ kịch bản nghiệm thu ra script tải".
---

# Test case + URL → kịch bản hiệu năng

Không viết code. Nối 3 thứ đã có: skill `record-flow` (ghi HAR) → Generator + AI Setup Wizard (rules) → export.

Hai MCP, đừng lẫn: `chrome-devtools` = app k6 Studio (9223) · `chrome-recorded` = Chrome đi qua proxy (9224).

## 1. Đọc đầu vào

Từ bảng (ảnh / MD / xlsx), lập danh sách:

| # | Tên test case | Các bước | Kết quả mong đợi |
|---|---|---|---|

- Bước có đường dẫn (`/dispatch-overview`) → ghép với URL gốc.
- Bước "chọn X" (snapshot, trạm…) → ghi lại giá trị X, sau này là ứng viên parameterization.
- Bước đăng nhập → luôn là test case đầu, nhờ người dùng gõ mật khẩu (luật của `record-flow`).
- Tóm tắt danh sách cho người dùng xem 1 lần rồi chạy, không hỏi từng bước.

## 2. Ghi luồng, mỗi test case = 1 group

**Đã có sẵn `.har`** (người dùng record tay hoặc import) → bỏ qua §1–2, sang thẳng §3. Nếu HAR không chia group, khi sang §3 thì dùng "Create group" trong Generator để gom request theo test case.

Làm preflight + mở Chrome theo `record-flow` (§1–2), với `<url>` = URL hệ thống. App phải đang ở `#/recorder` và đang record.

Với từng test case, theo thứ tự:

1. App (`chrome-devtools`): `take_snapshot` ở Recorder → ô tên group trong request log → gõ `<#>. <Tên test case>` + Enter. Group rỗng cuối cùng sẽ bị đổi tên, không tạo thừa.
2. Chrome (`chrome-recorded`): đi đúng các bước. Chờ trang tải xong (`wait_for` text của "Kết quả mong đợi") trước khi sang test case sau, để request XHR/GIS nằm đúng group.
3. Verify bằng `list_network_requests`: có request chính, status 2xx/3xx. Lỗi 4xx/5xx → báo người dùng, không đi tiếp mù.

Hết danh sách → Stop recording trong app. Ghi lại tên file `.har` vừa lưu.

## 3. Sinh script

1. `evaluate_script` trên app: `await window.studio.generator.createGenerator('<đường dẫn .har>')` → trả về tên `.k6g`.
2. `navigate_page` tới `#/generator/<encodeURIComponent(tên)>`.
3. Chạy AI Setup Wizard: Hosts → Autocorrelation → Parameterization → Thresholds → Run test. Ở bước Hosts chỉ giữ host của hệ thống (bỏ CDN, analytics, Keycloak static). Ở Parameterization đề xuất các giá trị "chọn X" từ §1.
4. Đọc tab Script preview. Nếu có lỗi validate thì sửa rules rồi chạy lại bước Run test.

## 4. Giao

- Export script k6 (và JMeter/VuGen nếu người dùng cần).
- Báo lại: số group, số request mỗi group, các correlation/parameter đã thêm, check nào fail.
- Profile tải (VUs, ramp, think time) để mặc định, trừ khi người dùng đưa số liệu.

## Đã dính rồi

- Hệ thống nội bộ dùng IP tự ký (`https://10.x.x.x`): nếu Chrome báo lỗi cert thì là chuyện proxy CA. Xem `record-flow`, không tắt verify trong script.
