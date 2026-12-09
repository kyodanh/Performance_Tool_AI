---
name: api-sheet-to-perf
description: Đọc file Excel yêu cầu kiểm thử hiệu năng (sheet THÔNG TIN API có cột API, Method, Header, Body, Response, Note + mục LẤY ACCESS TOKEN + sheet kịch bản/tài khoản) rồi tạo project LoadPilot (k6 Studio) chứa generator .k6g + CSV tài khoản, kèm Postman collection + environment. Dùng khi người dùng đưa file .xlsx/ảnh sheet API và nói "sinh kịch bản hiệu năng từ sheet API", "tạo file cho app performance và Postman", "api-sheet-to-perf", "đọc sheet 4 thông tin API".
---

# Sheet API → project LoadPilot (`.k6g`) + Postman

Việc chia làm hai phần:
- **Claude:** đọc sheet và hiểu cột Note, rồi viết `spec.json`.
- **`build.py` (cố định, chỉ dùng stdlib):** sinh đúng schema cho cả hai app từ `spec.json`.

Không viết tay file `.k6g` hay Postman JSON.

Nếu có repo mã nguồn LoadPilot (`$LOADPILOT_REPO`), xem ví dụ đầy đủ ở `$LOADPILOT_REPO/doc/rep/out/EnergyOPS_API.spec.json` trước khi viết spec mới.

## 0. Chốt project LoadPilot trước

Đầu ra luôn là một **project LoadPilot**: một thư mục có 6 thư mục con `Recordings/ Generators/ Scripts/ Data/ Browser/ Results/`. Các project đặt cạnh nhau, mặc định trong `~/Documents/` (ví dụ `~/Documents/RMIS`, `~/Documents/Pro360`).

- Tên project lấy theo tên hệ thống trong sheet TỔNG QUAN, viết không dấu, không khoảng trắng (ví dụ `EnergyOPS`). Ghi vào `"project"` trong spec.
- Đã có thư mục cùng tên: hỏi người dùng muốn **thêm vào project đó** hay tạo project mới.
- Đã có `Generators/<name>.k6g`: `build.py` dừng lại, không ghi đè. Hỏi người dùng. Họ đồng ý thì chạy lại với `--force`, còn không thì đổi `name` (ví dụ thêm `_v2`).
- `build.py` tự tạo các thư mục còn thiếu. Không cần mở app để tạo project.

## 1. Đọc workbook

Đọc **mọi sheet**, không chỉ sheet API (dùng openpyxl, `data_only=True`). Cần lấy:

| Lấy gì | Ở đâu (mẫu chuẩn) |
|---|---|
| URL, method, header, query, body, response mẫu, Note | Sheet "THÔNG TIN API", mỗi dòng STT |
| Luồng đăng nhập | Mục «LẤY ACCESS TOKEN» cuối sheet API |
| Max time từng API (Load test), error rate, số CCU | Sheet "KỊCH BẢN" (Note "Map Sheet 2 – kịch bản N" nối 2 sheet) |
| Tài khoản + mật khẩu | Sheet "MÔI TRƯỜNG & DỮ LIỆU" |
| Lưu ý chạy (job thật, LLM, warm-up, CA nội bộ) | Sheet "TỔNG QUAN", mục C |
| Request đã chạy được, body/header thật | Collection Postman có sẵn (nếu người dùng đưa) |

Nếu có **collection Postman sẵn**, coi nó là nguồn bổ sung: lấy từ đó body, header và các request mà sheet không có. Mỗi `pm.*.set('x', …)` trong script của collection là một `extract`. Sheet vẫn là nguồn cho `max_ms`, tài khoản và các request phải `disabled`. Ghi cả hai nguồn vào `"source"`. Không ghi đè collection gốc: đặt tên đầu ra mới, ví dụ thêm hậu tố `_v2`.

## 2. Viết `spec.json`

