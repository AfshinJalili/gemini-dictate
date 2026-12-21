# gemini-dictate

Push-to-talk voice dictation for Linux (Wayland) that uses Google Gemini's live transcription.
Hold a key, talk, release, and the text lands in whatever box you're typing in. It handles
Persian, English, and mixed speech well. Most local speech models do badly with Persian.

<p align="center">
  <a href="https://github.com/AfshinJalili/gemini-dictate/blob/media/promo.mp4">
    <img src="https://github.com/AfshinJalili/gemini-dictate/raw/media/preview.gif" width="720" alt="gemini-dictate promo video">
  </a>
</p>
<p align="center">
  <a href="https://github.com/AfshinJalili/gemini-dictate/blob/media/promo.mp4">Watch with sound</a> · <a href="https://github.com/AfshinJalili/gemini-dictate/blob/media/promo-vertical.mp4">Vertical version</a><br>
  <sub>The typing demo is an animation.</sub>
</p>

[فارسی ↓](#فارسی)

## Features

- **Live transcription** with `gemini-3.5-transcribe-live`. Audio streams to Gemini while you talk,
  so the text is ready about a second after you release the key.
- **Streaming** (Hyprland): the text shows up in the focused box as you speak. When you release the
  key, the cleaned final text replaces it.
- **Post-processing**: an LLM pass (`gemini-3.5-flash-lite`) fixes punctuation, Persian half-spaces
  (نیم‌فاصله) and obvious misrecognitions. It removes filler words (um, اِ), applies spoken
  corrections ("port 8000, sorry, 3000" → "port 3000"), formats dictated lists, and writes technical
  terms in Latin script ("ریکت کامپوننت" → "React component"). It keeps your register:
  colloquial Persian stays colloquial. It never translates, summarizes or follows instructions in
  what you said.
- **Pasting, not typing.** Text is inserted through the clipboard, because simulated typing drops
  Persian letters in Electron apps. Your previous clipboard text is restored afterwards. Streaming
  updates are marked sensitive, so clipboard managers don't save them.
- **Safe by default.** If post-processing fails or hits a quota, the raw transcript is used instead.
  If you switch windows while streaming, nothing more is typed or deleted, and the text is copied
  to your clipboard instead.

## Requirements

- Linux with Wayland. Streaming and terminal detection need **Hyprland** (`hyprctl`); on other
  compositors the final text is pasted once.
- Node.js **22+**, `arecord` (alsa-utils), `wl-clipboard`, `wtype`, `notify-send` (libnotify).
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
| `gemini-dictate cancel` | Stop and discard |
| `gemini-dictate stream on\|off` | Live text while you talk (default on, Hyprland only) |
| `gemini-dictate postprocess on\|off` | LLM cleanup (default on) |
| `gemini-dictate file clip.wav [--realtime] [--pp]` | Transcribe a 16 kHz mono WAV, for testing |

## Configuration

Files in `~/.config/gemini-dictate/`:

| File | Purpose |
| --- | --- |
| `key` | Your Gemini API key (first line) |
| `words.txt` | Names and jargon to spell exactly, one per line |
| `prompt.txt` | Replaces the built-in post-processing instructions |
| `mic-boost` | Caps ALSA "Internal Mic Boost" at this step, e.g. `1` (+10 dB). Some laptop mics hum loudly at higher boost, and the hum drowns out speech. |
| `stream`, `postprocess` | `on` / `off`, written by the commands above |

Environment variables: `GEMINI_API_KEY`, `GEMINI_DICTATE_MODEL` (transcription model),
`GEMINI_DICTATE_PP_MODELS` (comma-separated fallback list), `GEMINI_DICTATE_LANGS` (language hints,
default `fa-IR,en-US`), `GEMINI_DICTATE_OUTPUT` (`paste` | `type` | `clipboard`),
`GEMINI_DICTATE_STREAM`, `GEMINI_DICTATE_POSTPROCESS`, `GEMINI_DICTATE_MIC_BOOST`,
`GEMINI_DICTATE_CARD`.

## Troubleshooting

- **Log:** `$XDG_RUNTIME_DIR/gemini-dictate.log`. It records timings, audio length and peak level;
  never your text.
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
3. `stop` ends the audio stream and waits until no segment is half-finished. It then runs
   post-processing and pastes the result into the window that was focused when you started, or
   replaces the live preview there.

## License

MIT

---

## فارسی

دیکته‌ی صوتی «نگه دار، حرف بزن، ول کن» برای لینوکس (Wayland) با تبدیل گفتار به متنِ زنده‌ی
Gemini. فارسی، انگلیسی و ترکیبشون رو خوب تشخیص می‌ده. بیشتر مدل‌های آفلاین توی فارسی ضعیفن.

**امکانات:**
- **تشخیص زنده:** صدا همزمان با حرف زدن فرستاده می‌شه و متن حدود یک ثانیه بعد از ول کردن دکمه آماده‌ست.
- **استریمینگ (روی Hyprland):** متن همزمان با حرف زدن توی کادر نوشته می‌شه و بعد از ول کردن، نسخه‌ی تمیزشده جاش می‌شینه.
- **پاک‌سازی (post-processing):**
  - علامت‌گذاری، نیم‌فاصله، و حذف «اِ» و «اوم»
  - اعمال اصلاح شفاهی («هشت هزار، ببخشید، سه هزار» ← «۳۰۰۰»)
  - لیست کردن وقتی موارد رو می‌شمری
  - نوشتن اصطلاح‌های فنی با خط لاتین
  - حفظ لحن: محاوره محاوره می‌مونه
  - هیچ‌وقت ترجمه یا خلاصه نمی‌کنه و دستوری که توی حرفت هست رو اجرا نمی‌کنه.
- **چسبوندن به‌جای تایپ:** چون تایپ شبیه‌سازی‌شده توی برنامه‌های Electron حروف فارسی رو جا می‌اندازه. کلیپ‌بورد قبلی‌ات هم برمی‌گرده.
- **امن:** اگه پاک‌سازی خطا بده متن خام استفاده می‌شه. اگه وسط کار پنجره رو عوض کنی، دیگه چیزی تایپ یا پاک نمی‌شه و متن فقط کپی می‌شه.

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
- `words.txt`: اسم‌ها و اصطلاح‌ها، هر خط یکی
- `prompt.txt`: دستورالعمل پاک‌سازی
- `mic-boost`: اگه میکروفون لپ‌تاپ نویز و وزوز داره، مقدار `1` رو امتحان کن

**اگه درست کار نکرد:** لاگ توی `$XDG_RUNTIME_DIR/gemini-dictate.log` و آخرین ضبط توی
`$XDG_RUNTIME_DIR/gemini-dictate-last.wav` هست. با دستور `gemini-dictate file` می‌تونی ضبط رو دوباره امتحان کنی.
