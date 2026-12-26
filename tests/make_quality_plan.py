"""Writes tests/e2e/p10_quality.json: the v2 template quality check on EXPORTED videos.
Usage: python3 tests/make_quality_plan.py [template ids...]  (default: all 13 flagships)."""
import json, pathlib, re, sys

ids = sys.argv[1:] or re.findall(r'id: "(fx-[a-z0-9-]+)"', pathlib.Path("src/core/templates/flagships.ts").read_text())
setup = json.loads(pathlib.Path("tests/e2e/p9_acceptance.json").read_text())["steps"][:5]
steps = setup + [
    {"eval": "location.hash = location.hash.replace(/\\/?$/, '/qa'); 'ok'"},
    {"eval": "(async()=>{const t0=Date.now(); while(Date.now()-t0<30000){ if (window.__qa) return 'qa ready'; await new Promise(r=>setTimeout(r,300)); } return 'TIMEOUT'; })()", "log": "qa", "expect": "qa ready"},
]
for t in ids:
    steps += [
        {"eval": f"window.__qa.run('{t}', 15).catch(e => 'ERROR ' + e.message)", "log": f"quality {t}", "expect": "^PASS"},
        {"eval": "window.__qa.sheet()", "saveTo": f"${{SHOTS}}/quality_{t}.jpg", "log": "contact sheet"},
        {"eval": "window.__qa.worst()", "saveTo": f"${{SHOTS}}/quality_{t}_worst.jpg", "log": "worst preview/export pair"},
        {"eval": "window.__qa.mp4()", "saveTo": f"${{SHOTS}}/quality_{t}.mp4", "log": "video"},
    ]
plan = {"url": "http://127.0.0.1:8766/#/", "load": 3000, "steps": steps}
pathlib.Path("tests/e2e/p10_quality.json").write_text(json.dumps(plan, indent=1) + "\n")
print(f"p10_quality.json: {len(ids)} templates")
