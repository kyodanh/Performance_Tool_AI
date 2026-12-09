---
name: loadpilot
description: Quy trình đầy đủ cho LoadPilot (k6 Studio), từ đầu vào tới script đã chạy qua. Đầu vào là file Excel yêu cầu hiệu năng (sheet KỊCH BẢN có cột "Loại (Web/API)", sheet THÔNG TIN API), collection/environment Postman .json, hoặc URL web. Kịch bản Web thì record (người dùng tự thao tác hoặc Claude lái Chrome). Kịch bản API thì đọc sheet API kể cả cột Note, hoặc đọc Postman. Kết quả là generator .k6g + Postman. Sau đó chạy trên app hoặc chạy vòng perf-fix: 1 VU bằng k6, đọc lỗi 401/403/400/correlation, sửa, chạy lại đến khi qua. Dùng khi người dùng nói "loadpilot", "làm trọn kịch bản hiệu năng", "từ sheet/Postman ra LoadPilot", "import Postman vào LoadPilot", "record theo sheet kịch bản", "chạy thử và sửa lỗi kịch bản", "perf-fix".
---

# LoadPilot: đầu vào → `.k6g` → chạy qua

Skill này điều phối các skill có sẵn và không chép lại nội dung của chúng. Mở skill con khi tới bước cần dùng:

| Việc | Đọc |
|---|---|
| Đọc sheet API, viết `spec.json`, chạy `build.py` | `~/.claude/skills/api-sheet-to-perf/SKILL.md` |
| Mở Chrome qua proxy, lái bằng MCP `chrome-recorded` | `~/.claude/skills/record-flow/SKILL.md` |
| Record theo danh sách test case → generator → AI Wizard | `~/.claude/skills/perfgen/SKILL.md` |

`<repo>` = repo mã nguồn LoadPilot (chỉ cần cho bước perf-fix, đặt bằng biến `LOADPILOT_REPO`). Project LoadPilot mặc định nằm ở `~/Documents/<Project>` (quy ước xem api-sheet-to-perf §0).

## 1. Phân loại đầu vào

Một lần chạy có thể nhận nhiều loại đầu vào cùng lúc. Lập bảng rồi cho người dùng xem **một lần**:

| # | Kịch bản | Loại | Nguồn | Nhánh |
|---|---|---|---|---|

- **Excel:** đọc mọi sheet bằng `python3` + openpyxl (không dùng `-I`, vì openpyxl nằm ở user site). Sheet "KỊCH BẢN" có cột **Loại (Web/API)** cho từng dòng:
  - `API` → nhánh A (sheet "THÔNG TIN API").
  - `Web` → nhánh C (URL lấy ở sheet "MÔI TRƯỜNG & DỮ LIỆU" → "URL Web/App Test").
  - Ô trống: suy ra từ sheet 4. Dòng có API trong sheet 4 thì là API, còn lại là Web. Ghi rõ là đã tự suy ra.
- **Postman `.json`** (collection, có thể kèm environment) → nhánh B.
- **Chỉ có URL + mô tả bước** → nhánh C.

Kịch bản Web và API nằm trong cùng một project nhưng **khác file `.k6g`**: `<Project>_API.k6g` và `<Project>_<KịchBản>.k6g`.

## 2A. API từ sheet

Làm đúng theo api-sheet-to-perf §0–5. **Mọi cột** của sheet 4 đều dùng: URL, method, Authorization, header, body, response mẫu, và đặc biệt Note (bảng §3 của skill đó). Lấy `max_ms`/CCU/error rate từ sheet 2, tài khoản từ sheet 3. Kết quả: `.k6g` + CSV tài khoản + Postman collection/environment + `spec.json` ở gốc project.

## 2B. API từ Postman

```bash
python3 ~/.claude/skills/loadpilot/postman2spec.py <collection.json> [<environment.json>] -o <project>/<Name>.spec.json --project <Project>
```

Script làm phần máy móc:
- folder thành group,
- `{{x}}` thành `{x}`,
- environment thành `constants`,
- `pm.*.set('x', jsonData.a.b)` thành `extract`,
- `$guid` / `uuid.v4()` thành `uuids`,
- `skipRequest` thành `disabled`,
- example đã lưu thành `sample_response`.

Xử lý **mọi dòng `TODO`** nó in ra, trực tiếp trong spec:

| TODO | Cách sửa |
|---|---|
| `translate extractor by hand -> x = m[1]` | Đọc test script gốc. Regex → `{"var","regex","from"}`. JSON phức tạp → đường dẫn lodash |
| `no saved example response` | Thêm `sample_response` có đúng trường cần lấy. Thiếu trường này thì app không sinh code extract |
| `{x} has no value yet` | Biến lấy từ extract đã sửa ở trên, hoặc cột CSV `users` (username/password), hoặc `constants` |
| `body mode formdata` | Điền body tay hoặc `disabled: true` + note |

Có kèm sheet thì gộp lại: sheet cho `max_ms`, tài khoản, request phải tắt; Postman cho body/header thật. Sau đó chạy `build.py` như api-sheet-to-perf §5. Không ghi đè collection gốc của người dùng.

