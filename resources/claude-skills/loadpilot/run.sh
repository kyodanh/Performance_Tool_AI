#!/bin/bash
# run.sh <project>/Generators/<name>.k6g [iterations]
# .k6g -> <project>/Scripts/<name>.perffix.js (app's own codegen) -> k6 1 VU against the REAL server.
# Writes <project>/Results/perffix/<name>.summary.json (subfolder: Analysis lists only files in Results/) and <name>.debug.log (full HTTP dump: has tokens/passwords).
set -uo pipefail
REPO="${LOADPILOT_REPO:?Set LOADPILOT_REPO to the LoadPilot source repo}"
K6="$REPO/resources/mac/$(uname -m)/k6"
[ -f "${1:-}" ] || { echo "usage: run.sh <project>/Generators/<name>.k6g [iterations]"; exit 2; }

K6G="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
PROJ="$(dirname "$(dirname "$K6G")")"
NAME="$(basename "$K6G" .k6g)"
mkdir -p "$PROJ/Scripts" "$PROJ/Results/perffix"
# .perffix.js so it never overwrites a script the user exported from the app.
OUT="$PROJ/Scripts/$NAME.perffix.js"
SUMMARY="$PROJ/Results/perffix/$NAME.summary.json"
LOG="$PROJ/Results/perffix/$NAME.debug.log"

if ! (cd "$REPO" && K6G="$K6G" OUT="$OUT" node_modules/.bin/vitest run scripts/k6g-preview.test.ts >"$LOG" 2>&1); then
  echo "CODEGEN FAILED (schema or {placeholder} left in script):"; grep -E "Error|expected|toMatch" "$LOG" | head -20; exit 3
fi

# Run from Scripts/ so ../Data/*.csv resolves like in the app.
cd "$PROJ/Scripts"
"$K6" run -q --vus 1 --iterations "${2:-1}" --http-debug=full --summary-export "$SUMMARY" "$NAME.perffix.js" >"$LOG" 2>&1
CODE=$?
echo "k6 exit $CODE  (0 ok, 99 threshold failed, other = script error)"
echo "script  $OUT"; echo "summary $SUMMARY"; echo "log     $LOG"

# Compact view for the fix loop: status + request per line, response body for >= 400, failed checks.
python3 - "$LOG" "$SUMMARY" <<'PY'
import json, re, sys
log, summary = sys.argv[1:3]
reqs, order = {}, []
for line in open(log, encoding="utf-8", errors="replace"):
    m = re.search(r'msg="((?:Request|Response):\\n(?:[^"\\]|\\.)*)".*?group="([^"]*)".*?request_id=(\S+)', line)
    if not m:
        continue
    try:  # Go-quoted string; json keeps UTF-8 (Vietnamese) intact, unicode_escape would not
        msg = json.loads('"' + m.group(1) + '"')
    except ValueError:
        msg = m.group(1).replace("\\n", "\n").replace('\\"', '"')
    kind, head, body = msg.split("\n", 2)[0], msg.split("\n")[1], msg.split("\n\n", 1)[-1]
    r = reqs.setdefault(m.group(3), {"group": m.group(2).lstrip(":")})
    if m.group(3) not in order:
        order.append(m.group(3))
    if kind.startswith("Request"):
        r["req"] = head.rsplit(" HTTP/", 1)[0]
    else:
        r["status"], r["body"] = head.split(" ")[1], body.strip()
print("--- requests (status  method path  [group])")
for rid in order:
    r = reqs[rid]
    print(f"{r.get('status', '???')}  {r.get('req', '?')[:120]}  [{r['group']}]")
    if r.get("status", "0")[:1] in "45":
        print("     body:", r["body"][:300].replace("\n", " "))
print("--- script errors")
for line in open(log, encoding="utf-8", errors="replace"):
    if re.search(r"level=error|ReferenceError|TypeError|GoError", line):
        print(" ", line.strip()[:300])
print("--- failed checks")
try:
    d = json.load(open(summary))
except Exception as e:
    sys.exit(f"no summary: {e}")
def walk(g):
    for c in g.get("checks", {}).values():
        if c.get("fails"):
            print(f"  {g.get('path') or '/'} :: {c['name']}  fails={c['fails']}")
    for sub in g.get("groups", {}).values():
        walk(sub)
walk(d.get("root_group", {}))
m = d.get("metrics", {})
print("http_req_failed", m.get("http_req_failed", {}).get("value"), " checks", m.get("checks", {}).get("value"))
PY
exit $CODE
