from __future__ import annotations

import base64
import copy
import hashlib
import json
import math
import os
import re
import threading
import time
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from .abc_theory import (
    KEY_DEFS,
    Measure,
    _merge_fill_rests,
    ParsedScore,
    Section,
    analyze_abc_import,
    apply_ending_style,
    apply_voice_mode,
    build_ace_flash_plan,
    build_clip_pianoroll_preview,
    build_song_bucket,
    build_synced_lyrics,
    choose_auto_unit_denom,
    compute_sections_duration,
    ensure_trailing_empty_bars,
    estimate_ending_duration,
    extend_sections_to_duration,
    extract_playback_data,
    generate_ending_bars,
    json_bars_to_measures,
    measures_to_json_bars,
    mirror_measures,
    neutralize_section_label,
    normalize_key_name,
    normalize_abc_import,
    parse_abc,
    parse_duration_str,
    rebar_measures,
    remix_measures,
    semitone_delta_between_keys,
    serialize_score,
    snap_measures_harmony,
    split_abc_into_sections,
    summarize_score_for_ui,
    transpose_measure,
    validate_abc_dialect,
)
from .chord_presets import (
    apply_chord_preset_to_measures,
    delete_user_preset,
    detect_chords_from_bar,
    get_diatonic_palette,
    import_user_presets_dict,
    load_user_presets,
    save_user_preset,
)
from .midi_io import export_sections_to_midi_bytes, inspect_midi_bytes, midi_bytes_to_score

try:
    from aiohttp import web
    from server import PromptServer
    HAS_COMFY_SERVER = True
except Exception:
    HAS_COMFY_SERVER = False


SOURCE_ORDER = (
    "main",
    "append_1", "append_2", "append_3", "append_4", "append_5",
    "append_6", "append_7", "append_8", "append_9",
)
INSTRUMENTAL_VOICE_MODES = (
    "inst_takeover",
    "inst_fill_rests",
    "inst_takeover_no_chords",
    "ins_only",
    "ins_only_no_chords",
    "spoken_word",
)

# Parse Mode combos: which components from the arranged sections are included in main abc.
PARSE_COMBO_COMPONENTS: Dict[str, Tuple[str, ...]] = {
    "all": ("ins", "chords", "vocal"),
    "ins+chords": ("ins", "chords"),
    "ins+vocal": ("ins", "vocal"),
    "chords+vocal": ("chords", "vocal"),
    "ins": ("ins",),
    "chords": ("chords",),
    "vocal": ("vocal",),
}
PARSE_COMBO_ALIASES: Dict[str, str] = {
    "standard": "all",
    "both": "all",
    "full": "all",
    "instrumental": "ins",
    "instrumental_only": "ins",
    "inst": "ins",
    "ins_only": "ins",
    "chords_only": "chords",
    "chord": "chords",
    "chords": "chords",
    "vocal_only": "vocal",
    "vocals": "vocal",
    "ins_chords": "ins+chords",
    "inschords": "ins+chords",
    "instrumental_chords": "ins+chords",
    "ins_vocal": "ins+vocal",
    "instrumental_vocal": "ins+vocal",
    "chords_vocal": "chords+vocal",
    "vocal_chords": "chords+vocal",
}


def _normalize_parse_combo(raw: Any) -> str:
    s = str(raw or "").strip().lower()
    if s in PARSE_COMBO_COMPONENTS:
        return s
    if s in PARSE_COMBO_ALIASES:
        return PARSE_COMBO_ALIASES[s]
    compact = s.replace(" ", "").replace("_", "+").replace("-", "+")
    if compact in PARSE_COMBO_COMPONENTS:
        return compact
    if compact in PARSE_COMBO_ALIASES:
        return PARSE_COMBO_ALIASES[compact]
    return "all"


NOTE_MERGE_MODES: Dict[str, Tuple[str, ...]] = {
    "off": (),
    "vocal_to_ins_takeover": ("vocal_to_ins", "takeover"),
    "vocal_to_ins_fill": ("vocal_to_ins", "fill"),
    "ins_to_vocal_takeover": ("ins_to_vocal", "takeover"),
    "ins_to_vocal_fill": ("ins_to_vocal", "fill"),
}
NOTE_MERGE_MODE_ALIASES: Dict[str, str] = {
    "none": "off",
    "off": "off",
    "vocal_to_ins": "vocal_to_ins_takeover",
    "vocal_to_ins_takeover": "vocal_to_ins_takeover",
    "inst_takeover": "vocal_to_ins_takeover",
    "vocal_to_ins_fill": "vocal_to_ins_fill",
    "inst_fill_rests": "vocal_to_ins_fill",
    "ins_to_vocal": "ins_to_vocal_takeover",
    "ins_to_vocal_takeover": "ins_to_vocal_takeover",
    "vocal_takeover": "ins_to_vocal_takeover",
    "ins_to_vocal_fill": "ins_to_vocal_fill",
    "vocal_fill_rests": "ins_to_vocal_fill",
}


ENDING_STYLES = ("none", "ring_out", "cadence", "flourish", "ritardando", "fade_out")
ENDING_STYLE_ALIASES = {
    "off": "none",
    "ringout": "ring_out",
    "ring-out": "ring_out",
    "ring": "ring_out",
    "flourish_coda": "flourish",
    "fade": "fade_out",
    "fadeout": "fade_out",
    "fade-out": "fade_out",
}


def _normalize_ending_style(raw: Any, fallback: str = "none") -> str:
    s = str(raw or "").strip().lower()
    if s in ENDING_STYLES:
        return s
    if s in ENDING_STYLE_ALIASES:
        return ENDING_STYLE_ALIASES[s]
    return fallback if fallback in ENDING_STYLES else "none"


def _sections_have_music(sections: Sequence[Section]) -> bool:
    for sec in sections or []:
        for m in sec.measures:
            if m.vocal_notes or m.ins_notes or m.chords:
                return True
    return False


def _normalize_note_merge_mode(raw: Any) -> str:
    s = str(raw or "").strip().lower()
    if s in NOTE_MERGE_MODES:
        return s
    if s in NOTE_MERGE_MODE_ALIASES:
        return NOTE_MERGE_MODE_ALIASES[s]
    compact = s.replace(" ", "_").replace("-", "_")
    if compact in NOTE_MERGE_MODES:
        return compact
    if compact in NOTE_MERGE_MODE_ALIASES:
        return NOTE_MERGE_MODE_ALIASES[compact]
    return "off"


def _normalize_note_merge_chords(raw: Any) -> str:
    s = str(raw or "").strip().lower()
    if s in ("remove", "removed", "no", "false", "off", "none", "without"):
        return "remove"
    return "keep"


def _apply_note_merge_sections(
    sections: List[Section],
    mode: str,
    chords_mode: str = "keep",
) -> List[Section]:
    """Non-destructively merge Vocal/Ins sources in copied sections for main abc."""
    mode = _normalize_note_merge_mode(mode)
    if mode == "off":
        return copy.deepcopy(sections)
    out = copy.deepcopy(sections)
    keep_chords = _normalize_note_merge_chords(chords_mode) != "remove"
    for sec in out:
        for m in sec.measures:
            if mode == "vocal_to_ins_takeover":
                if m.vocal_notes:
                    m.ins_notes = _merge_fill_rests(m.vocal_notes, m.ins_notes)
                    m.vocal_notes = []
            elif mode == "vocal_to_ins_fill":
                if m.vocal_notes:
                    m.ins_notes = _merge_fill_rests(m.ins_notes, m.vocal_notes)
                    m.vocal_notes = []
            elif mode == "ins_to_vocal_takeover":
                if m.ins_notes:
                    m.vocal_notes = _merge_fill_rests(m.ins_notes, m.vocal_notes)
                    m.ins_notes = []
            elif mode == "ins_to_vocal_fill":
                if m.ins_notes:
                    m.vocal_notes = _merge_fill_rests(m.vocal_notes, m.ins_notes)
                    m.ins_notes = []
            if not keep_chords:
                m.chords = []
    return out


def _apply_header_overrides(header: Dict[str, Any], incoming: Any) -> Dict[str, Any]:
    """Merge editor header overrides, migrating legacy inst_lock/vocal_lock into parse_combo."""
    incoming_dict = incoming if isinstance(incoming, dict) else {}
    header.update(incoming_dict)
    raw_combo = incoming_dict.get("parse_combo")
    has_explicit_combo = raw_combo is not None and str(raw_combo).strip() != ""
    if has_explicit_combo:
        header["parse_combo"] = _normalize_parse_combo(raw_combo)
    elif incoming_dict.get("inst_lock"):
        header["parse_combo"] = "ins"
    elif incoming_dict.get("vocal_lock"):
        header["parse_combo"] = "vocal"
    else:
        header["parse_combo"] = "all"
    for legacy_key in ("inst_lock", "vocal_lock", "instrumental_abc_chords", "vocal_abc_chords"):
        header.pop(legacy_key, None)
    header["note_merge_mode"] = _normalize_note_merge_mode(header.get("note_merge_mode"))
    header["note_merge_chords"] = _normalize_note_merge_chords(header.get("note_merge_chords"))
    return header


def _parse_combo_parts(combo: str) -> Tuple[str, ...]:
    return PARSE_COMBO_COMPONENTS.get(_normalize_parse_combo(combo), ("ins", "chords", "vocal"))


def _filter_sections_components(
    sections: List[Section],
    parts: Tuple[str, ...],
    in_place: bool = False,
) -> List[Section]:
    """Non-destructively clear excluded components from copied sections."""
    out = sections if in_place else copy.deepcopy(sections)
    keep_ins = "ins" in parts
    keep_chords = "chords" in parts
    keep_vocal = "vocal" in parts
    for sec in out:
        for m in sec.measures:
            if not keep_vocal:
                m.vocal_notes = []
            if not keep_ins:
                m.ins_notes = []
            if not keep_chords:
                m.chords = []
    return out

REMIX_MODE_CHOICES = [
    "Balanced (Theory + Bucket)",
    "Bucket Shuffle Only",
    "Harmony Only (Keep Melody)",
    "Melody Only (Keep Chords)",
]

LENGTH_MODE_CHOICES = [
    "Natural DAW Timeline (Off)",
    "──── Original abc_main Duration ────",
    "[Original] Auto-Extend Bars to abc_main",
    "[Original] Auto-Scale BPM to abc_main",
    "──── Extended / DAW / Target Duration ────",
    "[Extended] Auto-Extend Bars to Target / DAW",
    "[Extended] Auto-Scale BPM to Target / DAW",
    "──── Extend + Fine-Tune BPM (Exact Match) ────",
    "[Exact] Extend + Fine-Tune BPM → Original abc_main",
    "[Exact] Extend + Fine-Tune BPM → Extended DAW / Target",
]

# Persistent SheetSage2 audio -> ABC transcription cache.
# Supports user-selectable modes: RAM + Disk, RAM only (default), Disk only.
_ABC_CACHE_FILE = os.path.join(os.path.dirname(__file__), "sheetsage2_abc_cache.json")
_ABC_CACHE_MAX_ENTRIES = 100
_ABC_CACHE_LOCK = threading.Lock()
_ABC_RAM_CACHE: Dict[str, Dict[str, Any]] = {}
_ABC_CACHE_MODES = ("ram_and_disk", "ram_only", "disk_only")


def _normalize_cache_mode(raw: Any) -> str:
    s = str(raw or "").strip().lower().replace(" ", "_").replace("+", "_and_")
    if s in ("ram_and_disk", "both", "ram_disk", "disk_and_ram"):
        return "ram_and_disk"
    if s in ("disk_only", "disk"):
        return "disk_only"
    if s in ("ram_only", "ram", ""):
        return "ram_only"
    return "ram_only"


def _trim_cache_dict_unlocked(cache: Dict[str, Dict[str, Any]]) -> None:
    if len(cache) > _ABC_CACHE_MAX_ENTRIES:
        ordered = sorted(
            cache.items(),
            key=lambda kv: float(kv[1].get("updated_at", 0.0)),
            reverse=True,
        )[:_ABC_CACHE_MAX_ENTRIES]
        cache.clear()
        cache.update(ordered)


