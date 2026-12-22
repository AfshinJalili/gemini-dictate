// `gemini-dictate doctor`: check the setup and say how to fix what's wrong.
import { spawn } from "node:child_process";
import { audioMeter } from "./audio.mjs";
import { MODEL, apiKey, langs, setting } from "./config.mjs";
import { openSession } from "./gemini.mjs";
import { sleep, which } from "./system.mjs";

export async function doctor() {
  let good = true;
  const ok = (msg) => console.log("  ✓ " + msg);
  const warn = (msg) => console.log("  ! " + msg);
  const bad = (msg) => { good = false; console.log("  ✗ " + msg); };

  console.log("Programs");
  for (const [cmd, pkg] of [["arecord", "alsa-utils"], ["wl-copy", "wl-clipboard"], ["wl-paste", "wl-clipboard"], ["wtype", "wtype"]])
    which(cmd) ? ok(cmd) : bad(`${cmd} is missing: install ${pkg}`);
  which("qs") ? ok("qs (overlay and panel)") : warn("qs is missing: no overlay or panel without Quickshell");

  console.log("Desktop");
  if (!process.env.WAYLAND_DISPLAY) bad("not a Wayland session");
  else if (process.env.HYPRLAND_INSTANCE_SIGNATURE) ok("Hyprland");
  else if (process.env.SWAYSOCK) ok("Sway");
  else warn("not Hyprland or Sway: the focused window is unknown, so terminals get Ctrl+V. GNOME and KDE don't support wtype; there the text stays on the clipboard");

  console.log("Microphone (listening for a second)");
  if (which("arecord")) {
    const rec = spawn("arecord", ["-q", "-t", "raw", "-f", "S16_LE", "-r", "16000", "-c", "1", "-"], { stdio: ["ignore", "pipe", "ignore"] });
    const meter = audioMeter(); let bytes = 0;
    rec.on("error", () => {}); rec.stdout.on("data", (d) => { bytes += d.length; meter.feed(d); });
    await sleep(1200); rec.kill("SIGTERM");
    if (!bytes) bad("no audio: check the default input device");
    else if (!meter.peak) bad("only silence: the microphone may be muted");
    else ok(`peak level ${meter.peak} of 32767 (talk while this runs to see it rise)`);
  }

  console.log("Gemini");
  const key = apiKey();
  if (!key) bad("no API key: get one at https://aistudio.google.com/apikey and put it in ~/.config/gemini-dictate/key");
  else {
    const s = openSession(key); s.sendPcm(Buffer.alloc(16000));
    // Half a second of silence: "no speech detected" means the whole round trip works.
    const err = await s.end().then(() => null, (e) => e.message); s.close();
    !err || err === "no speech detected" ? ok(`${MODEL} answers; languages: ${langs().join(", ")}`) : bad(`${MODEL}: ${err}`);
  }

  if (!setting("enabled")) { console.log("Settings"); bad("dictation is switched off: gemini-dictate enabled on"); }
  console.log(good ? "\nAll good. Bind a key to `gemini-dictate start` (press) and `gemini-dictate stop` (release)." : "\nFix the ✗ lines above and run this again.");
  return good;
}
