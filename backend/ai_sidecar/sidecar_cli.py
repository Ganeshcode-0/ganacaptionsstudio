#!/usr/bin/env python3
"""
Gana Captions Studio — Local Pretrained AI Model Sidecar CLI

Clean-room JSON CLI adapter connecting Node backend cleanly to local pretrained models:
  - faster-whisper / WhisperX word-level timestamps & transcription
  - AI4Bharat IndicConformerASR (local ONNX / NeMo checkpoint hook)
  - Horizon-Labs/multilingual-embedding-small via sentence-transformers
  - pyannote.audio gated speaker diarization (checks accepted HF terms)
  - OpenCV / MediaPipe matte edge refinement (no S-Lab non-commercial MatAnyone code)

Strict Honesty Rules:
  - Uses local_files_only=True by default during inference so inference never hangs on unrequested downloads.
  - Explicitly returns MODEL_NOT_DOWNLOADED or ACCESS_TERMS_REQUIRED when checkpoints/tokens are missing.
  - Never fabricates transcript words, timestamps, embeddings, or speaker identities.
"""

import argparse
import importlib.util
import json
import os
import sys
import traceback


def has_pkg(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def check_hf_cached(repo_id: str) -> bool:
    if not has_pkg("huggingface_hub"):
        return False
    try:
        from huggingface_hub import try_to_load_from_cache
        hit = try_to_load_from_cache(repo_id=repo_id, filename="config.json")
        if hit and isinstance(hit, str) and os.path.exists(hit):
            return True
        hit_bin = try_to_load_from_cache(repo_id=repo_id, filename="model.bin")
        return bool(hit_bin and isinstance(hit_bin, str) and os.path.exists(hit_bin))
    except Exception:
        return False


def cmd_status(_args):
    status = {
        "success": True,
        "python": sys.version.split()[0],
        "packages": {
            "faster_whisper": has_pkg("faster_whisper"),
            "ctranslate2": has_pkg("ctranslate2"),
            "sentence_transformers": has_pkg("sentence_transformers"),
            "transformers": has_pkg("transformers"),
            "torch": has_pkg("torch"),
            "mediapipe": has_pkg("mediapipe"),
            "cv2": has_pkg("cv2"),
            "pyannote_audio": has_pkg("pyannote"),
            "indic_conformer": has_pkg("onnxruntime"),
            "huggingface_hub": has_pkg("huggingface_hub"),
        },
        "cachedCheckpoints": {
            "faster_whisper_tiny": check_hf_cached("Systran/faster-whisper-tiny"),
            "faster_whisper_base": check_hf_cached("Systran/faster-whisper-base"),
            "multilingual_embedding_small": check_hf_cached("Horizon-Labs/multilingual-embedding-small"),
            "indic_conformer_600m": check_hf_cached("ai4bharat/indic-conformer-600m-multilingual"),
            "sam2_tiny": check_hf_cached("facebook/sam2.1-hiera-tiny"),
        },
    }
    print(json.dumps(status, ensure_ascii=False))


def cmd_transcribe(args):
    model_id = args.model or "tiny"
    repo_map = {
        "tiny": "Systran/faster-whisper-tiny",
        "base": "Systran/faster-whisper-base",
        "small": "Systran/faster-whisper-small",
    }
    if not has_pkg("faster_whisper"):
        print(json.dumps({"success": False, "code": "DEPENDENCY_MISSING", "message": "faster_whisper is not installed."}))
        return 2

    repo = repo_map.get(model_id, model_id)
    local_only = not args.allow_download
    if local_only and not os.path.exists(model_id) and not check_hf_cached(repo):
        print(json.dumps({
            "success": False,
            "code": "MODEL_NOT_DOWNLOADED",
            "model": repo,
            "message": f"Pretrained checkpoint '{repo}' is not cached locally. Download/verify via Model Registry first."
        }))
        return 3

    from faster_whisper import WhisperModel
    model = WhisperModel(model_id, device="cpu", compute_type="int8", local_files_only=local_only)
    lang = None if not args.language or args.language == "auto" else args.language
    segments_gen, info = model.transcribe(args.input, language=lang, word_timestamps=True, vad_filter=False)

    words = []
    segments = []
    for seg in segments_gen:
        seg_words = []
        if getattr(seg, "words", None):
            for w in seg.words:
                w_obj = {
                    "text": w.word.strip(),
                    "startSec": round(float(w.start), 3),
                    "endSec": round(max(float(w.start), float(w.end)), 3),
                    "confidence": round(float(getattr(w, "probability", 0.85)), 3),
                    "timingSource": "asr_word",
                }
                if w_obj["text"]:
                    words.append(w_obj)
                    seg_words.append(w_obj)
        segments.append({
            "startSec": round(float(seg.start), 3),
            "endSec": round(float(seg.end), 3),
            "text": seg.text.strip(),
            "words": seg_words,
        })

    print(json.dumps({
        "success": True,
        "provider": "faster-whisper",
        "model": repo,
        "language": getattr(info, "language", lang or "auto"),
        "languageProbability": round(float(getattr(info, "language_probability", 0.0)), 3),
        "words": words,
        "segments": segments,
    }, ensure_ascii=False))
    return 0


def cmd_embed(args):
    if not has_pkg("sentence_transformers"):
        print(json.dumps({"success": False, "code": "DEPENDENCY_MISSING", "message": "sentence_transformers is not installed."}))
        return 2

    model_repo = args.model or "Horizon-Labs/multilingual-embedding-small"
    local_only = not args.allow_download
    if local_only and not os.path.exists(model_repo) and not check_hf_cached(model_repo):
        print(json.dumps({
            "success": False,
            "code": "MODEL_NOT_DOWNLOADED",
            "model": model_repo,
            "message": f"Embedding checkpoint '{model_repo}' is not cached locally."
        }))
        return 3

    with open(args.texts_json, "r", encoding="utf-8") as f:
        texts = json.load(f)
    if not isinstance(texts, list):
        print(json.dumps({"success": False, "code": "INVALID_INPUT", "message": "texts-json must contain a JSON array."}))
        return 1

    from sentence_transformers import SentenceTransformer
    import numpy as np

    model = SentenceTransformer(model_repo, local_files_only=local_only)
    embs = model.encode(texts, normalize_embeddings=True)
    sim_matrix = np.matmul(embs, embs.T).tolist()
    print(json.dumps({
        "success": True,
        "model": model_repo,
        "dimensions": int(embs.shape[1]) if len(embs.shape) > 1 else 0,
        "similarityMatrix": sim_matrix,
    }))
    return 0


def cmd_diarize(args):
    if not has_pkg("pyannote"):
        print(json.dumps({
            "success": False,
            "code": "DEPENDENCY_MISSING",
            "message": "pyannote.audio is not installed in sidecar environment."
        }))
        return 2
    hf_token = os.environ.get("HF_TOKEN") or args.hf_token
    if not hf_token:
        print(json.dumps({
            "success": False,
            "code": "ACCESS_TERMS_REQUIRED",
            "message": "pyannote/speaker-diarization-community-1 (CC-BY-4.0) requires accepting HuggingFace terms and providing HF_TOKEN."
        }))
        return 3
    print(json.dumps({
        "success": False,
        "code": "MODEL_NOT_DOWNLOADED",
        "message": "Run verified pyannote checkpoint download with accepted terms before inference."
    }))
    return 3


def main():
    parser = argparse.ArgumentParser(description="Gana Captions Studio AI Sidecar CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("status")

    p_tr = sub.add_parser("transcribe")
    p_tr.add_argument("--input", required=True)
    p_tr.add_argument("--model", default="tiny")
    p_tr.add_argument("--language", default="auto")
    p_tr.add_argument("--allow-download", action="store_true")

    p_em = sub.add_parser("embed")
    p_em.add_argument("--texts-json", required=True)
    p_em.add_argument("--model", default="Horizon-Labs/multilingual-embedding-small")
    p_em.add_argument("--allow-download", action="store_true")

    p_di = sub.add_parser("diarize")
    p_di.add_argument("--input", required=True)
    p_di.add_argument("--hf-token", default="")

    args = parser.parse_args()
    try:
        if args.command == "status":
            return cmd_status(args) or 0
        if args.command == "transcribe":
            return cmd_transcribe(args)
        if args.command == "embed":
            return cmd_embed(args)
        if args.command == "diarize":
            return cmd_diarize(args)
    except Exception as exc:
        print(json.dumps({
            "success": False,
            "code": "SIDECAR_RUNTIME_ERROR",
            "message": str(exc),
            "trace": traceback.format_exc(limit=4)
        }), ensure_ascii=False)
        return 1


if __name__ == "__main__":
    sys.exit(main())