def _read_disk_cache_unlocked() -> Dict[str, Dict[str, Any]]:
    cache: Dict[str, Dict[str, Any]] = {}
    if os.path.isfile(_ABC_CACHE_FILE):
        try:
            with open(_ABC_CACHE_FILE, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                for k, v in raw.items():
                    if isinstance(v, dict):
                        if v.get("kind") == "lyrics" and isinstance(v.get("sections"), list):
                            cache[str(k)] = v
                        elif isinstance(v.get("abc"), str) and v["abc"].strip():
                            cache[str(k)] = v
                    elif isinstance(v, str) and v.strip():
                        cache[str(k)] = {"abc": v, "updated_at": 0.0}
        except Exception:
            cache = {}
    return cache


def _save_disk_cache_unlocked(cache: Dict[str, Dict[str, Any]]) -> None:
    _trim_cache_dict_unlocked(cache)
    tmp_path = f"{_ABC_CACHE_FILE}.tmp"
    try:
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False)
        os.replace(tmp_path, _ABC_CACHE_FILE)
    except Exception:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except Exception:
            pass


def _lookup_abc_cache_unlocked(cache_mode: str, cache_key: str) -> Optional[str]:
    if cache_mode in ("ram_only", "ram_and_disk"):
        entry = _ABC_RAM_CACHE.get(cache_key)
        if entry and isinstance(entry.get("abc"), str) and entry["abc"].strip():
            entry["updated_at"] = time.time()
            return entry["abc"]
    if cache_mode in ("disk_only", "ram_and_disk"):
        disk = _read_disk_cache_unlocked()
        entry = disk.get(cache_key)
        if entry and isinstance(entry.get("abc"), str) and entry["abc"].strip():
            if cache_mode == "ram_and_disk":
                _ABC_RAM_CACHE[cache_key] = entry
                _trim_cache_dict_unlocked(_ABC_RAM_CACHE)
            return entry["abc"]
    return None


def _store_abc_cache_unlocked(cache_mode: str, cache_key: str, entry: Dict[str, Any]) -> None:
    if cache_mode in ("ram_only", "ram_and_disk"):
        _ABC_RAM_CACHE[cache_key] = entry
        _trim_cache_dict_unlocked(_ABC_RAM_CACHE)
    if cache_mode in ("disk_only", "ram_and_disk"):
        disk = _read_disk_cache_unlocked()
        disk[cache_key] = entry
        _save_disk_cache_unlocked(disk)


_LYRICS_SECTION_RE = re.compile(r"\[([^\[\]\r\n]+)\]")


def _extract_lyrics_sections(lyrics_text: str) -> List[str]:
    """Return bracketed [Section] names found in lyrics text, preserving order/case/repeats."""
    sections: List[str] = []
    for match in _LYRICS_SECTION_RE.finditer(str(lyrics_text or "")):
        tag = match.group(1).strip()
        if tag:
            sections.append(tag)
    return sections


def _lookup_lyrics_cache_unlocked(cache_mode: str, cache_key: str) -> Optional[List[str]]:
    if cache_mode in ("ram_only", "ram_and_disk"):
        entry = _ABC_RAM_CACHE.get(cache_key)
        if entry and entry.get("kind") == "lyrics" and isinstance(entry.get("sections"), list):
            entry["updated_at"] = time.time()
            return [str(x) for x in entry["sections"]]
    if cache_mode in ("disk_only", "ram_and_disk"):
        disk = _read_disk_cache_unlocked()
        entry = disk.get(cache_key)
        if entry and entry.get("kind") == "lyrics" and isinstance(entry.get("sections"), list):
            if cache_mode == "ram_and_disk":
                _ABC_RAM_CACHE[cache_key] = entry
                _trim_cache_dict_unlocked(_ABC_RAM_CACHE)
            return [str(x) for x in entry["sections"]]
    return None


def _resolve_lyrics_sections(lyrics_text: str, cache_mode: str = "ram_only") -> List[str]:
    """Parse [Section] tags from lyrics input, cached in the same ABC cache store."""
    text = str(lyrics_text or "")
    if not text.strip():
        return []
    mode = _normalize_cache_mode(cache_mode)
    lyrics_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
    cache_key = f"lyrics::{lyrics_hash}"
    with _ABC_CACHE_LOCK:
        cached = _lookup_lyrics_cache_unlocked(mode, cache_key)
    if cached is not None:
        return cached
    sections = _extract_lyrics_sections(text)
    with _ABC_CACHE_LOCK:
        _store_abc_cache_unlocked(
            mode,
            cache_key,
            {
                "kind": "lyrics",
                "sections": sections,
                "lyrics_hash": lyrics_hash,
                "updated_at": time.time(),
            },
        )
    return sections


def get_abc_cache_count(cache_mode: Optional[str] = None) -> int:
    with _ABC_CACHE_LOCK:
        if cache_mode is None:
            return len(set(_ABC_RAM_CACHE.keys()) | set(_read_disk_cache_unlocked().keys()))
        mode = _normalize_cache_mode(cache_mode)
        if mode == "ram_only":
            return len(_ABC_RAM_CACHE)
        if mode == "disk_only":
            return len(_read_disk_cache_unlocked())
        return len(set(_ABC_RAM_CACHE.keys()) | set(_read_disk_cache_unlocked().keys()))


def clear_abc_cache() -> int:
    with _ABC_CACHE_LOCK:
        _ABC_RAM_CACHE.clear()
        try:
            if os.path.isfile(_ABC_CACHE_FILE):
                os.remove(_ABC_CACHE_FILE)
        except Exception:
            pass
    return 0


def _hash_audio_input(audio: Dict[str, Any]) -> str:
    if not isinstance(audio, dict) or "waveform" not in audio:
        raise ValueError("Invalid AUDIO input: expected dict containing 'waveform' and 'sample_rate'.")

    import torch

    waveform = audio["waveform"]
    sr = int(audio.get("sample_rate", 0))
    h = hashlib.sha256()
    h.update(f"sr={sr};shape={tuple(waveform.shape)};dtype={waveform.dtype};".encode("utf-8"))

    wf = waveform.detach()
    if wf.numel() == 0:
        return h.hexdigest()

    total_samples = wf.shape[-1]
    if wf.numel() <= 262_144 or total_samples <= 65_536:
        raw = wf.contiguous().cpu().reshape(-1).view(torch.uint8).numpy().tobytes()
        h.update(raw)
    else:
        n_windows = 64
        win_len = 1024
        max_start = max(0, total_samples - win_len)
        for i in range(n_windows):
            start = int(round((i / max(1, n_windows - 1)) * max_start))
            chunk = wf[..., start:start + win_len].contiguous().cpu().reshape(-1).view(torch.uint8)
            h.update(chunk.numpy().tobytes())

    return h.hexdigest()


def _transcribe_with_sheetsage2(audio_encoder: Any, audio: Dict[str, Any], mode: str) -> str:
    if audio_encoder is None:
        raise RuntimeError(
            "SheetSage2 ABC Editor: 'audio_encoder' is not connected. "
            "Connect a stock 'Load Audio Encoder' node (sheetsage2_bf16.safetensors) to 'audio_encoder'."
        )

    try:
        import nodes as comfy_nodes
    except Exception as exc:
        raise RuntimeError(f"Could not import ComfyUI core 'nodes' module: {exc}") from exc

    node_cls = comfy_nodes.NODE_CLASS_MAPPINGS.get("SheetSage2AudioToABC")
    if node_cls is None:
        raise RuntimeError(
            "ComfyUI built-in node 'SheetSage2AudioToABC' was not found. "
            "Please update ComfyUI to a build with native SheetSage2 / YuE2 support."
        )

    mode_norm = "full" if str(mode).strip().lower() == "full" else "melody"

    # Support both ComfyUI V3 io.ComfyNode (classmethod execute) and legacy V1 nodes
    if hasattr(node_cls, "execute") and callable(getattr(node_cls, "execute")):
        res = node_cls.execute(audio_encoder=audio_encoder, audio=audio, mode=mode_norm)
    else:
        fn_name = getattr(node_cls, "FUNCTION", "execute")
        inst = node_cls()
        res = getattr(inst, fn_name)(audio_encoder=audio_encoder, audio=audio, mode=mode_norm)

    # Unwrap io.NodeOutput / tuple / list (including OUTPUT_IS_LIST results)
    abc_val = res
    if hasattr(abc_val, "args"):
        abc_val = abc_val.args
    while isinstance(abc_val, (tuple, list)):
        if len(abc_val) == 0:
            abc_val = ""
            break
        abc_val = abc_val[0]

    abc_text = abc_val if isinstance(abc_val, str) else str(abc_val or "")
    if not abc_text.strip():
        raise RuntimeError(
            "SheetSage2AudioToABC returned empty ABC notation. "
            "Verify the audio input is valid and sheetsage2_bf16.safetensors is loaded."
        )
    return abc_text


def _resolve_audio_slot_to_abc(
    slot_key: str,
    raw_in: Any,
    audio_encoder: Any,
    transcription_mode: str,
    cache_mode: str = "ram_only",
) -> Tuple[str, str, Optional[str]]:
    """
    Returns (abc_text, status, audio_hash).
    status is one of: 'empty', 'string', 'cache_hit', 'transcribed'.
    """
    if raw_in is None:
        return "", "empty", None

    # Graceful compatibility if an old workflow still supplies raw ABC text
    if isinstance(raw_in, str):
        return raw_in, ("string" if raw_in.strip() else "empty"), None

    mode_norm = "full" if str(transcription_mode).strip().lower() == "full" else "melody"
    cache_mode_norm = _normalize_cache_mode(cache_mode)
    audio_hash = _hash_audio_input(raw_in)
    cache_key = f"{audio_hash}::{mode_norm}"

    with _ABC_CACHE_LOCK:
        cached_abc = _lookup_abc_cache_unlocked(cache_mode_norm, cache_key)
    if cached_abc is not None:
        return cached_abc, "cache_hit", audio_hash

    print(
        f"[SheetSage2ABCEditor] Transcribing {slot_key} "
        f"(mode={mode_norm}, cache={cache_mode_norm}, hash={audio_hash[:10]})..."
    )
    abc_text = _transcribe_with_sheetsage2(audio_encoder, raw_in, mode_norm)

    with _ABC_CACHE_LOCK:
        _store_abc_cache_unlocked(
            cache_mode_norm,
            cache_key,
            {
                "abc": abc_text,
                "mode": mode_norm,
                "audio_hash": audio_hash,
                "updated_at": time.time(),
            },
        )

    return abc_text, "transcribed", audio_hash


def _default_header() -> Dict[str, Any]:
    return {
        "tune_index": 1,
        "title": "",
        "bpm_mode": "keep",
        "bpm": 120,
        "bpm_mult": 1.0,
        "meter": "keep",
        "unit_length": "auto",
        "key": "keep",
        "transpose_semitones": 0,
        "global_remix_pct": 0,
        "remix_mode": REMIX_MODE_CHOICES[0],
        "length_mode": LENGTH_MODE_CHOICES[0],
        "custom_duration_mode": "keep",
        "custom_duration_value": "auto",
        "custom_duration_mult": 1.0,
        "voice_mode": "both",
        "parse_combo": "all",
        "note_merge_mode": "off",
        "note_merge_chords": "keep",
        "neutralize_vocal_labels": False,
        "explicit_z_rests_in_vocal": False,
        "ending_style": "none",
        "ending_picker": "flourish",
        "conform_append_keys": True,
        "auto_append_connected": True,
        "auto_reset_on_new_input": True,
        "auto_extend_remix_pct": 20,
    }


def _resolve_global_remix_pct(header: Dict[str, Any], fallback: Any = 0) -> int:
    raw = header.get("global_remix_pct", fallback)
    if raw is None or raw == "":
        raw = fallback
    try:
        return max(0, min(100, int(round(float(raw)))))
    except (TypeError, ValueError):
        return 0