## 2C. Web: record

Hỏi người dùng **một câu** (AskUserQuestion) cho cả lô kịch bản Web:

1. **Tôi tự thao tác.** Tôi chỉ chuẩn bị:
   - Kiểm tra app đang chạy (`pnpm start`, CDP 9223).
   - Dùng MCP `chrome-devtools` mở `#/recorder` và điền URL.
   - Đưa người dùng danh sách bước theo sheet, mỗi kịch bản là một group: tên group `<NN>. <Tên kịch bản>`.

   Người dùng tự Start → thao tác → Stop. Xong thì lấy tên file `.har` mới nhất trong `<project>/Recordings/` rồi sang perfgen §3.
2. **Claude tự thao tác.** Làm theo perfgen §1–3 (dùng record-flow). Bước đăng nhập **luôn để người dùng gõ mật khẩu**.

Trước khi record phải chắc app đang mở **đúng project** (File → Open project). HAR được lưu vào `Recordings/` của project đang mở.

## 2E. Liên kết Postman (tự cập nhật script khi API đổi)

Nếu có kịch bản API (nhánh A hoặc B), hỏi người dùng **một câu** (AskUserQuestion) trong lượt xác nhận ở §1:

> Đội dev có collection Postman cho các API này không? Nếu có, mở collection trên Postman và dán link trên thanh địa chỉ (có `/collection/<uid>`), hoặc dán uid. Mỗi lần mở script, app sẽ tự lấy bản mới và đánh dấu API nào bị đổi.

- Gói Free của Postman **không** cho Share collection, nên app dùng **Postman API key** (`PMAK-…`, Settings → API keys, dùng được với gói Free). Người dùng **tự nhập key trong app** (⟳ Postman sync → Postman API key). Key được lưu mã hoá trên máy và không bao giờ ghi vào `.k6g`. **Claude không nhận, không lưu, không ghi key vào file nào.** Nếu người dùng dán key vào chat thì nhắc họ thu hồi key đó sau khi dùng.
- Vẫn nhận link Share → Via API (`…?access_key=…`) nếu có, và URL bất kỳ trả về JSON collection.
- Lấy uid: có MCP Postman (`mcp__postman__*`) thì tìm collection theo tên; không có thì hỏi người dùng.

Sau `build.py`, ghi link vào `.k6g` (environment là tuỳ chọn, dùng để giải `{{baseUrl}}`; bí mật bị bỏ như trong app):

```bash
python3 - <project>/Generators/<Name>.k6g "<link hoặc uid>" [<environment.json>] <<'PY'
import json, re, sys
path, link, env = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else None)
g = json.load(open(path))
values = json.load(open(env))["values"] if env else []
secret = re.compile(r"pass|pwd|secret|token|key|auth|cookie|session", re.I)  # như app: không lưu bí mật vào .k6g
g["postman"] = {"url": link, "environment": {v["key"]: v.get("value", "") for v in values if v.get("enabled", True) and not secret.search(v["key"])}}
json.dump(g, open(path, "w"), ensure_ascii=False, indent=2)
print("postman link saved:", path)
PY
```

Khi app đồng bộ (tự chạy khi mở generator, hoặc bấm ⟳ Postman sync trên thanh request):
- Ghép request theo **tên item Postman** (sau lần đầu), rồi **method + path** cùng group, rồi **method + path** ở group bất kỳ. Thư mục Postman không cần trùng group của script; request ghép được **giữ group của script** (transaction). Id giữ nguyên nên rule không lệch.
- Auth ở tab Authorization (collection/folder/request: bearer, basic, apikey header) được chuyển thành header.
- Biến của script (tên correlation, biến test data, biến Postman có giá trị rỗng) được giữ dạng `{x}`.
- Request được đánh dấu **Changed in Postman** (tooltip hiện URL cũ), **New in Postman**, hoặc **Removed from Postman** (tự tắt, không xoá). Request thêm tay và request từ LoadRunner không bị đụng tới.
- Request đã sửa tay trong app vẫn **theo Postman** ở lần đồng bộ sau. Postman là nguồn đúng.

Khi người dùng báo "API vừa đổi trên Postman": mở generator trong app (hoặc bấm Sync now), rồi bấm **✨ Fix with Claude** trên thanh request. App lưu script, gọi Claude Code chạy perf-fix (§4) và nạp lại script khi xong. Gọi từ terminal thì lưu trong app trước rồi chạy **perf-fix** (§4). Sau đồng bộ, **sửa thẳng `.k6g`, không chạy `build.py`** vì spec cũ hơn Postman. Chỉ cần xem kỹ các request có dấu. Cập nhật `spec.json` theo các thay đổi đó để lần `build.py` sau không mất. Không commit `.k6g` có link `access_key` lên repo công khai.

## 3. Hỏi cách chạy

Khi đã có `.k6g` (và Postman), hỏi bằng AskUserQuestion:

1. **Chạy trên LoadPilot:**
   - Mở project → Generators → `<name>`.
   - Bấm **Validate** (1 VU) hoặc **Run** load test.
   - Nhánh web: chạy AI Setup Wizard đến bước "Run test".

   Claude có thể đọc kết quả qua MCP `chrome-devtools` (tab Validator / log).