```jsonc
{
  "project": "EnergyOPS",                  // thư mục project LoadPilot (~/Documents/<project>)
  "name": "EnergyOPS_API",                 // tên file đầu ra trong project, không dấu cách
  "load": {"vus": 30, "ramp": "1m", "hold": "5m"},   // CCU Load test; thời lượng không có trong sheet thì để vậy và nói ra
  "error_rate": 0.01, "think_time": 1, "http_timeout": 120,
  "constants": {"code_verifier": "…", "code_challenge": "…"},   // giá trị cố định
  "uuids": ["idem_key"],                   // sinh UUID mới mỗi iteration
  "users": {"columns": ["username", "password"], "rows": [["perf-user-001", "…"]]},
  "requests": [{
    "group": "05. Xem danh sách kết quả N-1",   // "<số kịch bản>. <tên>" -> group() k6 / folder Postman
    "name": "GET /v1/security/n1-results",
    "method": "GET",
    "url": "https://host/v1/…?a=1&b={var}",     // query để luôn trong URL
    "headers": {"Authorization": "Bearer {access_token}"},
    "body": null,                                // chuỗi; JSON thì json.dumps
    "follow_redirects": true,
    "max_ms": 4000,                              // "Thời gian Max" Load test ở sheet kịch bản
    "sample_response": {"status": 200, "headers": {"content-type": "application/json"}, "body": {…}},
    "extract": [{"var": "contingency_id", "json": "rows[0].contingency_id"}],
    "disabled": false,
    "note": "Sheet 4 STT 2. …"
  }]
}
```

- `{var}` dùng được ở url, header, body. Biến phải được định nghĩa **trước** request dùng nó (`build.py` kiểm tra và báo lỗi nếu sai).
- `extract`:
  - JSON: `{"var", "json": "a.b[0].c"}` (đường dẫn kiểu lodash).
  - Text: `{"var", "regex": "x=([^&\"]+)", "from": "body"|"headers"}`, lấy nhóm 1.
  - Thêm `"filter"` khi path request bị trùng với request khác, ví dụ `/n1-results?` và `/n1-results/case`.
- **`sample_response` bắt buộc phải chứa giá trị mà `extract` cần lấy.** Nếu thiếu, app sẽ không sinh code lấy giá trị đó. Response mẫu trong sheet thường cắt bớt (`"…": "(+11 trường)"`), nên phải tự thêm trường được nhắc tới trong Note, ví dụ `preflight_token`.

## 3. Đọc cột Note → spec

| Note nói | Ghi vào spec |
|---|---|
| "Map Sheet 2 – kịch bản N" | `group` = `"NN. <tên kịch bản>"`, `max_ms` = cột Max (Load) của kịch bản N |
| "X trong response dùng cho API STT k" / "X = id trả về từ API STT j" | `extract` X ở request nguồn, `{X}` ở request đích. Path có `{X}` thì thay luôn trong URL |
| "X lấy từ rows[].X của API STT j" | `extract` `rows[0].X` |
| "a: A \| B \| C" (danh sách giá trị) | Giữ giá trị trong Body mẫu, ghi các lựa chọn vào `note`. Chỉ tạo biến khi người dùng muốn trộn giá trị |
| "Mỗi request dùng key mới (UUID)", header trùng body | `uuids` + `{key}` ở cả header lẫn body |
| "tạo job/bản ghi thật", "phụ thuộc dịch vụ ngoài/LLM", "thống nhất với team trước" | `disabled: true` + lý do trong `note` |
| "có hạn, xem expires_at" / token hết hạn N phút | Mỗi iteration đăng nhập lại (group đăng nhập đứng đầu). Ghi rõ trong `note` |
| "warm-up", "lần đầu chậm" | Ghi vào `note`, nhắc người dùng chạy 1 lượt khởi động |
| SSE / stream | Giữ nguyên request. Báo rằng k6 chỉ đo tới khi stream kết thúc, không đo TTFB |
| "X lấy từ … (GET /path)" | Thêm request `NNa` gọi GET đó, `extract` X. Không để cứng giá trị mẫu |
| "Theo dõi tiến độ: GET /path/{id}" | Thêm request `NNa` ngay sau, dùng `{id}`. Nếu request nguồn đang `disabled` thì request này cũng `disabled` |
| "Có thể dùng /path khác nếu …" (phương án thay thế) | Thêm request `NNa`, `disabled: true`, `note` ghi lúc nào thì bật nó và tắt bản chính |
| Endpoint tạo dữ liệu nền (tạo phiếu, tạo bản ghi) | Thêm request `NNb`, `disabled: true`. Chỉ bật khi GET danh sách trả về rỗng |

