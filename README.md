# gemini-dictate

> **DEPRECATED / ARCHIVED**
>
> This project has been retired and superseded by **[Harf (حرف)](https://github.com/AfshinJalili/harf)** — a faster, offline-first + Gemini dictation suite for **Linux desktop** and **Android mobile** with full Persian/English support, accurate on-device models, custom word lists, and history.
>
> This repository is kept as a read-only archive for historical reference. No further updates or fixes will be made here. Please migrate to **[github.com/AfshinJalili/harf](https://github.com/AfshinJalili/harf)**.

---

Dictation for people who mix languages and technical terms in one sentence. Hold a key, talk,
release, and the text lands in whatever box you're typing in. It runs on Linux (Wayland) and uses
Google Gemini's live transcription. It's tuned for Persian mixed with English; other languages can be
set too.

<img src="docs/panel.png" width="400" alt="The panel: recent dictations in Persian and English, with search, and a failed one that can be retried">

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
  so the transcript is ready well under a second after you release the key.
- **Overlay** (needs [Quickshell](https://quickshell.org), which Omarchy ships): a small pill at the
  bottom of the screen with a live level meter and the words as they are recognized, then
  "Transcribing…", "Cleaning up…" and "Pasted" (or what went wrong). Short sounds mark start, stop
  and errors. Without Quickshell, a single notification that updates in place is used instead.
- **History:** the last 50 dictations are kept for 7 days, so text that was pasted into nothing isn't
  lost. Each one is saved before it is pasted. If transcription fails, the recording is kept and can be
  retried. See [Privacy](#privacy).
- **Panel** (`gemini-dictate panel`, needs Quickshell): search, copy and paste recent dictations,
  add custom words, and change the settings. On Omarchy there is a microphone button for the bar.
- **Custom words:** names and jargon to spell exactly. The recognizer and the cleanup both use them.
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
  last one is still finishing; they are pasted in order. If pasting fails or no window has the focus,
  the text stays on the clipboard. `gemini-dictate paste-last` pastes the last dictation again.
- **Streaming into the text box** (optional, Hyprland and Sway): `gemini-dictate stream on` types the live
  text into the focused box and replaces it with the cleaned text on release. It's off by default,
  because the overlay shows the live text without touching the box.

## Requirements

- Linux with Wayland. **Hyprland** and **Sway** are tested. GNOME and KDE don't let `wtype` press keys,
  so there the text is only copied to the clipboard, and GNOME can't show the overlay or the panel.
- Node.js **22.7+**, `arecord` (alsa-utils), `wl-clipboard`, `wtype`, `notify-send` (libnotify).
- Optional: Quickshell (`qs`) for the overlay and the panel, and `pw-play` or `paplay` for the sounds.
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
`GEMINI_API_KEY` instead. On Omarchy it offers to add the button to your bar. Afterwards,
`gemini-dictate doctor` checks the programs, the microphone and the key.

Then bind a key so that pressing it runs `gemini-dictate start` and releasing it runs
`gemini-dictate stop`:

- Plain Hyprland: [`examples/hyprland.conf`](examples/hyprland.conf) (F9 push-to-talk)
- Omarchy (Lua config): [`examples/omarchy-bindings.lua`](examples/omarchy-bindings.lua) (hold
  Right Ctrl; normal Ctrl shortcuts keep working)

If your binding waits to see whether the key is held (`long_press`), also run `gemini-dictate arm` on
press and `gemini-dictate disarm` on release, as the Omarchy example does. The microphone then opens
right away and your first words aren't lost. If no dictation starts, that audio is deleted.

## Usage

| Command | What it does |
| --- | --- |
| `gemini-dictate start` / `stop` | Begin / finish a dictation (bind to key press / release) |
| `gemini-dictate toggle` | Start or finish |
| `gemini-dictate arm` / `disarm` | Open the microphone before `start` / drop that audio if no dictation started |
| `gemini-dictate cancel` | Stop and discard; also aborts a dictation that is still cleaning up |
| `gemini-dictate paste-last` | Paste the last dictation again |
| `gemini-dictate panel` | Open or close the panel |
| `gemini-dictate history [search]` | List recent dictations with their ids |
| `gemini-dictate history copy\|paste\|show\|retry\|delete <id>` | Do something with one of them |
| `gemini-dictate history clear` | Delete all of them |
| `gemini-dictate history on\|off` | Save new dictations or not (default on) |
| `gemini-dictate words [add\|remove <word>]` | List or change the custom words |
| `gemini-dictate langs [fa-IR,en-US]` | Show or set the languages you speak |
| `gemini-dictate enabled on\|off\|toggle` | Main switch: when off, the dictation key does nothing |
| `gemini-dictate status` | Show the settings |
| `gemini-dictate doctor` | Check the setup |
| `gemini-dictate postprocess on\|off` | LLM cleanup (default on) |
| `gemini-dictate overlay on\|off` | On-screen pill (default on; falls back to a notification) |
| `gemini-dictate sounds on\|off` | Start / stop / error sounds (default on) |
| `gemini-dictate context on\|off` | Send the focused window's class and title to the cleanup model (default on) |
| `gemini-dictate stream on\|off` | Type live text into the focused box (default off, Hyprland and Sway) |
| `gemini-dictate clean "text"` | Run the cleanup on typed text, to test `prompt.txt` / `words.txt` |
| `gemini-dictate file clip.wav [--realtime] [--pp]` | Transcribe a 16 kHz mono WAV, for testing |

## Configuration

Files in `~/.config/gemini-dictate/`:

| File | Purpose |
| --- | --- |
| `key` | Your Gemini API key (first line) |
| `words.txt` | Names and jargon to spell exactly, one per line (`#` starts a comment). Put your project, tool and people names here. |
| `langs` | Languages you speak, like `fa-IR,en-US` (the default) |
| `history-days`, `history-max` | How long and how many dictations are kept (7 and 50) |
| `prompt.txt` | Replaces the built-in post-processing instructions |
| `mic-boost` | Caps ALSA "Internal Mic Boost" at this step, e.g. `1` (+10 dB). Some laptop mics hum loudly at higher boost, and the hum drowns out speech. |
| `enabled`, `postprocess`, `overlay`, `sounds`, `context`, `stream`, `history` | `on` / `off`, written by the commands above |

Environment variables: `GEMINI_API_KEY`, `GEMINI_DICTATE_MODEL` (transcription model),
`GEMINI_DICTATE_PP_MODELS` (comma-separated fallback list), `GEMINI_DICTATE_LANGS` (language hints,
default `fa-IR,en-US`), `GEMINI_DICTATE_OUTPUT` (`paste` | `type` | `clipboard`),
`GEMINI_DICTATE_ENABLED`, `GEMINI_DICTATE_STREAM`, `GEMINI_DICTATE_POSTPROCESS`,
`GEMINI_DICTATE_OVERLAY`, `GEMINI_DICTATE_SOUNDS`, `GEMINI_DICTATE_CONTEXT`, `GEMINI_DICTATE_HISTORY`,
`GEMINI_DICTATE_HISTORY_DAYS`, `GEMINI_DICTATE_HISTORY_MAX`, `GEMINI_DICTATE_MIC_BOOST`,
`GEMINI_DICTATE_CARD`, `GEMINI_DICTATE_API_BASE` (another server with the same API; it gets your key).

## Privacy

- Your speech, the transcript and your custom words are sent to Google's Gemini API. With `context` on,
  the focused window's app and title are sent too. On the free tier Google may use what you send to
  improve its products; see the [Gemini API terms](https://ai.google.dev/gemini-api/terms).
- The history is in `~/.local/state/gemini-dictate/history`, readable only by you and not encrypted.
  Entries hold the text and the app's name, not the window title. A recording is kept only while it has
  no transcript. Old entries are removed when you dictate again.
- With the Omarchy binding, pressing Right Ctrl opens the microphone at once. Unless you hold the key,
  that audio is deleted on release (after 3 seconds at most) and never sent.
- Cancelled dictations aren't saved in the history. `gemini-dictate history clear` deletes everything,
  and `gemini-dictate history off` stops saving.

## Troubleshooting

- **Start here:** `gemini-dictate doctor`.
- **Log:** `$XDG_RUNTIME_DIR/gemini-dictate.log`. It records timings (connect, transcript, cleanup,
  total), audio length and peak level; never your text. The last dictation's text is kept in
  `$XDG_RUNTIME_DIR/gemini-dictate-last.txt` (readable only by you) for `paste-last`.
- **Last recording:** `$XDG_RUNTIME_DIR/gemini-dictate-last.wav`. Replay it with
  `gemini-dictate file "$XDG_RUNTIME_DIR/gemini-dictate-last.wav" --pp` to tell an audio problem
  from a transcription problem.
- **Wrong language or gibberish:** look at the `peak` value in the log. If it stays high even when
  you're silent, your mic is too noisy; try `mic-boost`.
- **Ctrl+V doesn't paste in a terminal:** add the terminal's window class to the `TERMINALS` list
  in `lib/system.mjs`, so it uses Ctrl+Shift+V.

## Benchmark

[`bench/`](bench) has 50 sentences (Persian, English, mixed, commands and file names, spoken
corrections) and scripts to record them and compare the live transcript, the cleaned text, a
single-request transcription, and other engines such as Whisper.

## Development

`npm test` runs the whole program against a pretend desktop and a pretend Gemini. It needs no API key,
microphone or Wayland session. There are no npm dependencies.

| Path | What's in it |
| --- | --- |
| `bin/gemini-dictate` | Shell script that opens the microphone quickly and hands everything else to Node |
| `lib/cli.mjs` | The command line |
| `lib/recorder.mjs` | One dictation from start to paste |
| `lib/gemini.mjs` | Everything that talks to Gemini |
| `lib/history.mjs`, `lib/insert.mjs`, `lib/prompt.mjs` | Saved dictations, clipboard and pasting, cleanup instructions |
| `ui/overlay.qml`, `ui/panel.qml` | The Quickshell windows |
| `omarchy/` | The bar button |

## Extra: live voice chat page

[`live-chat/index.html`](live-chat/index.html) is a single-page app for talking to Gemini Live
models in the browser. It has a system prompt, voice choice, and tools for time, weather
(Open-Meteo) and keyless web search. Open the file in a browser and paste your API key; the key
stays in that browser's local storage.

## How it works

1. `start` is a shell script, so `arecord` is recording before Node is up. A background process takes
   over that recording: `arecord` (16 kHz mono) → a 90 Hz high-pass filter → a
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
5. The panel is another Quickshell process. It reads `gemini-dictate state` (JSON) and makes every
   change through the command line. The state for bar buttons is in `$XDG_RUNTIME_DIR/gemini-dictate.status`.

## License

MIT

---

## فارسی

> **منسوخ / آرشیوشده (DEPRECATED / ARCHIVED)**
>
> این پروژه بازنشسته شده و جای خود را به **[حرف (Harf)](https://github.com/AfshinJalili/harf)** داده است؛ نسخه‌ی جدید و کامل برای **دسکتاپ لینوکس** و **اپ موبایل اندروید** با پشتیبانی آفلاین (tinyasr) و آنلاین (Gemini)، دقت بسیار بالاتر در فارسی و انگلیسی، واژه‌نامه و تاریخچه.
>
> این مخزن صرفاً به‌عنوان آرشیو نگه داشته می‌شود. لطفاً به **[github.com/AfshinJalili/harf](https://github.com/AfshinJalili/harf)** مهاجرت کنید.

دیکته‌ی صوتی «نگه دار، حرف بزن، ول کن» برای لینوکس (Wayland) با تبدیل گفتار به متنِ زنده‌ی
Gemini. فارسی، انگلیسی و ترکیبشون رو خوب تشخیص می‌ده. بیشتر مدل‌های آفلاین توی فارسی ضعیفن.

**امکانات:**
- **تشخیص زنده:** صدا همزمان با حرف زدن فرستاده می‌شه و متن کمتر از یک ثانیه بعد از ول کردن دکمه آماده‌ست.
- **نمایشگر روی صفحه:** یه کادر کوچیک پایین صفحه که موقع حرف زدن سطح صدا و کلمه‌های تشخیص‌داده‌شده رو نشون می‌ده، بعد «Transcribing…»، «Cleaning up…» و «Pasted». شروع و پایان ضبط هم صدای کوتاه داره.
- **تاریخچه و پنل:** با `gemini-dictate panel` دیکته‌های اخیر رو ببین، جستجو کن، کپی کن یا دوباره بچسبون. ۵۰ دیکته‌ی آخر تا ۷ روز روی کامپیوتر خودت می‌مونه. اگه تبدیل به متن شکست بخوره، صدا نگه داشته می‌شه و می‌تونی دوباره امتحان کنی. تنظیمات و کلمه‌های سفارشی هم همون‌جان.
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
- `langs`: زبان‌هایی که حرف می‌زنی، مثلاً `fa-IR,en-US`
- `prompt.txt`: دستورالعمل پاک‌سازی
- `mic-boost`: اگه میکروفون لپ‌تاپ نویز و وزوز داره، مقدار `1` رو امتحان کن

**اگه درست کار نکرد:** اول `gemini-dictate doctor` رو بزن. لاگ توی `$XDG_RUNTIME_DIR/gemini-dictate.log` و آخرین ضبط توی
`$XDG_RUNTIME_DIR/gemini-dictate-last.wav` هست. با دستور `gemini-dictate file` می‌تونی ضبط رو دوباره امتحان کنی.
