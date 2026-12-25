// Headless-Chrome test driver: node tests/cdp.mjs plan.json
// plan = { url, load (ms), flags?: [chrome flags], shots?: dir, steps: [{ wait, eval, log, files: {selector, paths}, shot }] }
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const plan = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const MEDIA = process.env.MEDIA || path.join(os.tmpdir(), "pro_studio_media"); // made by tests/make_media.sh
const shots = plan.shots || path.join(os.tmpdir(), "pro_studio_shots");
fs.mkdirSync(shots, { recursive: true });
const port = 9333 + Math.floor(Math.random() * 500);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), "pro_studio_prof_"));
const flags = plan.flags || ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"];
const ch = spawn("google-chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run",
  "--password-store=basic", "--autoplay-policy=no-user-gesture-required", ...flags, "about:blank"], { detached: true, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, failed = false;
const pend = {}, errors = [];
try {
  let target;
  for (let i = 0; i < 360 && !target; i++) {
    await sleep(250);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* not up yet */ }
  }
  if (!target) throw new Error("chrome did not start");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") {
      const msg = d.params.args.map((a) => a.value || a.description).join(" ");
      // Emscripten's own notice when a wasm download is cut off (e.g. by a page reload) and it
      // retries another way: the retry is the designed behaviour, not a failure
      if (!/falling back to ArrayBuffer instantiation/.test(msg)) errors.push(msg);
    }
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Page.navigate", { url: plan.url });
  await sleep(plan.load || 5000);
  for (const st of plan.steps) {
    if (st.wait) await sleep(st.wait);
    if (st.files) {
      const doc = await send("DOM.getDocument", {});
      const q = await send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: st.files.selector });
      const files = st.files.paths.map((x) => x.replace("${MEDIA}", MEDIA));
      const r = await send("DOM.setFileInputFiles", { nodeId: q.result.nodeId, files });
      console.log("files:", r.error ? JSON.stringify(r.error) : st.files.paths.map((x) => path.basename(x)).join(", "));
    }
    if (st.eval) {
      const r = await send("Runtime.evaluate", { expression: st.eval, awaitPromise: true, returnByValue: true });
      const v = r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description;
      console.log((st.log || "eval") + ":", typeof v === "string" ? v : JSON.stringify(v));
      if (st.expect && !(typeof v === "string" && new RegExp(st.expect).test(v))) {
        failed = true;
        console.log("  FAIL: expected /" + st.expect + "/");
        // evidence for the failure: what the screen showed, and a screenshot
        const why = await send("Runtime.evaluate", { expression: "location.hash + ' || ' + document.body.innerText.replace(/\\n+/g, ' | ').slice(0, 500)", returnByValue: true });
        console.log("  SCREEN: " + (why.result?.result?.value ?? "(page not responding)"));
        const shot = await send("Page.captureScreenshot", { format: "png" });
        if (shot.result) { const f = path.join(shots, `FAIL_${path.basename(process.argv[2], ".json")}_${plan.steps.indexOf(st)}.png`); fs.writeFileSync(f, Buffer.from(shot.result.data, "base64")); console.log("  SHOT: " + f); }
      }
    }
    if (st.shot) {
      const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: !!st.full });
      fs.writeFileSync(path.join(shots, st.shot + ".png"), Buffer.from(r.result.data, "base64"));
      console.log("shot", st.shot);
    }
  }
  console.log("ERRORS:", errors.length ? errors.slice(0, 5).join(" | ") : "none");
  if (errors.length) failed = true;
} catch (e) { console.log("DRIVER ERROR", e.message); failed = true; }
finally {
  try { ws && ws.close(); } catch { /* closing */ }
  try { process.kill(-ch.pid, "SIGKILL"); } catch { /* already gone */ }
  await sleep(300);
  fs.rmSync(prof, { recursive: true, force: true });
  console.log(failed ? "RESULT: FAIL" : "RESULT: PASS");
  process.exit(failed ? 1 : 0);
}