def _resolve_remix_mode(header: Dict[str, Any], fallback: Optional[str] = None) -> str:
    raw = str(fallback if (fallback is not None and str(fallback).strip()) else (header.get("remix_mode") or ""))
    if raw in REMIX_MODE_CHOICES:
        return raw
    return REMIX_MODE_CHOICES[0]


def _resolve_length_mode(header: Dict[str, Any], fallback: Optional[str] = None) -> str:
    raw = str(fallback if (fallback is not None and str(fallback).strip()) else (header.get("length_mode") or ""))
    if raw in LENGTH_MODE_CHOICES:
        return raw
    return LENGTH_MODE_CHOICES[0]


def _resolve_target_duration_spec(
    header: Dict[str, Any],
    daw_base_duration: float,
    fallback_target_str: Optional[str] = None,
) -> Tuple[Optional[float], bool]:
    """
    Returns (target_seconds_or_None, has_explicit_target).
    """
    cd_mode = str(header.get("custom_duration_mode") or "keep").strip().lower()
    if cd_mode == "multiply":
        try:
            mult = float(header.get("custom_duration_mult", 1.0))
        except (TypeError, ValueError):
            mult = 1.0
        if not math.isfinite(mult) or mult <= 0:
            mult = 1.0
        mult = max(0.25, min(4.0, mult))
        if daw_base_duration > 0:
            return round(max(1.0, daw_base_duration * mult), 2), True
        return None, False

    if cd_mode == "set":
        val_str = str(header.get("custom_duration_value") or "").strip()
        parsed = parse_duration_str(val_str)
        if parsed is not None:
            return parsed, True
        parsed_fb = parse_duration_str(str(fallback_target_str or ""))
        return (parsed_fb, True) if parsed_fb is not None else (None, False)

    # cd_mode == "keep"
    if fallback_target_str is not None:
        parsed_fb = parse_duration_str(str(fallback_target_str))
        if parsed_fb is not None:
            return parsed_fb, True
    return None, False


def _resolve_effective_bpm(header: Dict[str, Any], base_bpm: int) -> int:
    bpm_mode = str(header.get("bpm_mode", "keep"))
    if bpm_mode == "override":
        try:
            raw_bpm = int(round(float(header.get("bpm", base_bpm))))
        except (TypeError, ValueError):
            raw_bpm = base_bpm
        return max(20, min(320, raw_bpm))
    if bpm_mode == "multiply":
        try:
            mult = float(header.get("bpm_mult", 1.0))
        except (TypeError, ValueError):
            mult = 1.0
        if not math.isfinite(mult) or mult <= 0:
            mult = 1.0
        return max(20, min(320, int(round(base_bpm * mult))))
    return max(20, min(320, int(base_bpm)))


def _compute_sources_signature(
    parsed_sources: Dict[str, ParsedScore],
    audio_hashes: Optional[Dict[str, str]] = None,
) -> str:
    parts = []
    for src_id in SOURCE_ORDER:
        sc = parsed_sources.get(src_id)
        if not sc:
            continue
        sec_desc = ",".join(f"{s.label}:{len(s.measures)}" for s in sc.sections)
        h_tag = ""
        if isinstance(audio_hashes, dict) and audio_hashes.get(src_id):
            h_tag = f"@{str(audio_hashes[src_id])[:8]}"
        parts.append(f"{src_id}{h_tag}[{sc.key}|{sc.bpm}|{sec_desc}]")
    return ";".join(parts)


def _build_default_timeline(
    parsed_sources: Dict[str, ParsedScore],
    auto_append_connected: bool,
) -> List[Dict[str, Any]]:
    timeline: List[Dict[str, Any]] = []
    counter = 1
    keys_to_add = list(SOURCE_ORDER) if auto_append_connected else ["main"]
    for src_id in keys_to_add:
        sc = parsed_sources.get(src_id)
        if not sc or not sc.sections:
            continue
        for s_idx, sec in enumerate(sc.sections):
            if not sec.measures:
                continue
            timeline.append(
                {
                    "id": f"clip_{counter}",
                    "label": sec.label,
                    "selected": False,
                    "sel_order": 0,
                    "remix_pct": -1,
                    "mirror": False,
                    "transpose": 0,
                    "chord_preset": "none",
                    "custom_chords": "",
                    "segments": [
                        {
                            "source": src_id,
                            "section_idx": s_idx,
                            "start_bar": 0,
                            "end_bar": len(sec.measures),
                        }
                    ],
                }
            )
            counter += 1
    return timeline


def _timeline_has_custom_bars(timeline: Any) -> bool:
    if not isinstance(timeline, list):
        return False
    return any(
        isinstance(clip, dict)
        and isinstance(clip.get("custom_bars"), list)
        and len(clip.get("custom_bars") or []) > 0
        for clip in timeline
    )


def _fallback_score_from_timeline(editor_state: Dict[str, Any]) -> ParsedScore:
    """Fallback musical settings (key/meter/bpm) when the DAW has blank/custom-bar clips but no ABC sources."""
    timeline = editor_state.get("timeline") if isinstance(editor_state, dict) else None
    if isinstance(timeline, list):
        for clip in timeline:
            if not isinstance(clip, dict):
                continue
            custom_bars = clip.get("custom_bars")
            if isinstance(custom_bars, list) and custom_bars and isinstance(custom_bars[0], dict):
                b0 = custom_bars[0]
                try:
                    bpm = max(20, min(360, int(b0.get("bpm") or 120)))
                except (TypeError, ValueError):
                    bpm = 120
                try:
                    m_num = max(1, int(b0.get("meter_num") or 4))
                    m_den = max(1, int(b0.get("meter_den") or 4))
                except (TypeError, ValueError):
                    m_num, m_den = 4, 4
                key = normalize_key_name(str(b0.get("key") or "C"))
                return ParsedScore(
                    tune_index=1,
                    title="",
                    meter_num=m_num,
                    meter_den=m_den,
                    unit_denom=32,
                    bpm=bpm,
                    key=key,
                )
    return ParsedScore(tune_index=1, title="", meter_num=4, meter_den=4, unit_denom=32, bpm=120, key="C")


def _extract_clip_segments(clip: Dict[str, Any]) -> List[Dict[str, Any]]:
    if isinstance(clip.get("segments"), list) and clip["segments"]:
        return clip["segments"]
    if "source" in clip and "section_idx" in clip:
        return [
            {
                "source": clip["source"],
                "section_idx": int(clip.get("section_idx", 0)),
                "start_bar": int(clip.get("start_bar", 0)),
                "end_bar": int(clip.get("end_bar", 9999)),
            }
        ]
    return []


def _resolve_clip_measures(
    clip: Dict[str, Any],
    c_idx: int,
    parsed_sources: Dict[str, ParsedScore],
    base_key: str,
    base_bpm: int,
    conform_keys: bool,
    global_remix_pct: int,
    remix_mode: str,
    bucket: Any,
    seed: int,
) -> List[Measure]:
    custom_bars = clip.get("custom_bars")
    if isinstance(custom_bars, list) and len(custom_bars) > 0:
        clip_measures = json_bars_to_measures(custom_bars, fallback_key=base_key, fallback_bpm=base_bpm)
    else:
        segs = _extract_clip_segments(clip)
        clip_measures = []
        for seg in segs:
            src_id = seg.get("source", "main")
            sc = parsed_sources.get(src_id)
            if not sc:
                continue
            s_idx = int(seg.get("section_idx", 0))
            if s_idx < 0 or s_idx >= len(sc.sections):
                continue
            sec_meas = sc.sections[s_idx].measures
            s_bar = max(0, int(seg.get("start_bar", 0)))
            e_bar = min(len(sec_meas), int(seg.get("end_bar", len(sec_meas))))
            if e_bar <= s_bar:
                continue
            sliced = copy.deepcopy(sec_meas[s_bar:e_bar])
            if sliced:
                for n in sliced[0].vocal_notes + sliced[0].ins_notes:
                    n.tied_from_prev = False
                for n in sliced[-1].vocal_notes + sliced[-1].ins_notes:
                    n.tied_to_next = False

            if conform_keys and src_id != "main":
                conformed: List[Measure] = []
                for m in sliced:
                    delta = semitone_delta_between_keys(m.key, base_key)
                    conformed.append(transpose_measure(m, delta, target_key=base_key))
                sliced = conformed

            clip_measures.extend(sliced)

    if not clip_measures:
        return []

    clip_trans = int(clip.get("transpose", 0) or 0)
    if clip_trans != 0:
        clip_measures = [transpose_measure(m, clip_trans) for m in clip_measures]

    if bool(clip.get("mirror", False)):
        clip_measures = mirror_measures(clip_measures)

    ch_preset = str(clip.get("chord_preset") or "none")
    if ch_preset != "none":
        clip_measures = apply_chord_preset_to_measures(
            clip_measures,
            preset_id=ch_preset,
            custom_chords_str=str(clip.get("custom_chords") or ""),
            align_melody=True,
        )

    clip_remix_override = int(clip.get("remix_pct", -1))
    eff_remix = clip_remix_override if clip_remix_override >= 0 else int(global_remix_pct)
    if eff_remix > 0:
        clip_measures = remix_measures(
            clip_measures,
            remix_pct=eff_remix,
            remix_mode=remix_mode,
            bucket=bucket,
            seed=int(seed) + c_idx * 997,
        )
    return clip_measures


def _effective_voice_settings(header: Dict[str, Any]) -> Tuple[str, bool, bool, bool]:
    raw_vm = str(header.get("voice_mode", "both"))
    neutralize = bool(header.get("neutralize_vocal_labels", False))
    explicit_z = bool(header.get("explicit_z_rests_in_vocal", False))
    is_inst = raw_vm in INSTRUMENTAL_VOICE_MODES
    return raw_vm, neutralize, explicit_z, is_inst


OUTPUT_SLOT_NAMES = (
    "abc",
    "duration",
    "duration_int",
    "inst_lyrics",
    "instrumental_abc",
    "chords_abc",
    "vocal_abc",
    "abc_passthrough",
    "plan",
)
OUTPUT_SLOT_GROUP = {
    0: "main",
    1: "main",
    2: "main",
    3: "main",
    4: "instrumental",
    5: "chords",
    6: "vocal",
    7: "passthrough",
    8: "main",
}
_ALL_OUTPUT_GROUPS = {"main", "instrumental", "chords", "vocal", "passthrough"}


def _normalize_requested_outputs(requested_outputs: Optional[Iterable[str]]) -> Set[str]:
    """Map output names/indices to compute groups: 'main', 'instrumental', 'chords', 'vocal'."""
    if requested_outputs is None:
        return set(_ALL_OUTPUT_GROUPS)
    groups: Set[str] = set()
    for item in requested_outputs:
        s = str(item or "").strip().lower()
        if not s:
            continue
        if s in ("all", "*"):
            return set(_ALL_OUTPUT_GROUPS)
        if s.isdigit():
            groups.add(OUTPUT_SLOT_GROUP.get(int(s), "main"))
        elif s in ("main", "abc", "duration", "duration_int", "inst_lyrics", "plan", "regular"):
            groups.add("main")
        elif s in ("instrumental", "instrumental_abc", "instrumental_only", "inst", "inst_only"):
            groups.add("instrumental")
        elif s in ("chords", "chords_abc", "chords_only", "chord"):
            groups.add("chords")
        elif s in ("vocal", "vocal_abc", "vocal_only"):
            groups.add("vocal")
        elif s in ("abc_passthrough", "passthrough"):
            groups.add("passthrough")
    return groups


def _parse_output_key_hint(raw_key: Any) -> Set[str]:
    groups: Set[str] = set()
    if not isinstance(raw_key, str):
        return groups
    for tok in raw_key.replace(";", ",").split(","):
        tok = tok.strip().lower()
        if not tok:
            continue
        if tok.isdigit():
            groups.add(OUTPUT_SLOT_GROUP.get(int(tok), "main"))
        elif tok in ("abc", "duration", "duration_int", "inst_lyrics", "plan", "main"):
            groups.add("main")
        elif tok in ("instrumental_abc", "instrumental", "inst"):
            groups.add("instrumental")
        elif tok in ("chords_abc", "chords", "chord"):
            groups.add("chords")
        elif tok in ("vocal_abc", "vocal"):
            groups.add("vocal")
        elif tok in ("abc_passthrough", "passthrough"):
            groups.add("passthrough")
    return groups


