#!/usr/bin/env python3
"""Long-lived JSON-lines worker for the Indic Shift tokenizer.

The Node API owns authentication, request limits and HTTP responses. This
process only tokenizes bounded text and returns a small token-ID preview.
It never handles audio, API keys, user files or network requests.
"""

from __future__ import annotations

import json
import sys
from functools import lru_cache
from typing import Any

import indic_shift


@lru_cache(maxsize=1)
def get_tokenizer(model: str):
    if model not in ("131k", "262k"):
        raise ValueError("model must be 131k or 262k")
    return indic_shift.load(model)


def analyze(request: dict[str, Any]) -> dict[str, Any]:
    request_id = request.get("id")
    text = request.get("text")
    model = request.get("model", "262k")

    if not isinstance(text, str) or not text.strip():
        raise ValueError("Enter some text to analyze.")
    if len(text) > 12000:
        raise ValueError("Text is longer than the 12,000-character limit.")

    tokenizer = get_tokenizer(model)
    token_ids = tokenizer.encode(text)
    reconstructed = tokenizer.decode(token_ids)

    return {
        "id": request_id,
        "success": True,
        "result": {
            "model": model,
            "tokenizerName": tokenizer.name,
            "vocabSize": tokenizer.vocab_size,
            "tokenCount": len(token_ids),
            "characterCount": len(text),
            "utf8Bytes": len(text.encode("utf-8")),
            "exactRoundTrip": reconstructed == text,
            "tokenIdsPreview": token_ids[:32],
            "tokenIdsTruncated": len(token_ids) > 32,
        },
    }


def main() -> None:
    for raw_line in sys.stdin:
        request_id = None
        try:
            request = json.loads(raw_line)
            request_id = request.get("id") if isinstance(request, dict) else None
            if not isinstance(request, dict):
                raise ValueError("Invalid request.")
            response = analyze(request)
        except Exception as error:  # Return a bounded error; never print user text.
            response = {
                "id": request_id,
                "success": False,
                "error": str(error)[:240] or "Indic Shift analysis failed.",
            }

        sys.stdout.write(json.dumps(response, ensure_ascii=False, separators=(",", ":")) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
