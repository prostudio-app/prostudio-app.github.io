"""Builds the template review page (index.html + contact sheets) from a quality-check log.
Usage: python3 tests/make_review_page.py <q_log> <shots_dir> <out_dir>
The page is for the user's approval of each flagship's exported video (brief §13)."""
import html, json, pathlib, re, shutil, sys

log, shots, out = map(pathlib.Path, sys.argv[1:4])
out.mkdir(parents=True, exist_ok=True)
NAMES = {1: "Several transitions", 2: "Visibly different, never repeated", 3: "Effects applied", 4: "Text visible and animating",
         5: "Chosen length", 6: "Cuts on the beat", 7: "Music drops get impact cuts", 8: "Export matches preview", 9: "Saved for review", 10: "No jumps, calm transition rate"}
rows = []
for line in log.read_text().splitlines():
    m = re.match(r"quality (fx-[a-z-]+): (PASS|FAIL) (.+?) \(export (\d+)s[^)]*\) \| (.*)$", line)
    if not m:
        continue
    tid, verdict, name, secs, rest = m.groups()
    checks = []
    for part in rest.split(" | "):
        c = re.match(r"([✓✗])(\d) (.*)", part.strip())
        if c:
            checks.append({"ok": c.group(1) == "✓", "n": int(c.group(2)), "what": c.group(3)})
    sheet = shots / f"quality_{tid}.jpg"
    if sheet.exists():
        shutil.copy(sheet, out / f"{tid}.jpg")
    rows.append({"id": tid, "name": name, "pass": verdict == "PASS", "export": int(secs), "checks": checks})

passed = sum(r["pass"] for r in rows)
esc = html.escape

def card(r):
    checks = "".join(
        f'<li class="{"ok" if c["ok"] else "bad"}"><b>{"✓" if c["ok"] else "✗"} {esc(NAMES.get(c["n"], str(c["n"])))}</b><span>{esc(c["what"])}</span></li>'
        for c in r["checks"])
    return f'''<article class="tpl" id="{r["id"]}">
  <header><h2>{esc(r["name"])}</h2><span class="verdict {"ok" if r["pass"] else "bad"}">{"All checks pass" if r["pass"] else "Checks failed"}</span></header>
  <img src="{r["id"]}.jpg" alt="12 frames from the exported {esc(r["name"])} video" loading="lazy">
  <details><summary>The 9 checks on the exported MP4</summary><ul class="checks">{checks}</ul></details>
  <fieldset class="vote"><legend>Your decision</legend>
    <label><input type="radio" name="v-{r["id"]}" id="ok-{r["id"]}" value="approve"> Approve</label>
    <label><input type="radio" name="v-{r["id"]}" id="no-{r["id"]}" value="change"> Needs changes</label>
    <textarea id="note-{r["id"]}" rows="2" placeholder="What should change (optional)"></textarea>
  </fieldset>
</article>'''

