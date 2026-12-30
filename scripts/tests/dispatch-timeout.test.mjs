import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dispatch = fileURLToPath(new URL("../dispatch.mjs", import.meta.url));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("逾時時連 codex 啟動檔再開的子程式一起停掉，不留孤兒程序", { skip: process.platform === "win32" }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dispatch-"));
  const pidFile = path.join(tmp, "grandchild.pid");
  // 模擬 codex.js：再開一支子程式（像原生 codex），自己也一直等。
  const fake = path.join(tmp, "fake-codex.mjs");
  fs.writeFileSync(fake, `
    import { spawn } from "node:child_process"; import fs from "node:fs";
    const c = spawn("sleep", ["60"], { stdio: "ignore" });
    fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
    setInterval(() => {}, 1000);`);
  const prompt = path.join(tmp, "prompt.txt");
  fs.writeFileSync(prompt, "hi");
  const proj = path.join(tmp, "proj"); fs.mkdirSync(proj);
  const r = spawnSync(process.execPath, [dispatch, "--mode", "build", "--dir", proj, "--task", "1", "--prompt-file", prompt, "--timeout-min", "0.03"],
    { env: { ...process.env, HOME: tmp, SEMI_AUTO_CODEX_JS: fake }, encoding: "utf8", timeout: 20000 });
  const summary = JSON.parse(r.stdout.trim().split("\n").pop());
  assert.equal(summary.timedOut, true);
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  const survived = alive(pid);
  if (survived) process.kill(pid, "SIGKILL");
  fs.rmSync(tmp, { recursive: true });
  assert.equal(survived, false, "孫程序在逾時後仍在執行");
});

import { spawn } from "node:child_process";
test("dispatch 本身被停止（SIGTERM／Ctrl+C）時，codex 整組一起停", { skip: process.platform === "win32" }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dispatch-"));
  const pidFile = path.join(tmp, "grandchild.pid");
  const fake = path.join(tmp, "fake-codex.mjs");
  fs.writeFileSync(fake, `
    import { spawn } from "node:child_process"; import fs from "node:fs";
    const c = spawn("sleep", ["60"], { stdio: "ignore" });
    fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
    setInterval(() => {}, 1000);`);
  const prompt = path.join(tmp, "prompt.txt"); fs.writeFileSync(prompt, "hi");
  const proj = path.join(tmp, "proj"); fs.mkdirSync(proj);
  const d = spawn(process.execPath, [dispatch, "--mode", "build", "--dir", proj, "--task", "1", "--prompt-file", prompt],
    { env: { ...process.env, HOME: tmp, SEMI_AUTO_CODEX_JS: fake }, stdio: "ignore" });
  for (let i = 0; i < 50 && !fs.existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 100));
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  d.kill("SIGTERM");
  await new Promise((r) => d.on("exit", r));
  await new Promise((r) => setTimeout(r, 300));
  const survived = alive(pid);
  if (survived) process.kill(pid, "SIGKILL");
  fs.rmSync(tmp, { recursive: true });
  assert.equal(survived, false, "dispatch 被停止後孫程序仍在執行");
});

test("正常結束：讀到 prompt、統計 token、寫事件檔與 usage.jsonl", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dispatch-"));
  const fake = path.join(tmp, "fake-codex.mjs");
  fs.writeFileSync(fake, `
    let s = ""; process.stdin.on("data", (c) => s += c).on("end", () => {
      console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: s } }));
      console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 3, reasoning_output_tokens: 1 } }));
    });`);
  const prompt = path.join(tmp, "prompt.txt"); fs.writeFileSync(prompt, "做 Task 1");
  const proj = path.join(tmp, "proj"); fs.mkdirSync(proj);
  const r = spawnSync(process.execPath, [dispatch, "--mode", "build", "--dir", proj, "--task", "1", "--prompt-file", prompt],
    { env: { ...process.env, HOME: tmp, SEMI_AUTO_CODEX_JS: fake }, encoding: "utf8", timeout: 20000 });
  const sum = JSON.parse(r.stdout.trim().split("\n").pop());
  assert.equal(sum.exitCode, 0);
  assert.equal(sum.timedOut, false);
  assert.deepEqual(sum.tokens, { input: 10, cached: 4, output: 3, reasoning: 1 });
  assert.match(fs.readFileSync(sum.eventsFile, "utf8"), /做 Task 1/);
  assert.ok(fs.existsSync(path.join(tmp, ".claude", "semi-auto-logs", "proj", "usage.jsonl")));
  fs.rmSync(tmp, { recursive: true });
});
