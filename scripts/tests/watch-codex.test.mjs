import { test } from "node:test";
import assert from "node:assert/strict";
import { formatEvent } from "../watch-codex.mjs";

const at = new Date(2026, 11, 24, 9, 5, 7);

test("執行指令事件顯示時間、▶ 與指令（截到 110 字）", () => {
  const cmd = "/bin/zsh -lc " + "x".repeat(200);
  const line = formatEvent({ type: "item.completed", item: { type: "command_execution", command: cmd } }, at);
  assert.equal(line, "09:05:07  ▶ 執行  " + cmd.slice(0, 110));
});

test("去掉 Mac 的 zsh -lc 外殼與引號，只顯示真正的指令", () => {
  const line = formatEvent({ type: "item.completed", item: { type: "command_execution", command: "/bin/zsh -lc 'npm test'" } }, at);
  assert.equal(line, "09:05:07  ▶ 執行  npm test");
});

test("Codex 回覆、思考（壓空白並截斷）、改檔、其他類型各有對應圖示", () => {
  const f = (item) => formatEvent({ type: "item.completed", item }, at);
  assert.equal(f({ type: "agent_message", text: "完成了" }), "09:05:07  💬 Codex：完成了");
  assert.equal(f({ type: "reasoning", text: "先看\n\n  測試" }), "09:05:07  💭 思考：先看 測試");
  assert.equal(f({ type: "file_change", changes: [{ path: "a.js" }, { path: "b.js" }] }), "09:05:07  ✏️ 改檔：a.js, b.js");
  assert.equal(f({ type: "web_search" }), "09:05:07  · web_search");
});

test("不是 item.completed 或沒有 item 的事件不顯示（回傳 null）", () => {
  assert.equal(formatEvent({ type: "item.started", item: { type: "agent_message", text: "x" } }, at), null);
  assert.equal(formatEvent({ type: "turn.completed" }, at), null);
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findLatest } from "../watch-codex.mjs";

test("findLatest 在所有專案中挑最後修改的 .events.jsonl；給專案名只看該專案；找不到回傳 null", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "watch-"));
  const mk = (p, sec) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, ""); fs.utimesSync(p, sec, sec); };
  mk(path.join(root, "projA", "1-task1-build.events.jsonl"), 1000);
  mk(path.join(root, "projB", "2-task2-fix.events.jsonl"), 3000);
  mk(path.join(root, "projA", "3-task3-build.events.jsonl"), 2000);
  mk(path.join(root, "projB", "usage.jsonl"), 9000);
  assert.equal(findLatest(root), path.join(root, "projB", "2-task2-fix.events.jsonl"));
  assert.equal(findLatest(root, "projA"), path.join(root, "projA", "3-task3-build.events.jsonl"));
  assert.equal(findLatest(root, "nope"), null);
  fs.rmSync(root, { recursive: true });
});

import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const script = fileURLToPath(new URL("../watch-codex.mjs", import.meta.url));

test("實際執行：找不到紀錄時提示並以 1 結束", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "watch-home-"));
  const r = spawnSync(process.execPath, [script, "nope"], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /找不到交派紀錄/);
  fs.rmSync(home, { recursive: true });
});

test("實際執行：持續追蹤檔案，新寫入的事件會即時顯示", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "watch-home-"));
  const file = path.join(home, ".claude", "semi-auto-logs", "projX", "1-task1-build.events.jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "第一句" } }) + "\n");
  const child = spawn(process.execPath, [script, "projX"], { env: { ...process.env, HOME: home } });
  let out = "";
  child.stdout.on("data", (c) => { out += c; });
  const waitFor = async (re) => { for (let i = 0; i < 50 && !re.test(out); i++) await new Promise((r) => setTimeout(r, 100)); };
  await waitFor(/第一句/);
  fs.appendFileSync(file, "not json\n" + JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "第二句" } }) + "\n");
  await waitFor(/第二句/);
  child.kill();
  fs.rmSync(home, { recursive: true });
  assert.match(out, /觀看：projX \/ 1-task1-build\.events\.jsonl/);
  assert.match(out, /💬 Codex：第一句/);
  assert.match(out, /💬 Codex：第二句/);
});
