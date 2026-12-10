-- Omarchy (Lua Hyprland config), in ~/.config/hypr/bindings.lua:
-- push-to-talk on Right Ctrl. Hold Right Ctrl alone, speak, release.
-- long_press + non_consuming keep normal Ctrl shortcuts (Ctrl+C, ...) working:
-- recording starts only after the key is held alone past the repeat delay,
-- and pressing any other key cancels it.
o.bind_hold(
  "CTRL + Control_R",
  "Start dictation (Gemini)", "gemini-dictate start",
  "Stop dictation (Gemini)", "gemini-dictate stop",
  { ignore_mods = true, long_press = true, non_consuming = true }
)