Request phụ đặt group `"NNa. <việc nó làm>"` ngay cạnh kịch bản gốc, `max_ms` lấy theo kịch bản gốc nếu sheet không có số riêng.

## 4. Đăng nhập

- **Bearer tĩnh / API key:** đưa vào `constants`.
- **Password grant:** 1 request POST tới endpoint token, `extract` `access_token`.
- **OIDC Authorization Code + PKCE (Keycloak):** 3 request, xem bản mẫu EnergyOPS:
  1. `GET …/auth?…&code_challenge={code_challenge}&code_challenge_method=S256`. Lấy `session_code`, `execution`, `tab_id`, `client_data` bằng regex `name=([^&"]+)`. Form action có `&amp;`, regex dạng này không bị ảnh hưởng.
  2. `POST …/login-actions/authenticate?session_code={session_code}&…`, body `username={username}&password={password}&credentialId=`, đặt `follow_redirects: false`, `sample_response` status 302 kèm header `location` có `code=`. Lấy `auth_code` bằng regex `[?&]code=([^&\s]+)` với `from: "headers"`.
  3. `POST …/token` gửi `code={auth_code}&code_verifier={code_verifier}`, rồi `extract` `access_token`.

  Cặp PKCE để cố định trong `constants`, vì server chỉ kiểm tra SHA256(verifier) = challenge:
  ```bash
  python3 -c "import hashlib,base64,secrets;v='perf-'+secrets.token_urlsafe(48);print(v);print(base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).decode().rstrip('='))"
  ```

## 5. Build và kiểm tra

```bash
python3 ~/.claude/skills/api-sheet-to-perf/build.py <spec.json> [project_dir] [--force]   # mặc định ~/Documents/<project>
# <project>/Generators/<name>.k6g
# <project>/Data/<name>_users.csv
# <project>/<name>.postman_collection.json, <name>.postman_environment.json, <name>.spec.json

# Chỉ khi đang ở repo Performance_Tool_AI: kiểm tra bằng schema + codegen của chính app (preview .js ghi ra thư mục tạm)
K6G=<project>/Generators/<name>.k6g node_modules/.bin/vitest run scripts/k6g-preview.test.ts
```

Chạy thử 1 VU × 1 iteration lên server thật: mở generator trong LoadPilot rồi bấm **Validate**. App tự lo đường dẫn CSV và k6. Phải **hỏi người dùng** trước, vì lượt chạy đăng nhập thật và gọi cả các API ghi dữ liệu (request đang `disabled` thì không chạy). Không chạy file preview `.js` bằng k6: đường dẫn CSV trong đó chỉ đúng với thư mục tạm.

## 6. Giao cho người dùng

- **LoadPilot:** File → Open project → chọn `<project>` → generator `<name>` nằm dưới Generators. Trong app xem request, rule, script; bật request đang tắt trong danh sách; export k6 / JMeter / VuGen. Đừng chuyển `.k6g` ra khỏi `Generators/`: app chỉ liệt kê file ở đó.
- **Postman:** Import collection + environment ở gốc project. Chạy Collection Runner với data file `<project>/Data/<name>_users.csv`. Request bị tắt có `pm.execution.skipRequest()` ở pre-request; xoá dòng đó để bật.
- Báo lại:
  - số group và request,
  - các biến correlation,
  - các request đang tắt và lý do,
  - những gì phải tự quyết: thời lượng chạy, threshold theo từng API (app chỉ có threshold toàn cục; `max_ms` mới nằm ở test Postman), cài CA nội bộ.
