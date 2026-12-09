#!/usr/bin/env python3
"""spec.json -> k6 Studio generator (.k6g) + Postman collection/environment + users CSV.

Stdlib only. Usage: python3 build.py spec.json [project_dir] [--force]   (default ~/Documents/<spec.project or spec.name>)
Creates/updates a LoadPilot project: Generators/<name>.k6g, Data/<name>_users.csv, Postman files + spec at the root.
Spec format: see SKILL.md. `{name}` in url/headers/body is a variable:
  - extract var (from an earlier response)  -> .k6g named correlation rule, Postman test script
  - constant / csv column                   -> .k6g testData variable, Postman environment
  - per-iteration uuid                      -> .k6g customCode rule, Postman pre-request script
"""
import csv
import json
import re
import sys
import time
import uuid
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

PLACEHOLDER = re.compile(r"\{([A-Za-z0-9_]+)\}")


def rid(seed):
    # Stable ids so rebuilding the same spec gives a diffable file.
    return str(uuid.uuid5(uuid.NAMESPACE_URL, seed))


def load_spec(path):
    spec = json.loads(Path(path).read_text(encoding="utf-8"))
    spec.setdefault("constants", {})
    spec.setdefault("uuids", [])
    spec.setdefault("think_time", 1)
    spec.setdefault("error_rate", 0.01)
    spec.setdefault("http_timeout", 120)
    return spec


def known_vars(spec):
    names = set(spec["constants"]) | set(spec["uuids"])
    names |= set(spec.get("users", {}).get("columns", []))
    for r in spec["requests"]:
        names |= {e["var"] for e in r.get("extract", [])}
    return names


def check(spec):
    """Every {var} used must be defined before it is used. Fail loudly, not at k6 runtime."""
    defined = set(spec["constants"]) | set(spec["uuids"]) | set(spec.get("users", {}).get("columns", []))
    from_disabled = set()
    errors = []
    for r in spec["requests"]:
        text = r["url"] + json.dumps(r.get("headers", {})) + (r.get("body") or "")
        for name in PLACEHOLDER.findall(text):
            if name not in defined and name in known_vars(spec):
                errors.append(f"{r['name']}: {{{name}}} is used before the request that extracts it")
            elif name in from_disabled and not r.get("disabled"):
                errors.append(f"{r['name']}: {{{name}}} comes from a disabled request, disable this one too")
        extracted = {e["var"] for e in r.get("extract", [])}
        defined |= extracted
        from_disabled = (from_disabled | extracted) if r.get("disabled") else (from_disabled - extracted)
    if errors:
        sys.exit("spec error:\n  " + "\n  ".join(errors))


# ---------- k6 Studio .k6g ----------

def k6_text(text, spec):
    # uuid vars have no rule that names them, so point at the script variable directly.
    for name in spec["uuids"]:
        text = text.replace("{" + name + "}", "${correlation_vars['" + name + "']}")
    return text


def manual_request(i, r, spec, t0):
    url = k6_text(r["url"], spec)
    parts = urlsplit(r["url"])
    path = parts.path + (f"?{parts.query}" if parts.query else "")
    headers = [[k, k6_text(v, spec)] for k, v in r.get("headers", {}).items()]
    body = k6_text(r["body"], spec) if r.get("body") is not None else None
    start = t0 + i * 2
    req = {
        "headers": headers,
        "cookies": [],
        "query": [[k, v] for k, v in parse_qsl(parts.query, keep_blank_values=True)],
        "scheme": parts.scheme,
        "host": parts.hostname,
        "method": r["method"],
        "path": k6_text(path, spec),
        "content": body,
        "timestampStart": start,
        "timestampEnd": start + 0.5,
        "contentLength": len((body or "").encode()),
        "httpVersion": "HTTP/1.1",
        "url": url,
    }
    out = {"id": rid(f"req:{i}:{r['name']}"), "request": req, "group": r["group"], "comment": r["name"]}
    sample = r.get("sample_response")
    if sample:
        content = sample.get("body", "")
        if not isinstance(content, str):
            content = json.dumps(content, ensure_ascii=False)
        status = sample.get("status", 200)
        out["response"] = {
            "headers": [[k, v] for k, v in sample.get("headers", {"content-type": "application/json"}).items()],
            "cookies": [],
            "reason": "Found" if 300 <= status < 400 else "OK",
            "statusCode": status,
            "content": content,
            "path": path,
            "timestampStart": start + 0.5,
            "timestampEnd": start + 1,
            "httpVersion": "HTTP/1.1",
            "contentLength": len(content.encode()),
        }
    return out