page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pro Studio template review</title>
<meta name="claude:search" content="A review page for video editing templates: each template shows 12 frames from its exported video and the automatic checks it passed. The reader approves each template or asks for changes, then copies the decisions. Looks like a dark contact-sheet gallery.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;800&display=swap" rel="stylesheet">
<style>
:root{{color-scheme:light dark;--bg:light-dark(#f4f5fb,#070c20);--panel:light-dark(#ffffff,#0f1636);--ink:light-dark(#0d1230,#eef0ff);--muted:light-dark(#4c5380,#9097c4);--line:light-dark(#d9dcef,#263066);--accent:light-dark(#5e3fa0,#c9b8ff);--gold:light-dark(#9a6b00,#f0c04a);--ok:light-dark(#08754a,#34d399);--bad:light-dark(#b42318,#f87171)}}
:root[data-theme=light]{{color-scheme:light}}:root[data-theme=dark]{{color-scheme:dark}}
*{{box-sizing:border-box;min-width:0}}
body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Manrope,system-ui,sans-serif;overflow-x:clip}}
main{{max-width:1240px;margin:0 auto;padding:24px 16px 64px}}
h1{{font-size:clamp(30px,5vw,48px);line-height:1.05;margin:8px 0 12px;font-weight:800}}
.lead{{max-width:70ch;color:var(--muted);margin:0 0 20px}}
.stats{{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 24px}}
.stat{{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:12px 16px}}
.stat b{{display:block;font-size:32px;line-height:1.1;font-weight:800}}
.stat span{{color:var(--muted);font-size:14px}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,560px),1fr));gap:20px}}
.tpl{{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:16px;display:flex;flex-direction:column;gap:12px}}
.tpl header{{display:flex;align-items:center;gap:10px;flex-wrap:wrap}}
.tpl h2{{margin:0;font-size:22px;flex:1}}
.verdict{{font-size:13px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid currentColor}}
.ok{{color:var(--ok)}}.bad{{color:var(--bad)}}
.tpl img{{width:100%;height:auto;border-radius:12px;display:block;background:#000}}
details summary{{cursor:pointer;color:var(--accent);font-weight:600;min-height:44px;display:flex;align-items:center}}
.checks{{list-style:none;padding:0;margin:0;display:grid;gap:8px}}
.checks li{{display:grid;gap:2px}}.checks span{{color:var(--muted);font-size:14px;overflow-wrap:anywhere}}
.vote{{border:1px solid var(--line);border-radius:14px;padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center}}
.vote legend{{font-weight:700;padding:0 4px}}
.vote label{{display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}}
.vote input[type=radio]{{width:20px;height:20px;accent-color:var(--accent)}}
textarea{{width:100%;font:16px Manrope,sans-serif;border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:var(--bg);color:var(--ink)}}
.bar{{position:sticky;bottom:0;background:var(--panel);border-top:1px solid var(--line);padding:12px 16px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap}}
button{{font:700 16px Manrope,sans-serif;min-height:48px;padding:0 22px;border-radius:14px;border:0;background:var(--accent);color:var(--bg);cursor:pointer}}
button:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible{{outline:3px solid var(--gold);outline-offset:2px}}
#copied{{color:var(--muted);font-size:14px}}
</style></head><body>
<main>
<p class="lead" style="margin:0;color:var(--gold);font-weight:700">Pro Studio · v2 flagship templates</p>
<h1>{passed} of {len(rows)} templates pass every check on their exported video</h1>
<p class="lead">Each template was built from the same 10 photos and 5 clips at 15 seconds, exported as an MP4, and the exported file was checked: transitions, effects, text, length, beat timing, music drops and a match with the preview. Whether it looks professional is your call: approve each one or say what should change, then tap “Copy my decisions” and paste the text back in the chat. The test pictures are local test images, not part of the app.</p>
<div class="stats">
  <div class="stat"><b>{len(rows)}</b><span>flagship templates</span></div>
  <div class="stat"><b>{passed}</b><span>pass all 9 checks</span></div>
  <div class="stat"><b>15 s</b><span>720p, 24 fps exports</span></div>
</div>
<div class="grid">{"".join(card(r) for r in rows)}</div>
</main>
<div class="bar"><button type="button" id="copy">Copy my decisions</button><span id="copied" aria-live="polite"></span></div>
<script>
{{
  const ids = {json.dumps([[r["id"], r["name"]] for r in rows])};
  const KEY = "ps-review-v1";
  const save = () => {{ try {{ const s = {{}}; for (const [id] of ids) s[id] = {{ v: (document.querySelector(`input[name="v-${{id}}"]:checked`) || {{}}).value || "", n: document.getElementById("note-" + id).value }}; localStorage.setItem(KEY, JSON.stringify(s)); }} catch (e) {{}} }};
  try {{ const s = JSON.parse(localStorage.getItem(KEY) || "{{}}"); for (const [id] of ids) {{ const x = s[id]; if (!x) continue; if (x.v) {{ const r = document.querySelector(`input[name="v-${{id}}"][value="${{x.v}}"]`); if (r) r.checked = true; }} document.getElementById("note-" + id).value = x.n || ""; }} }} catch (e) {{}}
  document.addEventListener("input", save);
  document.getElementById("copy").addEventListener("click", async () => {{
    const lines = ids.map(([id, name]) => {{ const v = (document.querySelector(`input[name="v-${{id}}"]:checked`) || {{}}).value || "no decision"; const n = document.getElementById("note-" + id).value.trim(); return `${{name}}: ${{v === "approve" ? "APPROVE" : v === "change" ? "NEEDS CHANGES" : "no decision"}}${{n ? " - " + n : ""}}`; }});
    const out = document.getElementById("copied");
    try {{ await navigator.clipboard.writeText("Template review\\n" + lines.join("\\n")); out.textContent = "Copied. Paste it in the chat."; }}
    catch (e) {{ out.textContent = "Copy was blocked: select and copy this instead: " + lines.join(" | "); }}
  }});
}}
</script>
</body></html>
'''
(out / "index.html").write_text(page)
print(f"{len(rows)} templates, {passed} pass -> {out / 'index.html'}")