def _detect_requested_outputs(
    unique_id: Optional[str],
    prompt: Optional[Any] = None,
    dynprompt: Optional[Any] = None,
    connected_outputs_key: Optional[str] = None,
) -> Set[str]:
    """Inspect the queued prompt graph to find which output slots are linked.

    Falls back to the hidden frontend widget key, and if no graph information is
    available at all (e.g. direct Python calls) computes every output group.
    """
    hint_groups = _parse_output_key_hint(connected_outputs_key)
    prompt_dict: Optional[Dict[str, Any]] = None
    if isinstance(dynprompt, dict):
        prompt_dict = dynprompt
    elif dynprompt is not None and callable(getattr(dynprompt, "get_original_prompt", None)):
        try:
            prompt_dict = dynprompt.get_original_prompt()
        except Exception:
            prompt_dict = None
    if not isinstance(prompt_dict, dict) and isinstance(prompt, dict):
        prompt_dict = prompt

    if isinstance(prompt_dict, dict):
        node_ids: Set[str] = set()
        if unique_id is not None:
            node_ids.add(str(unique_id))
        if dynprompt is not None and callable(getattr(dynprompt, "get_real_node_id", None)):
            try:
                node_ids.add(str(dynprompt.get_real_node_id(unique_id)))
            except Exception:
                pass
        linked_indices: Set[int] = set()
        for node_info in prompt_dict.values():
            if not isinstance(node_info, dict):
                continue
            inputs = node_info.get("inputs")
            if not isinstance(inputs, dict):
                continue
            for val in inputs.values():
                if (
                    isinstance(val, (list, tuple))
                    and len(val) == 2
                    and str(val[0]) in node_ids
                    and isinstance(val[1], int)
                ):
                    linked_indices.add(val[1])
        if linked_indices:
            groups = {OUTPUT_SLOT_GROUP.get(i, "main") for i in linked_indices}
            groups.update(hint_groups)
            return groups or {"main"}
        # Graph inspected but nothing is linked (or key hint exists): main is enough for UI payload.
        if hint_groups:
            return hint_groups
        return {"main"}

    if hint_groups:
        return hint_groups
    if connected_outputs_key is not None:
        return {"main"}
    return set(_ALL_OUTPUT_GROUPS)


