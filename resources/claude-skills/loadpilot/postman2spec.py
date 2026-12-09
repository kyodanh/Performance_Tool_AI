#!/usr/bin/env python3
"""Postman collection (v2.1) [+ environment] -> spec.json for ../api-sheet-to-perf/build.py.

Stdlib only. Usage: python3 postman2spec.py collection.json [environment.json] [-o spec.json] [--project NAME]
Mechanical part only. Prints a TODO list of what Claude must finish by hand:
untranslated pm.*.set(...) extractors, extracts without a saved example response, undefined {{vars}}.
"""
import argparse
import json
import re
import sys
from pathlib import Path

PM_VAR = re.compile(r"\{\{\s*([^}\s]+)\s*\}\}")
SET_CALL = re.compile(r"pm\.(?:environment|collectionVariables|globals|variables)\.set\(\s*['\"]([^'\"]+)['\"]\s*,\s*(.+?)\)\s*(?:;|\}|$)")
UUID_EXPR = re.compile(r"require\(\s*['\"]uuid['\"]\s*\)\.v4\(\)|crypto\.randomUUID\(\)|\{\{\$(?:guid|randomUUID)\}\}")
JSON_ALIAS = re.compile(r"(?:var|let|const)\s+(\w+)\s*=\s*(?:pm\.response\.json\(\)|JSON\.parse\(\s*responseBody\s*\))")
DYNAMIC = {"$guid": "guid", "$randomUUID": "guid"}  # Postman dynamic vars -> per-iteration uuid


def slug(text):
    return re.sub(r"[^A-Za-z0-9_]+", "_", text).strip("_") or "Collection"


def to_spec_text(text, uuids):
    def repl(m):
        name = m.group(1)
        if name in DYNAMIC:
            uuids.add(DYNAMIC[name])
            return "{" + DYNAMIC[name] + "}"
        return "{" + name + "}"
    return PM_VAR.sub(repl, text)


def json_path(expr, aliases):
    """`jsonData.data.items[0].id` / `pm.response.json().token` -> `data.items[0].id`, else None."""
    expr = expr.strip()
    for root in ["pm.response.json()", *aliases]:
        if expr == root:
            return None
        if expr.startswith(root + ".") or expr.startswith(root + "["):
            rest = expr[len(root):].lstrip(".")
            rest = re.sub(r"\[['\"]([^'\"]+)['\"]\]", r".\1", rest).lstrip(".")
            return rest if re.fullmatch(r"[\w.\[\]]+", rest) else None
    return None


def script_lines(item, listen):
    lines = []
    for ev in item.get("event", []):
        if ev.get("listen") == listen:
            exec_ = ev.get("script", {}).get("exec", [])
            lines += exec_ if isinstance(exec_, list) else exec_.splitlines()
    return lines


def extracts(item, todo):
    lines = script_lines(item, "test")
    aliases = JSON_ALIAS.findall("\n".join(lines))
    out = []
    for line in lines:
        m = SET_CALL.search(line)
        if not m:
            continue
        var, expr = m.groups()
        path = json_path(expr, aliases)
        if path:
            out.append({"var": var, "json": path})
        else:
            todo.append(f"{item['name']}: translate extractor by hand -> {var} = {expr}")
    return out


def body_of(req):
    body = req.get("body") or {}
    mode = body.get("mode")
    if mode == "raw":
        return body.get("raw") or None
    if mode == "urlencoded":
        return "&".join(f"{p['key']}={p.get('value', '')}" for p in body.get("urlencoded", []) if not p.get("disabled"))
    if mode in ("formdata", "file", "graphql"):
        return "__TODO__"
    return None


def sample(item):
    for resp in item.get("response", []):  # saved examples
        headers = {h["key"]: h["value"] for h in resp.get("header", []) if isinstance(h, dict)}
        text = resp.get("body") or ""
        try:
            content = json.loads(text)
        except ValueError:
            content = text
        return {"status": resp.get("code", 200), "headers": headers or {"content-type": "application/json"}, "body": content}
    return None