def correlation_rule(i, r, e):
    parts = urlsplit(r["url"])
    filt = e.get("filter") or parts.path
    if "json" in e:
        selector = {"type": "json", "from": "body", "path": e["json"]}
    else:
        selector = {"type": "regex", "from": e.get("from", "body"), "regex": e["regex"]}
    return {
        "id": rid(f"corr:{i}:{e['var']}"),
        "enabled": True,
        "type": "correlation",
        "extractor": {"filter": {"path": filt}, "selector": selector, "variableName": e["var"], "extractionMode": "single"},
    }


def build_k6g(spec, users_file):
    t0 = time.time()
    reqs = [manual_request(i, r, spec, t0) for i, r in enumerate(spec["requests"])]
    rules = []
    for i, r in enumerate(spec["requests"]):
        rules += [correlation_rule(i, r, e) for e in r.get("extract", [])]
    for name in spec["uuids"]:
        first = next(r for r in spec["requests"] if "{" + name + "}" in r["url"] + json.dumps(r.get("headers", {})) + (r.get("body") or ""))
        rules.append({
            "id": rid(f"uuid:{name}"), "enabled": True, "type": "customCode",
            "filter": {"path": urlsplit(first["url"]).path}, "placement": "before",
            "snippet": f"correlation_vars['{name}'] = crypto.randomUUID()",
        })
    status_codes = sorted({r.get("sample_response", {}).get("status", 200) for r in spec["requests"]})
    rules.append({
        "id": rid("verify-status"), "enabled": True, "type": "verification", "filter": {"path": ""},
        "target": "status", "operator": "matches",
        "value": {"type": "statusList", "codes": ", ".join(str(c) for c in status_codes)},
    })

    variables = [{"name": k, "value": str(v)} for k, v in spec["constants"].items()]
    files = []
    if users_file:
        files = [{"name": f"../Data/{users_file}"}]
        variables += [{"name": c, "value": "", "file": {"fileName": f"../Data/{users_file}", "propertyName": c}}
                      for c in spec["users"]["columns"]]

    load = spec.get("load", {"vus": 1, "ramp": "1m", "hold": "1m"})
    return {
        "version": "3.0",
        "recordingPath": "",
        "options": {
            "loadProfile": {"executor": "ramping-vus", "stages": [
                {"target": load["vus"], "duration": load["ramp"]},
                {"target": load["vus"], "duration": load["hold"]},
                {"target": 0, "duration": load.get("ramp_down", "30s")},
            ]},
            "thinkTime": {"sleepType": "groups", "timing": {"type": "fixed", "value": spec["think_time"]}, "overrides": {}},
            "rendezvous": {},
            "loops": {},
            "thresholds": [{"id": rid("thr-failed"), "metric": "http_req_failed", "statistic": "rate",
                            "condition": "<", "value": spec["error_rate"], "stopTest": False, "enabled": True}],
            "httpTimeout": spec["http_timeout"],
            "cloud": {"loadZones": {"distribution": "even", "zones": []}},
        },
        "testData": {"variables": variables, "files": files},
        "rules": rules,
        "allowlist": [],
        "manualRequests": reqs,
        "excludedRequests": [],
        "disabledRequests": [m["id"] for m, r in zip(reqs, spec["requests"]) if r.get("disabled")],
        "requestOverrides": {},
        "groupMoves": {},
        "groupRenames": {},
        "groupOrder": list(dict.fromkeys(r["group"] for r in spec["requests"])),
        "includeStaticAssets": False,
        "scriptName": f"{spec['name']}.js",
        "wizardUsed": False,
    }


# ---------- Postman ----------

def pm_text(text, names):
    return PLACEHOLDER.sub(lambda m: "{{" + m.group(1) + "}}" if m.group(1) in names else m.group(0), text)


def pm_extract_line(e):
    var = e["var"]
    if "json" in e:
        path = re.sub(r"\[(\d+)\]", r".\1", e["json"]).lstrip("$.")
        expr = "pm.response.json()" + "".join(f"[{p}]" if p.isdigit() else f"[{json.dumps(p)}]" for p in path.split("."))
        return f"pm.collectionVariables.set({json.dumps(var)}, {expr});"
    src = "pm.response.text()" if e.get("from", "body") == "body" else \
        "pm.response.headers.all().map(h => h.key + ': ' + h.value).join('\\n')"
    return (f"{{ const m = {src}.match(new RegExp({json.dumps(e['regex'])}));"
            f" pm.expect(m, {json.dumps(var + ' not found')}).to.not.be.null;"
            f" pm.collectionVariables.set({json.dumps(var)}, m[1]); }}")


