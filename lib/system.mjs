// Small process helpers and the focused window.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const which = (cmd) => (process.env.PATH || "").split(":").some((d) => { try { fs.accessSync(path.join(d, cmd), fs.constants.X_OK); return true; } catch { return false; } });
export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// Run a command without blocking the event loop. Resolves with { code, out }.
export function run(cmd, args, { input, timeout = 3000, capture = false } = {}) {
  return new Promise((resolve) => {
    let c;
    try { c = spawn(cmd, args, { stdio: [input === undefined ? "ignore" : "pipe", capture ? "pipe" : "ignore", "ignore"] }); }
    catch { return resolve({ code: -1, out: "" }); }
    let out = "";
    if (capture) { c.stdout.setEncoding("utf8"); c.stdout.on("data", (d) => { out += d; }); }
    const t = setTimeout(() => c.kill("SIGKILL"), timeout);
    // "close" waits for the end of the output, but a background child (wl-copy) can hold a pipe
    // open for ever, so only wait for it when the output is wanted.
    c.on(capture ? "close" : "exit", (code) => { clearTimeout(t); resolve({ code, out }); });
    c.on("error", () => { clearTimeout(t); resolve({ code: -1, out: "" }); });
    if (input !== undefined) { c.stdin.on("error", () => {}); c.stdin.end(input); }
  });
}

export function findFocused(node) { // in `swaymsg -t get_tree`
  if (node.focused) return node;
  for (const n of [...(node.nodes || []), ...(node.floating_nodes || [])]) { const f = findFocused(n); if (f) return f; }
  return null;
}

// The focused window as { known, address, class, title }. known: the compositor could be asked.
// known without an address means no window has the focus.
export async function activeWindow() {
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) {
    const r = await run("hyprctl", ["activewindow", "-j"], { capture: true, timeout: 1000 });
    try { const w = JSON.parse(r.out); return { known: r.code === 0, address: w.address || "", class: w.class || "", title: w.title || "" }; } catch {}
  } else if (process.env.SWAYSOCK) {
    const r = await run("swaymsg", ["-t", "get_tree", "-r"], { capture: true, timeout: 1000 });
    try {
      const n = findFocused(JSON.parse(r.out));
      const isWindow = n && n.pid; // a focused empty workspace has no pid
      return { known: r.code === 0, address: isWindow ? String(n.id) : "", class: (isWindow && (n.app_id || n.window_properties?.class)) || "", title: (isWindow && n.name) || "" };
    } catch {}
  }
  return { known: false, address: "", class: "", title: "" };
}

const TERMINALS = /alacritty|kitty|foot|ghostty|wezterm|konsole|gnome-terminal|xterm|tilix|terminator|ptyxis|rio|st-256color/i;
export const isTerminal = (cls) => TERMINALS.test(cls || "");
export const pasteKeys = (cls) => isTerminal(cls) ? ["-M", "ctrl", "-M", "shift", "v", "-m", "shift", "-m", "ctrl"] : ["-M", "ctrl", "v", "-m", "ctrl"];
