# gemini-dictate

Push-to-talk voice dictation for Linux (Wayland) that uses Google Gemini's live transcription.
Hold a key, talk, release, and the text lands in whatever box you're typing in. It handles
Persian, English, and mixed speech well. Most local speech models do badly with Persian.

[فارسی ↓](#فارسی)

## Features

- **Live transcription** with `gemini-3.5-transcribe-live`. Audio streams to Gemini while you talk,
  so the transcript is ready well under a second after you release the key.
- **Overlay** (needs [Quickshell](https://quickshell.org), which Omarchy ships): a small pill at the
  bottom of the screen with a live level meter and the words as they are recognized, then
  "Transcribing…", "Cleaning up…" and "Pasted" (or what went wrong). Short sounds mark start, stop
  and errors. Without Quickshell, a single notification that updates in place is used instead.
- **Developer-friendly cleanup** for mixed Persian/English: file names and paths ("کدز اسلش مین دات
  پای" → `codes/main.py`), shell commands ("گیت استتوس" → `git status`), flags, code identifiers
  and AI model names ("کلود اوپوس" → Claude Opus) come out in Latin script. The focused window's
  title is passed along as a hint, so names visible there get spelled right.
- **Post-processing**: an LLM pass (`gemini-3.5-flash-lite`) fixes punctuation, Persian half-spaces
  (نیم‌فاصله) and obvious misrecognitions. It removes filler words (um, اِ), applies spoken
  corrections ("port 8000, sorry, 3000" → "port 3000"), formats dictated lists, and writes technical
  terms in Latin script ("ریکت کامپوننت" → "React component"). It keeps your register:
  colloquial Persian stays colloquial. It never translates, summarizes or follows instructions in
  what you said.
- **Pasting, not typing.** Text is inserted through the clipboard, because simulated typing drops
  Persian letters in Electron apps. Your previous clipboard text is restored afterwards. Streaming
  updates are marked sensitive, so clipboard managers don't save them.
- **Doesn't lose your words.** The cleanup model sometimes stalls for 5 to 15 seconds, so a second
  request is started if the first hasn't answered in 1.5 s, and the raw transcript is used after
  5.5 s. If the live session fails or returns nothing although the mic picked up sound, the
  recording is transcribed with a regular request instead. You can start a new dictation while the
  last one is still finishing; they are pasted in order. If pasting fails, the text stays on the
  clipboard, and `gemini-dictate paste-last` pastes the last dictation again.
- **Streaming into the text box** (optional, Hyprland): `gemini-dictate stream on` types the live
  text into the focused box and replaces it with the cleaned text on release. It's off by default,
  because the overlay shows the live text without touching the box.

## Requirements

- Linux with Wayland. Streaming and terminal detection need **Hyprland** (`hyprctl`); on other
  compositors the final text is pasted once.
- Node.js **22+**, `arecord` (alsa-utils), `wl-clipboard`, `wtype`, `notify-send` (libnotify).
- Optional: Quickshell (`qs`) for the overlay, and `pw-play` or `paplay` for the sounds.
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). The free tier works.
  Live transcription has generous limits. Post-processing uses Flash-Lite, which has a daily request
  quota; when it runs out, a second model is tried and then the raw text is used. Check your own
  limits on AI Studio's rate-limit page.

## Install

```sh
git clone https://github.com/AfshinJalili/gemini-dictate.git
cd gemini-dictate
./install.sh
```

`install.sh` checks dependencies, links `bin/gemini-dictate` into `~/.local/bin` and asks for your
API key. The key is stored in `~/.config/gemini-dictate/key`, readable only by you. You can also set
`GEMINI_API_KEY` instead.

Then bind a key so that pressing it runs `gemini-dictate start` and releasing it runs
`gemini-dictate stop`:

- Plain Hyprland: [`examples/hyprland.conf`](examples/hyprland.conf) (F9 push-to-talk)
- Omarchy (Lua config): [`examples/omarchy-bindings.lua`](examples/omarchy-bindings.lua) (hold
  Right Ctrl; normal Ctrl shortcuts keep working)

## Usage

| Command | What it does |
| --- | --- |
| `gemini-dictate start` / `stop` | Begin / finish a dictation (bind to key press / release) |
| `gemini-dictate toggle` | Start or finish |
| `gemini-dictate cancel` | Stop and discard; also aborts a dictation that is still cleaning up |
| `gemini-dictate paste-last` | Paste the last dictation again |
| `gemini-dictate status` | Show the settings |
| `gemini-dictate postprocess on\|off` | LLM cleanup (default on) |
| `gemini-dictate overlay on\|off` | On-screen pill (default on; falls back to a notification) |
| `gemini-dictate sounds on\|off` | Start / stop / error sounds (default on) |
| `gemini-dictate context on\|off` | Send the focused window's class and title to the cleanup model (default on) |
| `gemini-dictate stream on\|off` | Type live text into the focused box (default off, Hyprland only) |
| `gemini-dictate clean "text"` | Run the cleanup on typed text, to test `prompt.txt` / `words.txt` |
| `gemini-dictate file clip.wav [--realtime] [--pp]` | Transcribe a 16 kHz mono WAV, for testing |

## Configuration

Files in `~/.config/gemini-dictate/`:

| File | Purpose |
| --- | --- |
| `key` | Your Gemini API key (first line) |
| `words.txt` | Names and jargon to spell exactly, one per line (`#` starts a comment). Put your project, tool and people names here. |
| `prompt.txt` | Replaces the built-in post-processing instructions |
| `mic-boost` | Caps ALSA "Internal Mic Boost" at this step, e.g. `1` (+10 dB). Some laptop mics hum loudly at higher boost, and the hum drowns out speech. |
| `postprocess`, `overlay`, `sounds`, `context`, `stream` | `on` / `off`, written by the commands above |

Environment variables: `GEMINI_API_KEY`, `GEMINI_DICTATE_MODEL` (transcription model),
`GEMINI_DICTATE_PP_MODELS` (comma-separated fallback list), `GEMINI_DICTATE_LANGS` (language hints,
default `fa-IR,en-US`), `GEMINI_DICTATE_OUTPUT` (`paste` | `type` | `clipboard`),
`GEMINI_DICTATE_STREAM`, `GEMINI_DICTATE_POSTPROCESS`, `GEMINI_DICTATE_OVERLAY`,
`GEMINI_DICTATE_SOUNDS`, `GEMINI_DICTATE_CONTEXT`, `GEMINI_DICTATE_MIC_BOOST`,
`GEMINI_DICTATE_CARD`.

## Troubleshooting

- **Log:** `$XDG_RUNTIME_DIR/gemini-dictate.log`. It records timings (connect, transcript, cleanup,
  total), audio length and peak level; never your text. The last dictation's text is kept in
  `$XDG_RUNTIME_DIR/gemini-dictate-last.txt` (readable only by you) for `paste-last`.
- **Last recording:** `$XDG_RUNTIME_DIR/gemini-dictate-last.wav`. Replay it with
  `gemini-dictate file "$XDG_RUNTIME_DIR/gemini-dictate-last.wav" --pp` to tell an audio problem
  from a transcription problem.
- **Wrong language or gibberish:** look at the `peak` value in the log. If it stays high even when
  you're silent, your mic is too noisy; try `mic-boost`.
- **Ctrl+V doesn't paste in a terminal:** add the terminal's window class to the `TERMINALS` list
  in the script, so it uses Ctrl+Shift+V.

## Extra: live voice chat page

[`live-chat/index.html`](live-chat/index.html) is a single-page app for talking to Gemini Live
models in the browser. It has a system prompt, voice choice, and tools for time, weather
(Open-Meteo) and keyless web search. Open the file in a browser and paste your API key; the key
stays in that browser's local storage.

## How it works

1. `start` launches a background recorder: `arecord` (16 kHz mono) → a 90 Hz high-pass filter → a
   WebSocket session with the Gemini Live API (`inputAudioTranscription`).
2. Gemini splits speech at pauses. Each segment streams interim text, then a final version. The
   recorder keeps all finalized segments, so a pause in the middle never loses the rest.
3. `stop` ends the audio stream. As soon as the server closes the open segment (or, if you had
   already stopped talking, after a short silence) the transcript is done. Post-processing runs
   over a connection opened while you were talking, and the result is pasted into the focused
   window. A stop is also written to a file, so it isn't lost if the key is released before the
   recorder has started.
4. The overlay is a separate Quickshell process (`ui/overlay.qml`) that the recorder starts on first
   use and talks to over a Unix socket. It quits after 15 idle minutes.

## License

MIT

---

## فارسی

دیکته‌ی صوتی «نگه دار، حرف بزن، ول کن» برای لینوکس (Wayland) با تبدیل گفتار به متنِ زنده‌ی
Gemini. فارسی، انگلیسی و ترکیبشون رو خوب تشخیص می‌ده. بیشتر مدل‌های آفلاین توی فارسی ضعیفن.

**امکانات:**
- **تشخیص زنده:** صدا همزمان با حرف زدن فرستاده می‌شه و متن کمتر از یک ثانیه بعد از ول کردن دکمه آماده‌ست.
- **نمایشگر روی صفحه:** یه کادر کوچیک پایین صفحه که موقع حرف زدن سطح صدا و کلمه‌های تشخیص‌داده‌شده رو نشون می‌ده، بعد «Transcribing…»، «Cleaning up…» و «Pasted». شروع و پایان ضبط هم صدای کوتاه داره.
- **مناسب برنامه‌نویس‌ها:** اسم فایل و مسیر («کدز اسلش مین دات پای» ← `codes/main.py`)، دستورهای ترمینال، اسم توابع و اسم مدل‌های هوش مصنوعی با خط لاتین و املای درست نوشته می‌شن. عنوان پنجره‌ی فعال هم به‌عنوان راهنما فرستاده می‌شه.
- **پاک‌سازی (post-processing):**
  - علامت‌گذاری، نیم‌فاصله، و حذف «اِ» و «اوم»
  - اعمال اصلاح شفاهی («هشت هزار، ببخشید، سه هزار» ← «۳۰۰۰»)
  - لیست کردن وقتی موارد رو می‌شمری
  - نوشتن اصطلاح‌های فنی با خط لاتین
  - حفظ لحن: محاوره محاوره می‌مونه
  - هیچ‌وقت ترجمه یا خلاصه نمی‌کنه و دستوری که توی حرفت هست رو اجرا نمی‌کنه.
- **چسبوندن به‌جای تایپ:** چون تایپ شبیه‌سازی‌شده توی برنامه‌های Electron حروف فارسی رو جا می‌اندازه. کلیپ‌بورد قبلی‌ات هم برمی‌گرده.
- **حرفت گم نمی‌شه:** اگه مدل پاک‌سازی کند باشه، یه درخواست دوم هم فرستاده می‌شه و بعد از ۵.۵ ثانیه متن خام استفاده می‌شه. اگه چسبوندن انجام نشه متن توی کلیپ‌بورد می‌مونه و `gemini-dictate paste-last` دوباره می‌چسبونتش. وسط پاک‌سازی دیکته‌ی قبلی هم می‌تونی دیکته‌ی جدید شروع کنی.

**نصب:**

```sh
git clone https://github.com/AfshinJalili/gemini-dictate.git
cd gemini-dictate
./install.sh
```

بعد یه کلید میانبر تعریف کن که با فشار دادنش `gemini-dictate start` و با ول کردنش
`gemini-dictate stop` اجرا بشه. نمونه‌ها توی پوشه‌ی [`examples`](examples) هستن. نمونه‌ی Omarchy
روی Right Ctrl تنظیم شده و میانبرهای معمولی Ctrl هم کار می‌کنن.

**تنظیمات** توی `~/.config/gemini-dictate/` هست:
- `key`: کلید API
- `words.txt`: اسم‌ها و اصطلاح‌ها (اسم پروژه‌ها، ابزارها، آدم‌ها)، هر خط یکی
- `prompt.txt`: دستورالعمل پاک‌سازی
- `mic-boost`: اگه میکروفون لپ‌تاپ نویز و وزوز داره، مقدار `1` رو امتحان کن

**اگه درست کار نکرد:** لاگ توی `$XDG_RUNTIME_DIR/gemini-dictate.log` و آخرین ضبط توی
`$XDG_RUNTIME_DIR/gemini-dictate-last.wav` هست. با دستور `gemini-dictate file` می‌تونی ضبط رو دوباره امتحان کنی.