def pm_item(r, names, spec):
    tests = [f"pm.test('status {r.get('sample_response', {}).get('status', 200)}', () => "
             f"pm.response.to.have.status({r.get('sample_response', {}).get('status', 200)}));"]
    if r.get("max_ms"):
        tests.append(f"pm.test('< {r['max_ms']} ms', () => pm.expect(pm.response.responseTime).to.be.below({r['max_ms']}));")
    tests += [pm_extract_line(e) for e in r.get("extract", [])]
    used = r["url"] + json.dumps(r.get("headers", {})) + (r.get("body") or "")
    pre = [f"pm.collectionVariables.set('{n}', require('uuid').v4());" for n in spec["uuids"]
           if "{" + n + "}" in used and r is next(x for x in spec["requests"] if "{" + n + "}" in
                                                    x["url"] + json.dumps(x.get("headers", {})) + (x.get("body") or ""))]
    if r.get("disabled"):
        pre.insert(0, "pm.execution.skipRequest(); // [TẮT] xoá dòng này để bật")
    item = {
        "name": r["name"],
        "request": {
            "method": r["method"],
            "header": [{"key": k, "value": pm_text(v, names)} for k, v in r.get("headers", {}).items()],
            "url": pm_text(r["url"], names),
            "description": r.get("note", ""),
        },
        "event": [{"listen": "test", "script": {"type": "text/javascript", "exec": tests}}],
    }
    if pre:
        item["event"].insert(0, {"listen": "prerequest", "script": {"type": "text/javascript", "exec": pre}})
    if r.get("body") is not None:
        ctype = r.get("headers", {}).get("Content-Type", "")
        if "x-www-form-urlencoded" in ctype:
            item["request"]["body"] = {"mode": "urlencoded", "urlencoded": [
                {"key": k, "value": pm_text(v, names)} for k, v in parse_qsl(r["body"], keep_blank_values=True)]}
        else:
            item["request"]["body"] = {"mode": "raw", "raw": pm_text(r["body"], names),
                                       "options": {"raw": {"language": "json"}}}
    if r.get("follow_redirects") is False:
        item["protocolProfileBehavior"] = {"followRedirects": False}
    if r.get("disabled"):
        item["name"] = "[TẮT] " + item["name"]
    return item


def build_postman(spec):
    names = known_vars(spec)
    folders = {}
    for r in spec["requests"]:
        folders.setdefault(r["group"], []).append(pm_item(r, names, spec))
    collection = {
        "info": {"_postman_id": rid("postman:" + spec["name"]), "name": spec["name"],
                 "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
        "item": [{"name": g, "item": items} for g, items in folders.items()],
        "variable": [{"key": n, "value": ""} for n in sorted(names - set(spec["constants"]))],
    }
    first_user = dict(zip(spec["users"]["columns"], spec["users"]["rows"][0])) if spec.get("users") else {}
    environment = {
        "id": rid("env:" + spec["name"]), "name": spec["name"],
        "values": [{"key": k, "value": str(v), "enabled": True}
                   for k, v in {**spec["constants"], **first_user}.items()],
    }
    return collection, environment


PROJECT_FOLDERS = ["Recordings", "Generators", "Scripts", "Data", "Browser", "Results"]  # src/constants/workspace.ts


def main():
    args = [a for a in sys.argv[1:] if a != "--force"]
    force = "--force" in sys.argv
    spec_path = Path(args[0])
    spec = load_spec(spec_path)
    check(spec)

    # Output is always a LoadPilot project: the app only lists Generators/*.k6g and reads Data/*.
    # Default ~/Documents/<project>, next to the user's other projects.
    out = Path(args[1]).expanduser() if len(args) > 1 else \
        Path.home() / "Documents" / spec.get("project", spec["name"])
    existing = out / "Generators" / f"{spec['name']}.k6g"
    if existing.exists() and not force:
        sys.exit(f"{existing} already exists. Ask the user, then rerun with --force or change spec.name.")
    is_new = not (out / "Generators").is_dir()
    for folder in PROJECT_FOLDERS:
        (out / folder).mkdir(parents=True, exist_ok=True)
    gen_dir, data_dir = out / "Generators", out / "Data"
    if spec_path.resolve() != (out / spec_path.name).resolve():
        (out / spec_path.name).write_text(spec_path.read_text(encoding="utf-8"), encoding="utf-8")
    print(("created project " if is_new else "project ") + str(out))

    users_file = None
    if spec.get("users"):
        users_file = f"{spec['name']}_users.csv"
        with open(data_dir / users_file, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(spec["users"]["columns"])
            w.writerows(spec["users"]["rows"])

    dump = lambda p, d: (out / p).write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
    k6g = gen_dir / f"{spec['name']}.k6g"
    k6g.write_text(json.dumps(build_k6g(spec, users_file), ensure_ascii=False, indent=2), encoding="utf-8")
    collection, environment = build_postman(spec)
    dump(f"{spec['name']}.postman_collection.json", collection)
    dump(f"{spec['name']}.postman_environment.json", environment)
    print(f"wrote {k6g}\n      {out}/{spec['name']}.postman_collection.json, .postman_environment.json"
          + (f"\n      {data_dir / users_file}" if users_file else ""))


if __name__ == "__main__":
    main()