def process_abc_arrangement(
    abc_inputs: Dict[str, str],
    editor_state: Dict[str, Any],
    seed: int = 42,
    global_remix_pct: int = 0,
    remix_mode: Optional[str] = None,
    length_mode: Optional[str] = None,
    target_duration: Optional[str] = None,
    transcription_mode: str = "melody",
    audio_hashes: Optional[Dict[str, str]] = None,
    for_execution: bool = False,
    requested_outputs: Optional[Iterable[str]] = None,
    auto_safe_ending: bool = True,
) -> Tuple[str, Dict[str, Any], List[Section], int, str, str]:
    requested_groups = _normalize_requested_outputs(requested_outputs)
    want_main = "main" in requested_groups
    want_inst_stem = "instrumental" in requested_groups
    want_chords_stem = "chords" in requested_groups
    want_vocal_stem = "vocal" in requested_groups

    parsed_sources: Dict[str, ParsedScore] = {}
    sources_ui: Dict[str, Any] = {}

    for src_id in SOURCE_ORDER:
        raw_txt = (abc_inputs.get(src_id) or "").strip()
        if raw_txt:
            sc = parse_abc(raw_txt)
            if sc.sections:
                parsed_sources[src_id] = sc
                sources_ui[src_id] = summarize_score_for_ui(sc, src_id)

    header = _default_header()
    _apply_header_overrides(header, editor_state.get("header"))
    parse_combo = _normalize_parse_combo(header.get("parse_combo"))
    header["parse_combo"] = parse_combo
    parse_parts = _parse_combo_parts(parse_combo)
    is_custom_parse = parse_combo != "all"
    note_merge_mode = _normalize_note_merge_mode(header.get("note_merge_mode"))
    note_merge_chords = _normalize_note_merge_chords(header.get("note_merge_chords"))
    header["note_merge_mode"] = note_merge_mode
    header["note_merge_chords"] = note_merge_chords
    note_merge_active = note_merge_mode != "off"

    lyrics_input_active = bool(editor_state.get("lyrics_input_active", False))
    raw_lyrics_sections = editor_state.get("lyrics_input_sections")
    lyrics_input_sections: List[str] = []
    if isinstance(raw_lyrics_sections, list):
        lyrics_input_sections = [
            str(x).strip() for x in raw_lyrics_sections
            if str(x or "").strip()
        ]

    eff_global_remix_pct = _resolve_global_remix_pct(header, global_remix_pct)
    eff_remix_mode = _resolve_remix_mode(header, remix_mode)
    eff_length_mode = _resolve_length_mode(header, length_mode)
    header["global_remix_pct"] = eff_global_remix_pct
    header["remix_mode"] = eff_remix_mode
    header["length_mode"] = eff_length_mode

    user_presets = load_user_presets()
    eff_audio_hashes = audio_hashes if isinstance(audio_hashes, dict) else (
        editor_state.get("audio_hashes") if isinstance(editor_state.get("audio_hashes"), dict) else {}
    )
    mode_norm = "full" if str(transcription_mode).strip().lower() == "full" else "melody"

    raw_timeline = editor_state.get("timeline")
    timeline_cleared = bool(editor_state.get("timeline_cleared", False))
    has_custom_timeline = _timeline_has_custom_bars(raw_timeline)

    if not parsed_sources and not has_custom_timeline:
        empty_abc = ""
        payload = {
            "sources": {},
            "sources_sig": "",
            "audio_hashes": {},
            "timeline": [],
            "clip_previews": [],
            "header": header,
            "user_presets": user_presets,
            "output_abc": empty_abc if want_main else None,
            "inst_lyrics": "" if want_main else None,
            "instrumental_abc": "" if want_inst_stem else None,
            "chords_abc": "" if want_chords_stem else None,
            "vocal_abc": "" if want_vocal_stem else None,
            "lyrics_input_active": lyrics_input_active,
            "lyrics_input_sections": lyrics_input_sections,
            "plan": build_ace_flash_plan(
                bpm=_resolve_effective_bpm(header, 120),
                meter="4/4",
                key="C",
                duration_sec=0.0,
            ) if want_main else None,
            "stats": {
                "total_bars": 0,
                "duration_sec": 0.0,
                "orig_duration_sec": 0.0,
                "daw_base_duration_sec": 0.0,
                "target_duration_sec": 0.0,
                "length_mode_active": False,
                "vocal_note_count": 0,
                "ins_note_count": 0,
                "chord_count": 0,
                "effective_bpm": _resolve_effective_bpm(header, 120),
                "effective_meter": "4/4",
                "effective_key": "C",
                "effective_unit_denom": 32,
                "transcription_mode": mode_norm,
                "cache_count": get_abc_cache_count(editor_state.get("cache_mode")),
                "validation_ok": False,
                "validation_warnings": [
                    "Connect audio_encoder + audio_abc_main (AUDIO), import MIDI, or use Display ABC from inputs."
                ],
            },
            "playback": {"duration_sec": 0.0, "notes": [], "chords": [], "section_spans": []},
        }
        return empty_abc, payload, [], _resolve_effective_bpm(header, 120), "", ""

    main_score = parsed_sources.get("main") or next(iter(parsed_sources.values()), None)
    if main_score is None:
        main_score = _fallback_score_from_timeline(editor_state)
    orig_main_duration = compute_sections_duration(main_score.sections, main_score.bpm)
    sources_sig = _compute_sources_signature(parsed_sources, eff_audio_hashes)
    prev_sig = str(editor_state.get("sources_sig") or "")
    auto_reset = bool(header.get("auto_reset_on_new_input", True))

    bucket = build_song_bucket(list(parsed_sources.values()))

    auto_append = bool(header.get("auto_append_connected", True))
    raw_blank_clips = (
        [copy.deepcopy(c) for c in raw_timeline if isinstance(c, dict) and c.get("is_blank")]
        if isinstance(raw_timeline, list) else []
    )
    auto_sig_reset = bool(auto_reset and prev_sig and prev_sig != sources_sig)
    if (
        not isinstance(raw_timeline, list)
        or (len(raw_timeline) == 0 and not timeline_cleared)
        or auto_sig_reset
    ):
        # Inputs take priority: (re)populate from audio_abc_* sources, but keep any
        # user BLANK-origin clips (including custom-edited blanks) first.
        timeline = _build_default_timeline(parsed_sources, auto_append)
        if raw_blank_clips and not timeline_cleared:
            timeline = raw_blank_clips + timeline
    else:
        # Preserve the user's existing DAW Timeline exactly as-is (order, BLANK/custom clips,
        # edits) on both previews and node/workflow execution — never reorder BLANK clips
        # ahead of others or append source clips to a non-empty user timeline.
        timeline = copy.deepcopy(raw_timeline)

    # Deliberately deleted/emptied DAW Timeline: do not re-populate it, output an empty arrangement.
    if timeline_cleared and not timeline:
        eff_bpm_empty = _resolve_effective_bpm(header, main_score.bpm)
        payload = {
            "sources": sources_ui,
            "sources_sig": sources_sig,
            "audio_hashes": eff_audio_hashes,
            "timeline": [],
            "clip_previews": [],
            "header": header,
            "user_presets": user_presets,
            "output_abc": "" if want_main else None,
            "inst_lyrics": "" if want_main else None,
            "instrumental_abc": "" if want_inst_stem else None,
            "chords_abc": "" if want_chords_stem else None,
            "vocal_abc": "" if want_vocal_stem else None,
            "lyrics_input_active": lyrics_input_active,
            "lyrics_input_sections": lyrics_input_sections,
            "plan": build_ace_flash_plan(
                bpm=eff_bpm_empty,
                meter=f"{main_score.meter_num}/{main_score.meter_den}",
                key=main_score.key,
                duration_sec=0.0,
            ) if want_main else None,
            "stats": {
                "total_bars": 0,
                "duration_sec": 0.0,
                "orig_duration_sec": orig_main_duration,
                "daw_base_duration_sec": 0.0,
                "target_duration_sec": 0.0,
                "length_mode_active": False,
                "vocal_note_count": 0,
                "ins_note_count": 0,
                "chord_count": 0,
                "effective_bpm": eff_bpm_empty,
                "effective_meter": f"{main_score.meter_num}/{main_score.meter_den}",
                "effective_key": main_score.key,
                "effective_unit_denom": main_score.unit_denom,
                "transcription_mode": mode_norm,
                "cache_count": get_abc_cache_count(editor_state.get("cache_mode")),
                "validation_ok": True,
                "validation_warnings": [
                    "DAW Timeline is empty — add a clip, add a blank clip, or click Reset Timeline."
                ],
            },
            "playback": {"duration_sec": 0.0, "notes": [], "chords": [], "section_spans": []},
        }
        return "", payload, [], eff_bpm_empty, str(header.get("title", "")).strip() or main_score.title, ""

    conform_keys = bool(header.get("conform_append_keys", True))
    base_key = main_score.key

    assembled_sections: List[Section] = []
    valid_timeline: List[Dict[str, Any]] = []

    for c_idx, clip in enumerate(timeline):
        clip_measures = _resolve_clip_measures(
            clip=clip,
            c_idx=c_idx,
            parsed_sources=parsed_sources,
            base_key=base_key,
            base_bpm=main_score.bpm,
            conform_keys=conform_keys,
            global_remix_pct=eff_global_remix_pct,
            remix_mode=eff_remix_mode,
            bucket=bucket,
            seed=seed,
        )
        if not clip_measures:
            continue

        valid_timeline.append(clip)
        label = str(clip.get("label") or "section").strip().lower()
        assembled_sections.append(Section(label=label, measures=clip_measures))

    if not assembled_sections and not timeline_cleared:
        timeline = _build_default_timeline(parsed_sources, auto_append)
        valid_timeline = timeline
        for src_id in (SOURCE_ORDER if auto_append else ("main",)):
            sc = parsed_sources.get(src_id)
            if sc:
                for sec in sc.sections:
                    assembled_sections.append(copy.deepcopy(sec))

    # Global Key Override & Global Transpose
    key_override = str(header.get("key", "keep"))
    global_transpose = int(header.get("transpose_semitones", 0) or 0)
    if key_override != "keep" and key_override in KEY_DEFS:
        norm_target = normalize_key_name(key_override)
        for sec in assembled_sections:
            sec.measures = [
                transpose_measure(m, semitone_delta_between_keys(m.key, norm_target), target_key=norm_target)
                for m in sec.measures
            ]
    if global_transpose != 0:
        for sec in assembled_sections:
            sec.measures = [transpose_measure(m, global_transpose) for m in sec.measures]

    # Global Meter Override (Rebar)
    meter_override = str(header.get("meter", "keep"))
    if meter_override != "keep" and "/" in meter_override:
        try:
            t_num_s, t_den_s = meter_override.split("/", 1)
            t_num, t_den = max(1, int(t_num_s)), max(1, int(t_den_s))
            for sec in assembled_sections:
                sec.measures = rebar_measures(sec.measures, t_num, t_den)
        except ValueError:
            pass

    # Snapshot the arranged sections before main voice-mode/lock transformations so
    # the component/stem sections can be built independently of them.
    need_component_base = (
        want_inst_stem
        or want_chords_stem
        or want_vocal_stem
        or (want_main and (is_custom_parse or note_merge_active))
    )
    stem_base_snapshot = copy.deepcopy(assembled_sections) if need_component_base else None

    eff_voice_mode, neutralize_labels, explicit_z_vocal, is_inst_mode = _effective_voice_settings(header)

    emit_chords = True
    for sec in assembled_sections:
        sec.measures, emit_chords = apply_voice_mode(sec.measures, eff_voice_mode)

    clip_previews = [
        build_clip_pianoroll_preview(assembled_sections[i])
        for i in range(min(len(valid_timeline), len(assembled_sections)))
    ]

    tune_idx = int(header.get("tune_index", main_score.tune_index or 1))
    title = str(header.get("title", "")).strip() or main_score.title

    # Resolve configured BPM BEFORE computing DAW base duration so BPM overrides
    # and multipliers are accurately reflected in length_mode and UI stats.
    eff_bpm = _resolve_effective_bpm(header, main_score.bpm)
    daw_base_duration = compute_sections_duration(assembled_sections, eff_bpm)

    parsed_target_s, has_explicit_target = _resolve_target_duration_spec(
        header,
        daw_base_duration,
        fallback_target_str=target_duration,
    )
    auto_ext_remix = int(header.get("auto_extend_remix_pct", 20) or 0)

    # Ending safety: explicit ending style wins; else an existing trailing % outro
    # clip is left as-is (with a guaranteed silent tail); otherwise automatically
    # append an ABC Fade Out ending (+ 2 silent tail bars) so songs never end abruptly.
    explicit_ending_style = _normalize_ending_style(header.get("ending_style"), "none")
    ending_picker = _normalize_ending_style(header.get("ending_picker"), "flourish")
    if ending_picker == "none":
        ending_picker = "flourish"
    last_sec_is_outro = bool(assembled_sections) and "outro" in (assembled_sections[-1].label or "").lower()
    auto_ending_applied = False
    if explicit_ending_style != "none":
        ending_style = explicit_ending_style
    elif (not auto_safe_ending) or last_sec_is_outro or not _sections_have_music(assembled_sections):
        ending_style = "none"
    else:
        ending_style = "fade_out"
        auto_ending_applied = True

    do_fit_bars = False
    do_scale_bpm = False
    eff_target_s = daw_base_duration
    body_target_s: Optional[float] = None
    length_mode_active = False

    if eff_length_mode in (
        "[Original] Auto-Extend Bars to abc_main",
        "[Original] Auto-Scale BPM to abc_main",
        "[Exact] Extend + Fine-Tune BPM → Original abc_main",
    ):
        length_mode_active = True
        eff_target_s = orig_main_duration
        do_fit_bars = eff_length_mode in (
            "[Original] Auto-Extend Bars to abc_main",
            "[Exact] Extend + Fine-Tune BPM → Original abc_main",
        )
        do_scale_bpm = eff_length_mode in (
            "[Original] Auto-Scale BPM to abc_main",
            "[Exact] Extend + Fine-Tune BPM → Original abc_main",
        )
    elif eff_length_mode in (
        "[Extended] Auto-Extend Bars to Target / DAW",
        "[Extended] Auto-Scale BPM to Target / DAW",
        "[Exact] Extend + Fine-Tune BPM → Extended DAW / Target",
    ):
        length_mode_active = True
        eff_target_s = parsed_target_s if (has_explicit_target and parsed_target_s is not None) else daw_base_duration
        if has_explicit_target and parsed_target_s is not None:
            do_fit_bars = eff_length_mode in (
                "[Extended] Auto-Extend Bars to Target / DAW",
                "[Exact] Extend + Fine-Tune BPM → Extended DAW / Target",
            )
            do_scale_bpm = eff_length_mode in (
                "[Extended] Auto-Scale BPM to Target / DAW",
                "[Exact] Extend + Fine-Tune BPM → Extended DAW / Target",
            )

    if do_fit_bars and eff_target_s > 0 and assembled_sections:
        reserve_s = estimate_ending_duration(assembled_sections, ending_style, eff_bpm)
        body_target_s = max(1.0, eff_target_s - reserve_s)
        assembled_sections = extend_sections_to_duration(
            assembled_sections,
            target_sec=body_target_s,
            bpm=eff_bpm,
            bucket=bucket,
            remix_mode=eff_remix_mode,
            extension_remix_pct=auto_ext_remix,
            seed=int(seed),
            allow_trim=True,
        )
        for sec in assembled_sections:
            sec.measures, emit_chords = apply_voice_mode(sec.measures, eff_voice_mode)

    if ending_style != "none" and assembled_sections:
        assembled_sections = apply_ending_style(
            assembled_sections,
            ending_style=ending_style,
            is_instrumental=is_inst_mode,
            emit_chords=emit_chords,
        )
    if auto_safe_ending and assembled_sections:
        assembled_sections = ensure_trailing_empty_bars(assembled_sections, 2)

    # Component/stem sections built from the pre-voice-mode snapshot so pure
    # Ins / Chords / Vocal outputs & custom Parse Mode combos stay independent.
    component_section_cache: Dict[Tuple[str, ...], List[Section]] = {}

    def _component_sections(parts: Tuple[str, ...]) -> List[Section]:
        key = tuple(parts)
        if key in component_section_cache:
            return component_section_cache[key]
        secs = _filter_sections_components(copy.deepcopy(stem_base_snapshot or []), key)
        if do_fit_bars and eff_target_s > 0 and body_target_s is not None and secs:
            secs = extend_sections_to_duration(
                secs,
                target_sec=body_target_s,
                bpm=eff_bpm,
                bucket=bucket,
                remix_mode=eff_remix_mode,
                extension_remix_pct=auto_ext_remix,
                seed=int(seed),
                allow_trim=True,
            )
        secs = _filter_sections_components(secs, key, in_place=True)
        if ending_style != "none" and secs:
            secs = apply_ending_style(
                secs,
                ending_style=ending_style,
                is_instrumental=("vocal" not in key),
                emit_chords=("chords" in key),
            )
        if auto_safe_ending:
            secs = ensure_trailing_empty_bars(secs, 2)
        secs = _filter_sections_components(secs, key, in_place=True)
        component_section_cache[key] = secs
        return secs

    stem_sections: Dict[str, List[Section]] = {}
    if stem_base_snapshot is not None:
        if want_inst_stem:
            inst_sections = copy.deepcopy(_component_sections(("ins",)))
            for sec in inst_sections:
                sec.label = neutralize_section_label(sec.label)
            stem_sections["instrumental"] = inst_sections
        if want_chords_stem:
            chords_sections = copy.deepcopy(_component_sections(("chords",)))
            for sec in chords_sections:
                sec.label = neutralize_section_label(sec.label)
            stem_sections["chords"] = chords_sections
        if want_vocal_stem:
            vocal_sections = copy.deepcopy(_component_sections(("vocal",)))
            stem_sections["vocal"] = vocal_sections

    # Note Merging (exclusive, main abc only) overrides Parse Mode / title-bar presets / Voice Mode.
    if want_main and note_merge_active:
        full_sections = _component_sections(("ins", "chords", "vocal"))
        assembled_sections = _apply_note_merge_sections(
            full_sections,
            mode=note_merge_mode,
            chords_mode=note_merge_chords,
        )
        emit_chords = note_merge_chords != "remove"
        is_inst_mode = note_merge_mode in ("vocal_to_ins_takeover", "vocal_to_ins_fill")
        neutralize_labels = bool(header.get("neutralize_vocal_labels", False))
        explicit_z_vocal = bool(header.get("explicit_z_rests_in_vocal", False))
        clip_previews = [
            build_clip_pianoroll_preview(assembled_sections[i])
            for i in range(min(len(valid_timeline), len(assembled_sections)))
        ]
    # Custom Parse Mode combos override Voice Mode for main abc; the standard
    # "all" combo keeps the exact legacy voice-mode behavior.
    elif want_main and is_custom_parse:
        custom_parts = tuple(p for p in ("ins", "chords", "vocal") if p in parse_parts)
        assembled_sections = copy.deepcopy(_component_sections(custom_parts))
        is_inst_mode = "vocal" not in custom_parts
        emit_chords = "chords" in custom_parts
        if "vocal" not in custom_parts:
            neutralize_labels = True
            explicit_z_vocal = True
        elif parse_combo == "vocal":
            neutralize_labels = False
            explicit_z_vocal = bool(header.get("explicit_z_rests_in_vocal", False))
        else:
            neutralize_labels = bool(header.get("neutralize_vocal_labels", False))
            explicit_z_vocal = bool(header.get("explicit_z_rests_in_vocal", False))
        clip_previews = [
            build_clip_pianoroll_preview(assembled_sections[i])
            for i in range(min(len(valid_timeline), len(assembled_sections)))
        ]

    if do_scale_bpm and eff_target_s > 0 and assembled_sections:
        cur_dur_s = compute_sections_duration(assembled_sections, eff_bpm)
        if cur_dur_s > 0:
            scaled_bpm = int(round(eff_bpm * (cur_dur_s / eff_target_s)))
            eff_bpm = max(30, min(280, scaled_bpm))

    if neutralize_labels:
        for sec in assembled_sections:
            sec.label = neutralize_section_label(sec.label)

    unit_setting = str(header.get("unit_length", "auto"))

    def _resolve_unit_denom(secs: List[Section]) -> int:
        if unit_setting == "keep":
            return main_score.unit_denom
        if unit_setting in ("16", "32", "64"):
            return int(unit_setting)
        return choose_auto_unit_denom(secs, fallback=main_score.unit_denom)

    eff_unit_denom = _resolve_unit_denom(assembled_sections)

    output_abc = ""
    inst_lyrics = ""
    ok, warnings = True, []
    if want_main:
        output_abc = serialize_score(
            assembled_sections,
            tune_index=tune_idx,
            title=title,
            unit_denom=eff_unit_denom,
            bpm=eff_bpm,
            emit_chords=emit_chords,
            explicit_z_vocal=explicit_z_vocal,
        )
        if lyrics_input_active:
            inst_lyrics = "\n\n".join(f"[{sec}]" for sec in lyrics_input_sections)
        else:
            inst_lyrics = build_synced_lyrics(assembled_sections, is_instrumental=is_inst_mode)
        ok, warnings = validate_abc_dialect(output_abc)

    instrumental_abc = ""
    if want_inst_stem:
        inst_secs = stem_sections.get("instrumental", [])
        inst_unit_denom = _resolve_unit_denom(inst_secs)
        instrumental_abc = serialize_score(
            inst_secs,
            tune_index=tune_idx,
            title=title,
            unit_denom=inst_unit_denom,
            bpm=eff_bpm,
            emit_chords=False,
            explicit_z_vocal=True,
        )

    chords_abc = ""
    if want_chords_stem:
        chords_secs = stem_sections.get("chords", [])
        chords_unit_denom = _resolve_unit_denom(chords_secs)
        chords_abc = serialize_score(
            chords_secs,
            tune_index=tune_idx,
            title=title,
            unit_denom=chords_unit_denom,
            bpm=eff_bpm,
            emit_chords=True,
            explicit_z_vocal=True,
        )

    vocal_abc = ""
    if want_vocal_stem:
        vocal_secs = stem_sections.get("vocal", [])
        vocal_unit_denom = _resolve_unit_denom(vocal_secs)
        vocal_abc = serialize_score(
            vocal_secs,
            tune_index=tune_idx,
            title=title,
            unit_denom=vocal_unit_denom,
            bpm=eff_bpm,
            emit_chords=False,
            explicit_z_vocal=bool(header.get("explicit_z_rests_in_vocal", False)),
        )

    playback = extract_playback_data(assembled_sections, eff_bpm)
    total_bars = sum(len(s.measures) for s in assembled_sections)
    vocal_note_count = sum(len(m.vocal_notes) for s in assembled_sections for m in s.measures)
    ins_note_count = sum(len(m.ins_notes) for s in assembled_sections for m in s.measures)
    chord_count = sum(len(m.chords) for s in assembled_sections for m in s.measures)
    first_m = assembled_sections[0].measures[0] if (assembled_sections and assembled_sections[0].measures) else None

    stats: Dict[str, Any] = {
        "total_bars": total_bars,
        "duration_sec": playback["duration_sec"],
        "orig_duration_sec": orig_main_duration,
        "daw_base_duration_sec": daw_base_duration,
        "target_duration_sec": round(eff_target_s, 2),
        "length_mode_active": length_mode_active,
        "vocal_note_count": vocal_note_count,
        "ins_note_count": ins_note_count,
        "chord_count": chord_count,
        "parse_combo": parse_combo,
        "note_merge_mode": note_merge_mode,
        "note_merge_chords": note_merge_chords,
        "ending_style_applied": ending_style,
        "auto_safe_ending": auto_ending_applied,
        "inst_lock_active": parse_combo == "ins",
        "chords_lock_active": parse_combo == "chords",
        "vocal_lock_active": parse_combo == "vocal",
        "effective_bpm": eff_bpm,
        "effective_meter": f"{first_m.meter_num}/{first_m.meter_den}" if first_m else "4/4",
        "effective_key": first_m.key if first_m else main_score.key,
        "effective_unit_denom": eff_unit_denom,
        "transcription_mode": mode_norm,
        "cache_count": get_abc_cache_count(editor_state.get("cache_mode")),
    }
    if want_main:
        stats["validation_ok"] = ok
        stats["validation_warnings"] = warnings

    ace_plan = build_ace_flash_plan(
        bpm=eff_bpm,
        meter=stats["effective_meter"],
        key=stats["effective_key"],
        duration_sec=stats["duration_sec"],
    ) if want_main else ""

    payload = {
        "sources": sources_ui,
        "sources_sig": sources_sig,
        "audio_hashes": eff_audio_hashes,
        "timeline": valid_timeline,
        "clip_previews": clip_previews,
        "header": header,
        "user_presets": user_presets,
        "output_abc": output_abc if want_main else None,
        "inst_lyrics": inst_lyrics if want_main else None,
        "instrumental_abc": instrumental_abc if want_inst_stem else None,
        "chords_abc": chords_abc if want_chords_stem else None,
        "vocal_abc": vocal_abc if want_vocal_stem else None,
        "plan": ace_plan if want_main else None,
        "lyrics_input_active": lyrics_input_active,
        "lyrics_input_sections": lyrics_input_sections,
        "stats": stats,
        "playback": playback,
    }
    return output_abc, payload, assembled_sections, eff_bpm, title, inst_lyrics