2. **Vòng perf-fix:** Claude tự chạy 1 VU, đọc lỗi, sửa, rồi chạy lại (§4).
3. **Chưa chạy:** giao file (§5).

Cả 1 và 2 đều gọi server thật, kể cả các API ghi dữ liệu chưa bị tắt. Người dùng chọn nghĩa là đã đồng ý. Không chạy nếu chưa hỏi.

## 4. Vòng perf-fix

```bash
~/.claude/skills/loadpilot/run.sh <project>/Generators/<name>.k6g [iterations=1]
```

Script làm các việc sau:
- Dùng codegen của app (`scripts/k6g-preview.test.ts`) để sinh `<project>/Scripts/<name>.perffix.js`. Không ghi đè script người dùng đã export.
- Chạy k6 đi kèm app (`resources/mac/<arch>/k6`), 1 VU, từ `Scripts/` (nên `../Data/*.csv` đúng như trong app).
- In ra:
  - mỗi request một dòng `status method path [group]`, kèm body nếu ≥ 400,
  - lỗi script,
  - các check fail.

Log đầy đủ nằm ở `Results/perffix/<name>.debug.log`. Log **có token/mật khẩu**: không dán ra ngoài và không commit.

Exit code: `3` lỗi codegen · `0` qua · `99` vượt threshold · khác = lỗi script.

**Mỗi vòng sửa nguyên nhân gốc ở request lỗi ĐẦU TIÊN.** Lỗi phía sau thường chỉ là hệ quả của lỗi đó.

| Triệu chứng | Nguyên nhân hay gặp | Sửa |
|---|---|---|
| `CODEGEN FAILED … {x}` | Biến chưa có nguồn | Thêm extract/constant/cột CSV |
| 401 / 403 ở request sau login | Không lấy được token: sai path extract, `sample_response` thiếu trường, sai `filter` path | Xem body response của request login trong log, sửa `json`/`regex`/`filter` |
| 401 sau khi chạy lâu | Token hết hạn | Đăng nhập lại mỗi iteration (group login đứng đầu) |
| 302 về trang login (web) | Thiếu cookie/CSRF | Correlation cho CSRF token (hidden input / header `X-XSRF-TOKEN`) |
| 400 / 422 | Body sai: giá trị cứng đã hết hạn, id không tồn tại, thiếu UUID mới | Đọc body lỗi. Thay giá trị cứng bằng extract hoặc `uuids` |
| 404 | Id trong path lấy từ response sai (rỗng, `rows[0]` không có) | Sửa path extract. Danh sách rỗng thì bật request tạo dữ liệu nền (`NNb`) |
| 409 | Trùng idempotency key / dữ liệu đã tồn tại | `uuids` hoặc dữ liệu riêng cho từng user |
| 5xx | Server hoặc body sai kiểu | Thử lại 1 lần. Còn lỗi thì so body với Postman/sheet, rồi báo người dùng |
| Check fail nhưng status 2xx/3xx | Danh sách status của rule verification thiếu mã đó | Thêm mã vào `sample_response.status` của request |
| `ReferenceError` / `TypeError` | customCode hỏng hoặc biến chưa có | Sửa snippet hoặc thứ tự request |

**Sửa ở đâu:**
- Project có `<Name>.spec.json` (nhánh A/B): sửa **spec**, rồi chạy `build.py <spec> <project> --force`. Không sửa `.k6g` bằng tay vì lần build sau sẽ mất.
- Nhánh web (`.k6g` có `recordingPath`, không có spec): sửa mảng `rules` trong `.k6g`. Rule correlation có dạng `{"type":"correlation","extractor":{"filter":{"path"},"selector":{"type":"json"|"regex",…},"variableName","extractionMode":"single"}}` (xem `build.py`). Thay thế giá trị trong request bằng rule correlation có `replacer`. Nếu chưa chắc schema thì mở generator trong app và sửa bằng UI qua MCP `chrome-devtools`.

**Giới hạn:**
- Tối đa **5 vòng**. Hết 5 vòng mà vẫn lỗi thì dừng và báo người dùng: request nào, status nào, body lỗi, đã thử những gì.
- Không làm cho qua bằng cách tắt request, nới threshold, hay bỏ check. Nếu buộc phải tắt request (vì tạo job thật, phụ thuộc dịch vụ ngoài), hỏi người dùng trước.
- Ổn với 1 iteration thì chạy thêm `run.sh <k6g> 3` để chắc chắn correlation đúng ở các vòng sau, không chỉ đúng một lần.

## 5. Giao

Báo lại ngắn:
- project + các file (`.k6g`, CSV, Postman, spec),
- số group và request theo từng kịch bản Web/API,
- correlation/parameter đã có, request đang tắt và lý do,
- kết quả lần chạy cuối (số request 2xx, check fail),
- những gì người dùng còn phải quyết: CCU/thời lượng nếu sheet không có, threshold riêng từng API, CA nội bộ.

Mở trong app: File → Open project → `<project>`. Export k6 / JMeter / VuGen từ generator.
