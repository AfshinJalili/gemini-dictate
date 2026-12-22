#!/usr/bin/env bash
# Installs gemini-dictate for the current user:
#   - links bin/gemini-dictate into ~/.local/bin
#   - creates ~/.config/gemini-dictate and (optionally) stores your Gemini API key there
#   - on Omarchy, offers to add the microphone button to the bar
# It does not touch your compositor config; see README.md for the key binding.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bin_dir="${HOME}/.local/bin"
conf_dir="${XDG_CONFIG_HOME:-$HOME/.config}/gemini-dictate"

missing=()
for cmd in node arecord wl-copy wl-paste wtype notify-send; do
  command -v "$cmd" >/dev/null 2>&1 || missing+=("$cmd")
done
if ((${#missing[@]})); then
  echo "Missing commands: ${missing[*]}"
  echo "On Arch:          sudo pacman -S --needed nodejs alsa-utils wl-clipboard wtype libnotify"
  echo "On Debian/Ubuntu: sudo apt install nodejs alsa-utils wl-clipboard wtype libnotify-bin"
  exit 1
fi

if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 7) ? 0 : 1)'; then
  echo "Node.js 22.7 or newer is required (found $(node --version))."
  exit 1
fi

mkdir -p "$bin_dir" "$conf_dir"
chmod +x "$repo/bin/gemini-dictate"
ln -sfn "$repo/bin/gemini-dictate" "$bin_dir/gemini-dictate"
echo "Linked $bin_dir/gemini-dictate -> $repo/bin/gemini-dictate"

if [[ ! -s "$conf_dir/key" && -z "${GEMINI_API_KEY:-}" ]]; then
  read -rsp "Gemini API key (from https://aistudio.google.com/apikey, Enter to skip): " key
  echo
  if [[ -n "$key" ]]; then
    (umask 077 && printf '%s\n' "$key" >"$conf_dir/key")
    echo "Saved key to $conf_dir/key (readable only by you)"
  else
    echo "Skipped. Put your key in $conf_dir/key later, or set GEMINI_API_KEY."
  fi
fi

case ":$PATH:" in
*":$bin_dir:"*) ;;
*) echo "Note: $bin_dir is not on your PATH; add it so your key binding can find gemini-dictate." ;;
esac

if ! command -v qs >/dev/null 2>&1; then
  echo "Note: without Quickshell (qs) there is no overlay and no panel. Dictation itself works."
elif command -v omarchy >/dev/null 2>&1 && [[ -t 0 ]]; then
  read -rp "Add the microphone button to the Omarchy bar? [Y/n] " answer
  if [[ ! "$answer" =~ ^[Nn] ]]; then
    plugin="$HOME/.config/omarchy/plugins/afshinjalili.gemini-dictate"
    mkdir -p "$plugin"
    cp -r "$repo/omarchy/." "$plugin/"
    # The shell only knows a new plugin after a rescan, which takes a moment.
    omarchy-shell shell rescanPlugins >/dev/null || true
    for _ in {1..40}; do
      omarchy plugin list --json 2>/dev/null | grep -q '"afshinjalili.gemini-dictate"' && break
      sleep 0.05
    done
    omarchy bar put afshinjalili.gemini-dictate --section right ||
      echo "Couldn't add it to the bar. Try: omarchy bar put afshinjalili.gemini-dictate --section right"
  fi
fi

echo
echo "Done. Next: bind a key to 'gemini-dictate start' (press) and 'gemini-dictate stop' (release)."
echo "Examples are in $repo/examples/. Then check everything with: gemini-dictate doctor"