def _extract_body_remix_pct(body: Dict[str, Any], editor_state: Dict[str, Any]) -> int:
    header_raw = editor_state.get("header") if isinstance(editor_state.get("header"), dict) else {}
    if body.get("global_remix_pct") is not None:
        try:
            return max(0, min(100, int(round(float(body.get("global_remix_pct"))))))
        except (TypeError, ValueError):
            pass
    return _resolve_global_remix_pct(header_raw, 0)


def _extract_body_remix_mode(body: Dict[str, Any], editor_state: Dict[str, Any]) -> str:
    header_raw = editor_state.get("header") if isinstance(editor_state.get("header"), dict) else {}
    return _resolve_remix_mode(header_raw, body.get("remix_mode"))


def _extract_body_length_mode(body: Dict[str, Any], editor_state: Dict[str, Any]) -> str:
    header_raw = editor_state.get("header") if isinstance(editor_state.get("header"), dict) else {}
    return _resolve_length_mode(header_raw, body.get("length_mode"))


def _extract_body_transcription_mode(body: Dict[str, Any]) -> str:
    return str(
        body.get("abc_input_transcription_mode")
        or body.get("ABC_transcription_mode")
        or body.get("transcription_mode")
        or "melody"
    )


if HAS_COMFY_SERVER:
    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/preview")
    async def preview_abc_editor(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)

        editor_state = body.get("editor_state") or {}
        audio_hashes = body.get("audio_hashes")
        if not isinstance(audio_hashes, dict):
            audio_hashes = editor_state.get("audio_hashes") if isinstance(editor_state.get("audio_hashes"), dict) else {}

        output_abc, payload, _, _, _, _ = process_abc_arrangement(
            abc_inputs=body.get("abc_inputs") or {},
            editor_state=editor_state,
            seed=int(body.get("seed", 42)),
            global_remix_pct=_extract_body_remix_pct(body, editor_state),
            remix_mode=_extract_body_remix_mode(body, editor_state),
            length_mode=_extract_body_length_mode(body, editor_state),
            target_duration=body.get("target_duration"),
            transcription_mode=_extract_body_transcription_mode(body),
            audio_hashes=audio_hashes,
        )
        return web.json_response({"output_abc": output_abc, "payload": payload})

    @PromptServer.instance.routes.get("/sheetsage2_abc_editor/cache_status")
    async def get_cache_status_route(request: web.Request) -> web.Response:
        mode_raw = request.rel_url.query.get("mode")
        mode = _normalize_cache_mode(mode_raw) if mode_raw else None
        return web.json_response({
            "count": get_abc_cache_count(mode),
            "file": os.path.basename(_ABC_CACHE_FILE),
            "mode": mode or "all",
        })

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/clear_cache")
    async def clear_cache_route(request: web.Request) -> web.Response:
        cnt = clear_abc_cache()
        return web.json_response({"count": cnt, "cleared": True})

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/validate_abc")
    async def validate_abc_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            abc_text = str(body.get("abc_text") or "").strip()
            if not abc_text:
                return web.json_response({"valid": False, "error": "ABC text is empty."}, status=400)
            header_fields = set()
            for raw_line in abc_text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
                ln = raw_line.strip()
                if len(ln) >= 2 and ln[1] == ":" and ln[0].isalpha():
                    header_fields.add(ln[0].upper())
            missing_fields = [k for k in ("X", "M", "L", "K") if k not in header_fields]
            if missing_fields:
                return web.json_response(
                    {
                        "valid": False,
                        "error": "Missing required ABC header field(s): "
                        + ", ".join(f"{k}:" for k in missing_fields),
                    },
                    status=400,
                )
            if "|" not in abc_text:
                return web.json_response(
                    {"valid": False, "error": "No bar lines ('|') found in the ABC body."},
                    status=400,
                )
            parsed = parse_abc(abc_text)
            if not parsed.sections or not any(len(sec.measures) > 0 for sec in parsed.sections):
                return web.json_response(
                    {"valid": False, "error": "No musical sections could be parsed from this ABC."},
                    status=400,
                )
            ok, warnings = validate_abc_dialect(abc_text)
            if not ok:
                joined = "; ".join(warnings[:3]) if warnings else "validation failed"
                return web.json_response(
                    {"valid": False, "error": f"ABC validation failed: {joined}", "warnings": warnings},
                    status=400,
                )
            bars = sum(len(sec.measures) for sec in parsed.sections)
            return web.json_response({
                "valid": True,
                "warnings": warnings,
                "sections": len(parsed.sections),
                "bars": bars,
                "title": parsed.title,
                "bpm": parsed.bpm,
                "key": parsed.key,
            })
        except Exception as exc:
            return web.json_response({"valid": False, "error": f"Invalid ABC: {exc}"}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/parse_clip_abc")
    async def parse_clip_abc_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)
        try:
            abc_text = str(body.get("abc_text") or "")
            clip_mode = bool(body.get("clip_mode", True))
            result = analyze_abc_import(abc_text, clip_mode=clip_mode)
            if not result.get("valid", True):
                return web.json_response(result, status=400)
            return web.json_response(result)
        except Exception as exc:
            return web.json_response({"error": f"Could not analyze ABC: {exc}"}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/normalize_abc_import")
    async def normalize_abc_import_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)
        try:
            abc_text = str(body.get("abc_text") or "")
            clip_mode = bool(body.get("clip_mode", True))
            result = normalize_abc_import(abc_text, clip_mode=clip_mode)
            if not result.get("valid", True):
                return web.json_response(result, status=400)
            return web.json_response(result)
        except Exception as exc:
            return web.json_response({"error": f"Could not normalize ABC: {exc}"}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/split_abc_sections")
    async def split_abc_sections_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)
        try:
            abc_text = str(body.get("abc_text") or "").strip()
            if not abc_text:
                return web.json_response({"error": "ABC text is empty."}, status=400)
            labels = body.get("labels") if isinstance(body.get("labels"), list) else []
            split_abc = split_abc_into_sections(abc_text, labels)
            parsed = parse_abc(split_abc)
            ok, warnings = validate_abc_dialect(split_abc)
            if not ok:
                joined = "; ".join(warnings[:3]) if warnings else "validation failed"
                return web.json_response({"error": f"Auto-split produced invalid ABC: {joined}"}, status=400)
            return web.json_response({
                "abc_text": split_abc,
                "labels": [sec.label for sec in parsed.sections],
                "sections": len(parsed.sections),
                "bars": sum(len(sec.measures) for sec in parsed.sections),
                "warnings": warnings,
            })
        except Exception as exc:
            return web.json_response({"error": f"Could not split ABC sections: {exc}"}, status=400)

    @PromptServer.instance.routes.get("/sheetsage2_abc_editor/chord_presets")
    async def get_chord_presets_route(request: web.Request) -> web.Response:
        return web.json_response({"user_presets": load_user_presets()})

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/chord_presets/save")
    async def save_chord_preset_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            presets = save_user_preset(str(body.get("name") or ""), body.get("chords") or [])
            return web.json_response({"user_presets": presets})
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/chord_presets/delete")
    async def delete_chord_preset_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            presets = delete_user_preset(str(body.get("preset_id") or ""))
            return web.json_response({"user_presets": presets})
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/chord_presets/import")
    async def import_chord_presets_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            presets = import_user_presets_dict(body.get("presets") or {}, replace=bool(body.get("replace", False)))
            return web.json_response({"user_presets": presets})
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/detect_bar_chords")
    async def detect_bar_chords_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            bar_dict = body.get("bar") or {}
            key = str(body.get("key") or "C")
            return web.json_response({
                "suggestions": detect_chords_from_bar(bar_dict, key=key, top_k=4),
                "palette": get_diatonic_palette(key),
            })
        except Exception as exc:
            return web.json_response({"error": str(exc)}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/merge_clips")
    async def merge_clips_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)

        abc_inputs = body.get("abc_inputs") or {}
        editor_state = body.get("editor_state") or {}
        clip_indices = [int(i) for i in (body.get("clip_indices") or [])]
        seed = int(body.get("seed", 42))
        global_remix_pct = _extract_body_remix_pct(body, editor_state)
        remix_mode = _extract_body_remix_mode(body, editor_state)

        timeline = editor_state.get("timeline") or []
        valid_indices = [i for i in clip_indices if 0 <= i < len(timeline)]
        if len(valid_indices) < 2:
            return web.json_response({"error": "Need at least 2 valid clips to merge."}, status=400)

        clips = [timeline[i] for i in valid_indices]
        first_clip = clips[0]

        all_pure_segments = all(not (isinstance(c.get("custom_bars"), list) and len(c["custom_bars"]) > 0) for c in clips)
        transform_sigs = {
            (
                int(c.get("remix_pct", -1)),
                bool(c.get("mirror", False)),
                int(c.get("transpose", 0) or 0),
                str(c.get("chord_preset") or "none"),
                str(c.get("custom_chords") or ""),
            )
            for c in clips
        }

        if all_pure_segments and len(transform_sigs) == 1:
            combined_segs: List[Dict[str, Any]] = []
            for c in clips:
                combined_segs.extend(copy.deepcopy(_extract_clip_segments(c)))
            merged_clip = copy.deepcopy(first_clip)
            merged_clip["segments"] = combined_segs
            merged_clip["selected"] = False
            merged_clip["sel_order"] = 0
            return web.json_response({"merged_clip": merged_clip, "baked": False})

        parsed_sources: Dict[str, ParsedScore] = {}
        for src_id in SOURCE_ORDER:
            raw_txt = (abc_inputs.get(src_id) or "").strip()
            if raw_txt:
                sc = parse_abc(raw_txt)
                if sc.sections:
                    parsed_sources[src_id] = sc

        if not parsed_sources:
            combined_bars: List[Dict[str, Any]] = []
            for c in clips:
                combined_bars.extend(copy.deepcopy(c.get("custom_bars") or []))
            merged_clip = copy.deepcopy(first_clip)
            merged_clip["custom_bars"] = combined_bars
            merged_clip["remix_pct"] = 0
            merged_clip["mirror"] = False
            merged_clip["transpose"] = 0
            merged_clip["chord_preset"] = "none"
            merged_clip["custom_chords"] = ""
            merged_clip["selected"] = False
            merged_clip["sel_order"] = 0
            return web.json_response({"merged_clip": merged_clip, "baked": True})

        main_score = parsed_sources.get("main") or next(iter(parsed_sources.values()))
        header = _default_header()
        _apply_header_overrides(header, editor_state.get("header"))
        bucket = build_song_bucket(list(parsed_sources.values()))
        conform_keys = bool(header.get("conform_append_keys", True))

        merged_measures: List[Measure] = []
        for idx in valid_indices:
            resolved = _resolve_clip_measures(
                clip=timeline[idx],
                c_idx=idx,
                parsed_sources=parsed_sources,
                base_key=main_score.key,
                base_bpm=main_score.bpm,
                conform_keys=conform_keys,
                global_remix_pct=global_remix_pct,
                remix_mode=remix_mode,
                bucket=bucket,
                seed=seed,
            )
            merged_measures.extend(resolved)

        merged_clip = {
            "id": first_clip.get("id", "clip_merged"),
            "label": first_clip.get("label", "section"),
            "selected": False,
            "sel_order": 0,
            "remix_pct": 0,
            "mirror": False,
            "transpose": 0,
            "chord_preset": "none",
            "custom_chords": "",
            "custom_bars": measures_to_json_bars(merged_measures, bpm_fallback=main_score.bpm),
        }
        return web.json_response({"merged_clip": merged_clip, "baked": True})

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/export_midi")
    async def export_midi_editor(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)

        editor_state = body.get("editor_state") or {}
        _, _, sections, eff_bpm, title, _ = process_abc_arrangement(
            abc_inputs=body.get("abc_inputs") or {},
            editor_state=editor_state,
            seed=int(body.get("seed", 42)),
            global_remix_pct=_extract_body_remix_pct(body, editor_state),
            remix_mode=_extract_body_remix_mode(body, editor_state),
            length_mode=_extract_body_length_mode(body, editor_state),
            target_duration=body.get("target_duration"),
            transcription_mode=_extract_body_transcription_mode(body),
            audio_hashes=body.get("audio_hashes") if isinstance(body.get("audio_hashes"), dict) else None,
        )
        midi_bytes = export_sections_to_midi_bytes(sections, bpm=eff_bpm, title=title)
        safe_name = (title or "sheetsage2_arrangement").replace('"', "").replace(" ", "_")
        return web.Response(
            body=midi_bytes,
            content_type="audio/midi",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.mid"'},
        )

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/export_clip_midi")
    async def export_clip_midi_editor(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)
        try:
            bars_raw = body.get("bars") or []
            if not isinstance(bars_raw, list) or not bars_raw:
                return web.json_response({"error": "No clip bars received for MIDI export."}, status=400)
            bpm = max(20, min(360, int(body.get("bpm") or 120)))
            key = str(body.get("key") or "C")
            title = str(body.get("title") or "clip").strip() or "clip"
            measures = json_bars_to_measures(bars_raw, fallback_key=key, fallback_bpm=bpm)
            if not measures:
                return web.json_response({"error": "Clip bars could not be converted to MIDI measures."}, status=400)
            midi_bytes = export_sections_to_midi_bytes(
                [Section(label=title, measures=measures)],
                bpm=bpm,
                title=title,
            )
            safe_name = title.replace('"', "").replace(" ", "_") or "clip"
            return web.Response(
                body=midi_bytes,
                content_type="audio/midi",
                headers={"Content-Disposition": f'attachment; filename="{safe_name}.mid"'},
            )
        except Exception as exc:
            return web.json_response({"error": f"Failed to export clip MIDI: {exc}"}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/inspect_midi")
    async def inspect_midi_editor(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            midi_b64 = str(body.get("midi_b64") or "")
            if not midi_b64:
                return web.json_response({"error": "No MIDI file data received."}, status=400)
            filename = str(body.get("filename") or "Imported MIDI").rsplit(".", 1)[0]
            midi_bytes = base64.b64decode(midi_b64)
            info = inspect_midi_bytes(midi_bytes)
            tracks = info.get("tracks") or []
            if not tracks or not any(int(t.get("note_count") or 0) > 0 for t in tracks):
                return web.json_response({"error": "No melodic instrument tracks with notes found in this MIDI."}, status=400)
            info["fallback_title"] = filename
            return web.json_response(info)
        except Exception as exc:
            return web.json_response({"error": f"Failed to inspect MIDI: {exc}"}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/import_midi")
    async def import_midi_editor(request: web.Request) -> web.Response:
        try:
            body = await request.json()
            midi_b64 = str(body.get("midi_b64") or "")
            filename = str(body.get("filename") or "Imported MIDI").rsplit(".", 1)[0]
            midi_bytes = base64.b64decode(midi_b64)
            options = body.get("options") if isinstance(body.get("options"), dict) else None
            score = midi_bytes_to_score(midi_bytes, title_fallback=filename, options=options)
            if options and options.get("single_section") and score.sections:
                all_measures = [m for sec in score.sections for m in sec.measures]
                score.sections = [Section(label="clip", measures=all_measures)]
            abc_text = serialize_score(
                score.sections,
                tune_index=1,
                title=score.title,
                unit_denom=score.unit_denom,
                bpm=score.bpm,
                emit_chords=True,
            )
            return web.json_response({
                "abc_text": abc_text,
                "title": score.title,
                "bpm": score.bpm,
                "key": score.key,
                "sections": len(score.sections),
                "bars": sum(len(s.measures) for s in score.sections),
            })
        except Exception as exc:
            return web.json_response({"error": f"Failed to import MIDI: {exc}"}, status=400)

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/generate_ending_clip")
    async def generate_ending_clip(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)

        ending_style = _normalize_ending_style(body.get("ending_style"), "flourish")
        if ending_style == "none":
            ending_style = "flourish"

        editor_state = body.get("editor_state") or {}
        header = _default_header()
        _apply_header_overrides(header, editor_state.get("header"))
        header["ending_style"] = "none"

        temp_state = dict(editor_state)
        temp_state["header"] = header

        _, _, sections, eff_bpm, _, _ = process_abc_arrangement(
            abc_inputs=body.get("abc_inputs") or {},
            editor_state=temp_state,
            seed=int(body.get("seed", 42)),
            global_remix_pct=_extract_body_remix_pct(body, editor_state),
            remix_mode=_extract_body_remix_mode(body, editor_state),
            length_mode="Natural DAW Timeline (Off)",
            target_duration="auto",
            transcription_mode=_extract_body_transcription_mode(body),
            audio_hashes=body.get("audio_hashes") if isinstance(body.get("audio_hashes"), dict) else None,
            auto_safe_ending=False,
        )
        if not sections:
            # Fresh node / blank DAW: synthesize a neutral reference bar from header settings
            # (or defaults) so an ending clip can still be generated standalone.
            m_num, m_den = 4, 4
            meter_str = str(header.get("meter") or "keep")
            if "/" in meter_str:
                try:
                    mn_s, md_s = meter_str.split("/", 1)
                    m_num = max(1, int(mn_s))
                    m_den = max(1, int(md_s))
                except ValueError:
                    pass
            key_raw = str(header.get("key") or "keep")
            ref_key = normalize_key_name(key_raw) if key_raw in KEY_DEFS and key_raw != "keep" else "C"
            ref_bpm = _resolve_effective_bpm(header, 120)
            sections = [
                Section(
                    label="main",
                    measures=[Measure(meter_num=m_num, meter_den=m_den, key=ref_key, bpm=ref_bpm)],
                )
            ]

        ending_parse_combo = _normalize_parse_combo(header.get("parse_combo"))
        ending_note_merge_mode = _normalize_note_merge_mode(header.get("note_merge_mode"))
        ending_note_merge_chords = _normalize_note_merge_chords(header.get("note_merge_chords"))
        ending_parts: Tuple[str, ...] = ()
        if ending_note_merge_mode != "off":
            is_inst_mode = ending_note_merge_mode in ("vocal_to_ins_takeover", "vocal_to_ins_fill")
            emit_chords = ending_note_merge_chords != "remove"
        elif ending_parse_combo != "all":
            ending_parts = _parse_combo_parts(ending_parse_combo)
            is_inst_mode = "vocal" not in ending_parts
            emit_chords = "chords" in ending_parts
        else:
            eff_vm, _, _, is_inst_mode = _effective_voice_settings(header)
            emit_chords = eff_vm not in (
                "melody_only",
                "inst_takeover_no_chords",
                "ins_only_no_chords",
                "vocal_only_no_chords",
            )
        bars = generate_ending_bars(
            sections,
            ending_style=ending_style,
            is_instrumental=is_inst_mode,
            emit_chords=emit_chords,
        )
        if ending_note_merge_mode != "off" and bars:
            merged_ending = _apply_note_merge_sections(
                [Section(label="outro", measures=bars)],
                ending_note_merge_mode,
                ending_note_merge_chords,
            )
            bars = merged_ending[0].measures if merged_ending else []
        elif ending_parse_combo != "all" and bars:
            filtered_ending = _filter_sections_components(
                [Section(label="outro", measures=bars)],
                ending_parts,
            )
            bars = filtered_ending[0].measures if filtered_ending else []
        return web.json_response({
            "label": "outro",
            "bars": measures_to_json_bars(bars, bpm_fallback=eff_bpm),
        })

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/get_clip_bars")
    async def get_clip_bars(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)

        abc_inputs = body.get("abc_inputs") or {}
        editor_state = body.get("editor_state") or {}
        clip_idx = int(body.get("clip_idx", 0))
        seed = int(body.get("seed", 42))
        global_remix_pct = _extract_body_remix_pct(body, editor_state)
        remix_mode = _extract_body_remix_mode(body, editor_state)

        header = _default_header()
        _apply_header_overrides(header, editor_state.get("header"))

        timeline = editor_state.get("timeline") or []
        if clip_idx < 0 or clip_idx >= len(timeline):
            return web.json_response({"bars": [], "bpm": 120, "key": "C"})

        clip = timeline[clip_idx]
        clip_has_custom_bars = isinstance(clip, dict) and isinstance(clip.get("custom_bars"), list) and len(clip.get("custom_bars") or []) > 0

        parsed_sources: Dict[str, ParsedScore] = {}
        for src_id in SOURCE_ORDER:
            raw_txt = (abc_inputs.get(src_id) or "").strip()
            if raw_txt:
                sc = parse_abc(raw_txt)
                if sc.sections:
                    parsed_sources[src_id] = sc

        if not parsed_sources and not clip_has_custom_bars:
            return web.json_response({"bars": [], "bpm": 120, "key": "C"})

        main_score = parsed_sources.get("main") or next(iter(parsed_sources.values()), None)
        if main_score is None:
            main_score = _fallback_score_from_timeline(editor_state)
        bucket = build_song_bucket(list(parsed_sources.values()))
        measures = _resolve_clip_measures(
            clip=clip,
            c_idx=clip_idx,
            parsed_sources=parsed_sources,
            base_key=main_score.key,
            base_bpm=main_score.bpm,
            conform_keys=bool(header.get("conform_append_keys", True)),
            global_remix_pct=global_remix_pct,
            remix_mode=remix_mode,
            bucket=bucket,
            seed=seed,
        )

        key_override = str(header.get("key", "keep"))
        global_transpose = int(header.get("transpose_semitones", 0) or 0)
        if key_override != "keep" and key_override in KEY_DEFS:
            norm_target = normalize_key_name(key_override)
            measures = [
                transpose_measure(m, semitone_delta_between_keys(m.key, norm_target), target_key=norm_target)
                for m in measures
            ]
        if global_transpose != 0:
            measures = [transpose_measure(m, global_transpose) for m in measures]

        eff_bpm = _resolve_effective_bpm(header, main_score.bpm)

        eff_key = measures[0].key if measures else main_score.key
        return web.json_response({
            "bars": measures_to_json_bars(measures, bpm_fallback=eff_bpm),
            "bpm": eff_bpm,
            "key": eff_key,
        })

    @PromptServer.instance.routes.post("/sheetsage2_abc_editor/harmonize_bars")
    async def harmonize_bars(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception as exc:
            return web.json_response({"error": f"Invalid JSON: {exc}"}, status=400)

        raw_bars = body.get("bars") or []
        fallback_key = str(body.get("key") or "C")
        bpm = int(body.get("bpm", 120))
        preset_id = str(body.get("preset_id") or "none")
        custom_chords = str(body.get("custom_chords") or "")
        snap_mode = str(body.get("snap_mode") or "smart")
        voice_target = str(body.get("voice_target") or "both")

        measures = json_bars_to_measures(raw_bars, fallback_key=fallback_key, fallback_bpm=bpm)
        if preset_id != "none":
            measures = apply_chord_preset_to_measures(
                measures,
                preset_id=preset_id,
                custom_chords_str=custom_chords,
                align_melody=(snap_mode != "none"),
                snap_mode=(snap_mode if snap_mode != "none" else "smart"),
            )
        elif snap_mode != "none":
            measures = snap_measures_harmony(measures, snap_mode=snap_mode, voice_target=voice_target)

        return web.json_response({"bars": measures_to_json_bars(measures, bpm_fallback=bpm)})


class SheetSage2ABCEditor:
    @classmethod
    def INPUT_TYPES(cls) -> Dict[str, Any]:
        optional_inputs: Dict[str, Any] = {
            "audio_encoder": ("AUDIO_ENCODER",),
            "audio_abc_main": ("AUDIO",),
            "lyrics": ("STRING", {"forceInput": True, "multiline": True}),
        }
        for i in range(1, 10):
            optional_inputs[f"audio_abc_append_{i}"] = ("AUDIO",)
        # Hidden-in-UI widget maintained by the frontend: comma-separated names of
        # linked output slots so ComfyUI re-executes when output connections change.
        optional_inputs["connected_outputs_key"] = ("STRING", {"default": "", "multiline": False})

        return {
            "required": {
                "seed": ("INT", {"default": 42, "min": 0, "max": 0xFFFFFFFFFFFFFFFF}),
                "abc_input_transcription_mode": (["melody", "full"], {"default": "melody"}),
                "editor_state_json": ("STRING", {"default": "{}", "multiline": False}),
            },
            "optional": optional_inputs,
            "hidden": {
                "unique_id": "UNIQUE_ID",
                "prompt": "PROMPT",
                "dynprompt": "DYNPROMPT",
            },
        }

    RETURN_TYPES = ("STRING", "FLOAT", "INT", "STRING", "STRING", "STRING", "STRING", "STRING", "STRING")
    RETURN_NAMES = (
        "abc",
        "duration",
        "duration_int",
        "inst_lyrics",
        "instrumental_abc",
        "chords_abc",
        "vocal_abc",
        "abc_passthrough",
        "plan",
    )
    FUNCTION = "execute"
    OUTPUT_NODE = True
    CATEGORY = "audio/SheetSage2"

    def execute(
        self,
        seed: int,
        abc_input_transcription_mode: str,
        editor_state_json: str,
        audio_encoder: Optional[Any] = None,
        audio_abc_main: Optional[Any] = None,
        lyrics: Optional[Any] = None,
        audio_abc_append_1: Optional[Any] = None,
        audio_abc_append_2: Optional[Any] = None,
        audio_abc_append_3: Optional[Any] = None,
        audio_abc_append_4: Optional[Any] = None,
        audio_abc_append_5: Optional[Any] = None,
        audio_abc_append_6: Optional[Any] = None,
        audio_abc_append_7: Optional[Any] = None,
        audio_abc_append_8: Optional[Any] = None,
        audio_abc_append_9: Optional[Any] = None,
        connected_outputs_key: Optional[str] = None,
        unique_id: Optional[str] = None,
        prompt: Optional[Any] = None,
        dynprompt: Optional[Any] = None,
    ) -> Dict[str, Any]:
        try:
            editor_state = json.loads(editor_state_json) if editor_state_json else {}
            if not isinstance(editor_state, dict):
                editor_state = {}
        except Exception:
            editor_state = {}

        requested_groups = _detect_requested_outputs(
            unique_id,
            prompt=prompt,
            dynprompt=dynprompt,
            connected_outputs_key=connected_outputs_key,
        )
        want_main = "main" in requested_groups
        want_inst_stem = "instrumental" in requested_groups
        want_chords_stem = "chords" in requested_groups
        want_vocal_stem = "vocal" in requested_groups
        want_passthrough = "passthrough" in requested_groups

        header_raw = editor_state.get("header") if isinstance(editor_state.get("header"), dict) else {}
        eff_global_remix_pct = _resolve_global_remix_pct(header_raw, 0)
        eff_remix_mode = _resolve_remix_mode(header_raw, None)
        eff_length_mode = _resolve_length_mode(header_raw, None)
        cache_mode = _normalize_cache_mode(editor_state.get("cache_mode"))
        transcription_mode = abc_input_transcription_mode

        raw_slots = {
            "main": audio_abc_main,
            "append_1": audio_abc_append_1,
            "append_2": audio_abc_append_2,
            "append_3": audio_abc_append_3,
            "append_4": audio_abc_append_4,
            "append_5": audio_abc_append_5,
            "append_6": audio_abc_append_6,
            "append_7": audio_abc_append_7,
            "append_8": audio_abc_append_8,
            "append_9": audio_abc_append_9,
        }

        wired_inputs: Dict[str, str] = {}
        cache_status: Dict[str, str] = {}
        audio_hashes: Dict[str, str] = {}

        for slot_key in SOURCE_ORDER:
            abc_txt, status, a_hash = _resolve_audio_slot_to_abc(
                slot_key=slot_key,
                raw_in=raw_slots[slot_key],
                audio_encoder=audio_encoder,
                transcription_mode=transcription_mode,
                cache_mode=cache_mode,
            )
            wired_inputs[slot_key] = abc_txt
            cache_status[slot_key] = status
            if a_hash:
                audio_hashes[slot_key] = a_hash

        # Raw SheetSage2 model ABC from audio_abc_main only — before manual overrides,
        # DAW edits, parse modes, locks, note merging or any other processing.
        raw_audio_abc_main = str(wired_inputs.get("main") or "")

        # Custom lyrics input (native multiline Text node): parse/cache bracketed [ ] sections.
        lyrics_text = "" if lyrics is None else str(lyrics)
        lyrics_active = bool(lyrics_text.strip())
        lyrics_sections = _resolve_lyrics_sections(lyrics_text, cache_mode) if lyrics_active else []

        abc_inputs = dict(wired_inputs)
        manual_inputs = editor_state.get("manual_abc_inputs")
        if isinstance(manual_inputs, dict):
            for k in SOURCE_ORDER:
                if not abc_inputs[k].strip() and isinstance(manual_inputs.get(k), str):
                    abc_inputs[k] = manual_inputs[k]

        exec_editor_state = dict(editor_state)
        exec_editor_state["lyrics_input_active"] = lyrics_active
        exec_editor_state["lyrics_input_sections"] = lyrics_sections

        output_abc, payload, _, _, _, inst_lyrics = process_abc_arrangement(
            abc_inputs=abc_inputs,
            editor_state=exec_editor_state,
            seed=seed,
            global_remix_pct=eff_global_remix_pct,
            remix_mode=eff_remix_mode,
            length_mode=eff_length_mode,
            target_duration=None,
            transcription_mode=transcription_mode,
            audio_hashes=audio_hashes,
            for_execution=True,
            requested_outputs=requested_groups,
        )
        payload["execution_sync"] = True
        payload["requested_outputs"] = sorted(requested_groups)
        payload["abc_passthrough"] = raw_audio_abc_main if want_passthrough else None
        payload["lyrics_input_active"] = lyrics_active
        payload["lyrics_input_sections"] = lyrics_sections

        out_abc = output_abc if want_main else ""
        out_inst_lyrics = inst_lyrics if want_main else ""
        out_instrumental_abc = str(payload.get("instrumental_abc") or "") if want_inst_stem else ""
        out_chords_abc = str(payload.get("chords_abc") or "") if want_chords_stem else ""
        out_vocal_abc = str(payload.get("vocal_abc") or "") if want_vocal_stem else ""
        out_abc_passthrough = raw_audio_abc_main if want_passthrough else ""
        out_plan = str(payload.get("plan") or "") if want_main else ""
        out_duration_f = float(payload["stats"]["duration_sec"]) if want_main else 0.0
        out_duration_i = int(math.ceil(out_duration_f)) if want_main else 0

        n_hits = sum(1 for v in cache_status.values() if v == "cache_hit")
        n_transcribed = sum(1 for v in cache_status.values() if v == "transcribed")

        payload["abc_inputs"] = abc_inputs
        payload["wired_abc_inputs"] = wired_inputs
        payload["audio_hashes"] = audio_hashes
        payload["node_id"] = str(unique_id or "")
        payload["stats"]["transcription_cache"] = {
            "mode": "full" if str(transcription_mode).strip().lower() == "full" else "melody",
            "hits": n_hits,
            "transcribed": n_transcribed,
            "total_cached": get_abc_cache_count(cache_mode),
            "cache_mode": cache_mode,
            "slots": cache_status,
        }

        if HAS_COMFY_SERVER and unique_id is not None:
            try:
                PromptServer.instance.send_sync(
                    "sheetsage2_abc_editor.sync",
                    {"node_id": str(unique_id), "payload": payload},
                )
            except Exception:
                pass

        return {
            "ui": {"editor_payload": [payload]},
            "result": (
                out_abc,
                out_duration_f,
                out_duration_i,
                out_inst_lyrics,
                out_instrumental_abc,
                out_chords_abc,
                out_vocal_abc,
                out_abc_passthrough,
                out_plan,
            ),
        }


NODE_CLASS_MAPPINGS = {
    "MusicModel-ABC-REM": SheetSage2ABCEditor,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "MusicModel-ABC-REM": "Music Model ABC Remixer+Editor+Maker",
}