def walk(items, group, out):
    for it in items:
        if "item" in it:  # folder: top-level folder name is the group
            walk(it["item"], group or it["name"], out)
        else:
            out.append((group or it["name"], it))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("collection")
    ap.add_argument("environment", nargs="?")
    ap.add_argument("-o", "--out")
    ap.add_argument("--project")
    a = ap.parse_args()

    col = json.loads(Path(a.collection).read_text(encoding="utf-8"))
    env = json.loads(Path(a.environment).read_text(encoding="utf-8")) if a.environment else {"values": []}
    constants = {v["key"]: v.get("value", "") for v in col.get("variable", []) if v.get("value") not in (None, "")}
    constants.update({v["key"]: v.get("value", "") for v in env.get("values", []) if v.get("enabled", True)})

    flat = []
    walk(col.get("item", []), None, flat)
    todo, uuids, requests = [], set(), []
    groups = list(dict.fromkeys(g for g, _ in flat))
    for group, item in flat:
        req = item["request"] if isinstance(item["request"], dict) else {"method": "GET", "url": item["request"]}
        url = req.get("url", "")
        url = url.get("raw", "") if isinstance(url, dict) else url
        body = body_of(req)
        if body == "__TODO__":
            todo.append(f"{item['name']}: body mode {req['body']['mode']} not converted, fill body by hand")
            body = None
        pre = script_lines(item, "prerequest")
        for line in pre:
            m = SET_CALL.search(line)
            if m and UUID_EXPR.search(m.group(2)):
                uuids.add(m.group(1))
            elif m:
                todo.append(f"{item['name']}: pre-request sets {m.group(1)} = {m.group(2)}, translate by hand")
        r = {
            "group": f"{groups.index(group) + 1:02d}. {group}",
            "name": item["name"],
            "method": req.get("method", "GET"),
            "url": to_spec_text(url, uuids),
            "headers": {h["key"]: to_spec_text(h.get("value", ""), uuids) for h in req.get("header", []) if not h.get("disabled")},
            "body": to_spec_text(body, uuids) if body else None,
            "extract": extracts(item, todo),
            "note": "Postman: " + a.collection.split("/")[-1],
        }
        if any("skipRequest" in line for line in pre):
            r["disabled"] = True
            r["name"] = r["name"].removeprefix("[TẮT] ")
        if item.get("protocolProfileBehavior", {}).get("followRedirects") is False:
            r["follow_redirects"] = False
        s = sample(item)
        if s:
            r["sample_response"] = s
        elif r["extract"]:
            todo.append(f"{item['name']}: no saved example response, add sample_response containing "
                        + ", ".join(e["json"] for e in r["extract"]))
        requests.append(r)

    # Postman also accepts {{x}} set by scripts we could not translate; flag every unknown one.
    defined = set(constants) | uuids
    for r in requests:
        for name in re.findall(r"\{([A-Za-z0-9_.$-]+)\}", r["url"] + json.dumps(r["headers"]) + (r["body"] or "")):
            if name not in defined:
                todo.append(f"{r['name']}: {{{name}}} has no value yet (constant, users column, or extract)")
        defined |= {e["var"] for e in r["extract"]}

    name = slug(col.get("info", {}).get("name", "Collection"))
    spec = {
        "project": a.project or name.split("_")[0],
        "name": name,
        "source": [a.collection] + ([a.environment] if a.environment else []),
        "load": {"vus": 10, "ramp": "1m", "hold": "5m"},
        "constants": constants,
        "uuids": sorted(uuids),
        "requests": requests,
    }
    out = Path(a.out or Path(a.collection).with_suffix("").with_suffix(".spec.json"))
    out.write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote {out}  ({len(requests)} requests, {len(groups)} groups)")
    for t in dict.fromkeys(todo):
        print("TODO", t)
    sys.exit(0)


if __name__ == "__main__":
    main()
