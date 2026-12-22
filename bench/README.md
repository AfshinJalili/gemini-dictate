# Benchmark

How well does each way of transcribing handle one person mixing Persian, English and technical terms?

```sh
node bench/record.mjs     # read 50 sentences aloud, about 15 minutes; stop and continue any time
node bench/run.mjs        # writes results.md and results.json
```

To add Whisper, or any program that prints one JSON line per file (see [whisper.py](whisper.py)):

```sh
node bench/run.mjs --engine whisper='uv run bench/whisper.py --model large-v3-turbo'
```

A run sends 50 recordings to the live model and about 100 requests to the cleanup model, which counts
against your daily quota. Finished transcripts are saved, so run it again to continue. Use `--force` to
start over.

## What is compared

| System | |
| --- | --- |
| `live` | Gemini's live transcript |
| `cleaned` | the same transcript after the cleanup step, which is what gemini-dictate pastes |
| `batch` | the whole recording in one request, the fallback when the live session fails |

They run with the default settings, without your own words and without the window title.

## What is measured

- **Word errors:** wrong, missing and extra words, divided by the number of expected words. Case,
  punctuation, Arabic letter forms, Persian digits and half-spaces don't count. The 95% interval comes
  from resampling the sentences: if two intervals overlap a lot, don't call one system better.
- **Letter errors:** the same with letters and without spaces. It's fairer to Persian, where the same
  word can be written joined or apart.
- **Terms right:** how many of the `{marked}` names, commands and file names came out exactly, including
  case and punctuation.
- **Time:** from the end of the recording to the text, with the audio sent at speaking pace. `batch` and
  other engines only start when the recording ends.

## Limits

- One speaker, one microphone and 50 sentences that were read, not made up while talking.
- The author of the sentences also wrote the cleanup instructions, and some of the examples in them are
  close to the benchmark sentences. That favors `cleaned` and `batch`.
- The expected text is the text you'd want pasted. For the `spoken` and `code` groups a transcript that is
  correct word for word still gets errors, so compare `live` and Whisper with `cleaned` on the other groups.
- Models change behind the same name, so note the date of a result.

Recordings stay on your computer: git ignores `bench/audio/`.
