#!/usr/bin/env node
// 即時觀看最新一次 Codex 交派在做什麼（macOS／Linux／Windows 皆可，只需 Node）。
// 用法：node watch-codex.mjs [專案名]
//   不給專案名：在所有專案中挑最近一次交派；給專案名：只看該專案。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function findLatest(logRoot, project) {
  const dir = project ? path.join(logRoot, project) : logRoot;
  let best = null;
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith(".events.jsonl")) {
        const m = fs.statSync(p).mtimeMs;
        if (!best || m > best.m) best = { p, m };
      }
    }
  };
  walk(dir);
  return best ? best.p : null;
}

const pad = (n) => String(n).padStart(2, "0");
const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

export function formatEvent(e, now = new Date()) {
  const i = e.item;
  if (!i || e.type !== "item.completed") return null;
  const t = clock(now);
  switch (i.type) {
    case "command_execution": {
      const cmd = String(i.command ?? "")
        .replace(/^\S*(?:zsh|bash|sh) -l?c\s+'(.*)'$/s, "$1")
        .replace(/^.*?-Command\s+/, "");
      return `${t}  ▶ 執行  ${cmd.slice(0, 110)}`;
    }
    case "agent_message":
      return `${t}  💬 Codex：${i.text}`;
    case "reasoning":
      return `${t}  💭 思考：${String(i.text ?? "").replace(/\s+/g, " ").slice(0, 110)}`;
    case "file_change":
      return `${t}  ✏️ 改檔：${(i.changes ?? []).map((c) => c.path).join(", ")}`;
    default:
      return `${t}  · ${i.type}`;
  }
}

function follow(file, onLine) {
  let pos = 0;
  let rest = "";
  const tick = () => {
    const size = fs.statSync(file).size;
    if (size < pos) pos = 0; // 檔案被截斷就從頭讀
    if (size > pos) {
      const fd = fs.openSync(file, "r");
      const buf = Buffer.alloc(size - pos);
      fs.readSync(fd, buf, 0, buf.length, pos);
      fs.closeSync(fd);
      pos = size;
      const lines = (rest + buf.toString("utf8")).split("\n");
      rest = lines.pop();
      for (const l of lines) onLine(l);
    }
  };
  tick();
  setInterval(tick, 500);
}

function main() {
  const project = process.argv[2];
  const logRoot = path.join(os.homedir(), ".claude", "semi-auto-logs");
  const file = findLatest(logRoot, project);
  if (!file) {
    console.log(`找不到交派紀錄：${project ? path.join(logRoot, project) : logRoot}（先執行一次交派，或確認專案名）`);
    process.exit(1);
  }
  console.log(`觀看：${path.basename(path.dirname(file))} / ${path.basename(file)}（Ctrl+C 結束）\n`);
  follow(file, (l) => {
    let e;
    try { e = JSON.parse(l); } catch { return; }
    const line = formatEvent(e);
    if (line) console.log(line);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) main();
