-- Omarchy (Lua Hyprland config), in ~/.config/hypr/bindings.lua:
-- push-to-talk on Right Ctrl. Hold Right Ctrl alone, speak, release.
-- long_press + non_consuming keep normal Ctrl shortcuts (Ctrl+C, ...) working:
-- a dictation starts only after the key is held alone past the repeat delay.
o.bind_hold(
  "CTRL + Control_R",
  "Start dictation (Gemini)", "gemini-dictate start",
  "Stop dictation (Gemini)", "gemini-dictate stop",
  { ignore_mods = true, long_press = true, non_consuming = true }
)
-- Open the microphone as soon as the key goes down, so your first words aren't lost while
-- Hyprland waits to see if it's a hold. If it isn't, that audio is deleted; it is never sent.
o.bind_hold(
  "CTRL + Control_R",
  nil, "gemini-dictate arm",
  nil, "gemini-dictate disarm",
  { ignore_mods = true, non_consuming = true }
)
