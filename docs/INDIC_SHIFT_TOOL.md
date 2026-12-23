# Indic Shift Text Lab

Gana Captions Studio includes an optional text-analysis utility backed by the
[Indic Shift tokenizer](https://github.com/Ganeshcode-0/indic-shift).

## What it does

- Counts tokens using the 131K or 262K Indic Shift vocabulary.
- Reports character count and UTF-8 byte size.
- Verifies that decoding the produced token IDs reconstructs the exact input.
- Shows a preview of the first 32 token IDs.

The browser sends the pasted text to the authenticated Gana API. The API validates
the input, then forwards it to a long-lived local Python worker in the same Render
container. The worker uses the pinned Indic Shift fork commit from
`requirements-indic-shift.txt`. It does not call a third-party inference API.

## What it does not do

Indic Shift is a tokenizer, not speech recognition or transliteration. It does
not improve Whisper/Groq accuracy, generate Tenglish, produce word timestamps,
or change the caption timeline. Its token IDs are not compatible with Whisper or
unrelated language models.

The Text Lab is an independent utility and does not alter project captions or
save pasted text to project storage. It requires a signed-in Studio session.
Input is limited to 12,000 characters and the API returns only a short token-ID
preview.

## Runtime

The Render Docker image installs Python in an isolated virtual environment and
installs the pinned fork. The Node service starts the Python JSON-lines worker
on the first analysis request and reuses it for subsequent requests. The worker
is closed during graceful Node shutdown.

For local use, install the dependency from `requirements-indic-shift.txt`,
ensure Python 3.10+ is available, and set `INDIC_SHIFT_PYTHON` if `python3`
is not on PATH.
