from __future__ import annotations

import copy
import json
import os
import re
from fractions import Fraction
from typing import Dict, List, Optional, Sequence, Tuple

from .abc_theory import (
    CHORD_INTERVALS,
    ChordEvent,
    Measure,
    _align_notes_to_harmony,
    get_key_info,
    get_scale_pcs,
    parse_chord_symbol,
    spell_chord_symbol,
)

USER_PRESETS_FILE = os.path.join(os.path.dirname(__file__), "user_chord_presets.json")

# Format: (major_steps, minor_steps) where each step is (scale_deg_0_to_6, semitone_shift, quality)
CHORD_PRESETS: Dict[str, Tuple[List[Tuple[int, int, str]], List[Tuple[int, int, str]]]] = {
    "pop_anthem": (
        [(0, 0, ""), (4, 0, ""), (5, 0, "m"), (3, 0, "")],
        [(0, 0, "m"), (5, 0, ""), (2, 0, ""), (6, 0, "")],
    ),
    "emotional_ballad": (
        [(5, 0, "m"), (3, 0, ""), (0, 0, ""), (4, 0, "")],
        [(5, 0, ""), (3, 0, "m"), (0, 0, "m"), (4, 0, "m")],
    ),
    "doowop_50s": (
        [(0, 0, ""), (5, 0, "m"), (3, 0, ""), (4, 0, "")],
        [(0, 0, "m"), (5, 0, ""), (3, 0, "m"), (4, 0, "7")],
    ),
    "jazz_251": (
        [(1, 0, "m7"), (4, 0, "7"), (0, 0, "maj7"), (5, 0, "m7")],
        [(1, 0, "m7b5"), (4, 0, "7"), (0, 0, "m7"), (5, 0, "maj7")],
    ),
    "neosoul": (
        [(3, 0, "maj7"), (2, 0, "m7"), (1, 0, "m7"), (0, 0, "maj7")],
        [(3, 0, "m7"), (2, 0, "maj7"), (1, 0, "m7b5"), (0, 0, "m7")],
    ),
    "epic_minor": (
        [(5, 0, "m"), (4, 0, ""), (3, 0, ""), (4, 0, "7")],
        [(0, 0, "m"), (6, 0, ""), (5, 0, ""), (4, 0, "7")],
    ),
    "synthwave": (
        [(5, 0, "m"), (3, 0, ""), (1, 0, "m"), (2, 0, "m")],
        [(0, 0, "m"), (5, 0, ""), (3, 0, "m"), (4, 0, "m")],
    ),
    "lofi_chill": (
        [(1, 0, "m7"), (4, 0, "7sus4"), (0, 0, "maj7"), (5, 0, "m7")],
        [(3, 0, "m7"), (6, 0, "7"), (2, 0, "maj7"), (0, 0, "m7")],
    ),
    "blues_4bar": (
        [(0, 0, "7"), (3, 0, "7"), (0, 0, "7"), (4, 0, "7")],
        [(0, 0, "m7"), (3, 0, "m7"), (0, 0, "m7"), (4, 0, "7")],
    ),
    "pachelbel_canon": (
        [(0, 0, ""), (4, 0, ""), (5, 0, "m"), (2, 0, "m"), (3, 0, ""), (0, 0, ""), (3, 0, ""), (4, 0, "")],
        [(0, 0, "m"), (6, 0, ""), (5, 0, ""), (2, 0, ""), (3, 0, "m"), (0, 0, "m"), (3, 0, "m"), (4, 0, "7")],
    ),
    "anime_royal": (
        [(3, 0, "maj7"), (4, 0, "7"), (2, 0, "m7"), (5, 0, "m7")],
        [(5, 0, "maj7"), (6, 0, "7"), (2, 0, "maj7"), (0, 0, "m7")],
    ),
    "rock_mixolydian": (
        [(0, 0, ""), (6, -1, ""), (3, 0, ""), (0, 0, "")],
        [(0, 0, "m"), (6, 0, ""), (3, 0, ""), (0, 0, "m")],
    ),
    "andalusian": (
        [(5, 0, "m"), (4, 0, ""), (3, 0, ""), (2, 0, "7")],
        [(0, 0, "m"), (6, 0, ""), (5, 0, ""), (4, 0, "7")],
    ),
    "dreamy_pop": (
        [(0, 0, "maj7"), (3, 0, "maj7"), (0, 0, "maj7"), (4, 0, "sus4")],
        [(0, 0, "m7"), (5, 0, "maj7"), (0, 0, "m7"), (4, 0, "7sus4")],
    ),
    "gospel_turnaround": (
        [(0, 0, ""), (2, 0, "7"), (3, 0, ""), (3, 0, "m")],
        [(0, 0, "m"), (2, 0, "7"), (5, 0, "maj7"), (4, 0, "7")],
    ),
    "dark_cinematic": (
        [(0, 0, "m"), (1, -1, ""), (6, -1, ""), (0, 0, "m")],
        [(0, 0, "m"), (1, -1, ""), (6, 0, ""), (0, 0, "m")],
    ),
    "edm_anthem": (
        [(5, 0, "m"), (3, 0, ""), (0, 0, ""), (4, 0, "")],
        [(0, 0, "m"), (5, 0, ""), (2, 0, ""), (6, 0, "")],
    ),
}

_MAJOR_MOODS = [
    ("Home / Stable", ""),
    ("Soft / Moving", "m"),
    ("Gentle / Reflective", "m"),
    ("Warm / Uplifting", ""),
    ("Tension / Pull", "7"),
    ("Emotional / Deep", "m"),
    ("Leading / Tense", "dim"),
]

_MINOR_MOODS = [
    ("Home / Dark", "m"),
    ("Tense / Moody", "m7b5"),
    ("Bright Lift", ""),
    ("Warm / Sad", "m"),
    ("Dominant Pull", "7"),
    ("Hopeful / Epic", ""),
    ("Open / Driving", ""),
]


def load_user_presets() -> Dict[str, Dict]:
    if not os.path.isfile(USER_PRESETS_FILE):
        return {}
    try:
        with open(USER_PRESETS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_user_presets(presets: Dict[str, Dict]) -> None:
    with open(USER_PRESETS_FILE, "w", encoding="utf-8") as f:
        json.dump(presets, f, indent=2, ensure_ascii=False)


def save_user_preset(name: str, chords: Sequence[str]) -> Dict[str, Dict]:
    clean_name = (name or "").strip()[:48]
    if not clean_name:
        clean_name = "My Progression"
    slug = re.sub(r"[^a-z0-9_]+", "_", clean_name.lower()).strip("_") or "custom"
    preset_id = f"user:{slug}"
    clean_chords = [str(c).strip() for c in chords if str(c).strip() and str(c).strip() != "-"]
    if not clean_chords:
        return load_user_presets()
    presets = load_user_presets()
    presets[preset_id] = {"id": preset_id, "name": clean_name, "chords": clean_chords}
    _write_user_presets(presets)
    return presets


def delete_user_preset(preset_id: str) -> Dict[str, Dict]:
    presets = load_user_presets()
    if preset_id in presets:
        del presets[preset_id]
        _write_user_presets(presets)
    return presets


def import_user_presets_dict(incoming: Dict, replace: bool = False) -> Dict[str, Dict]:
    base = {} if replace else load_user_presets()
    if isinstance(incoming, dict):
        for k, v in incoming.items():
            if isinstance(v, dict) and isinstance(v.get("chords"), list) and v["chords"]:
                pid = k if str(k).startswith("user:") else f"user:{k}"
                base[pid] = {
                    "id": pid,
                    "name": str(v.get("name") or pid.replace("user:", "")),
                    "chords": [str(c).strip() for c in v["chords"] if str(c).strip()],
                }
    _write_user_presets(base)
    return base


def get_diatonic_palette(key: str) -> List[Dict]:
    _, is_minor, _, _ = get_key_info(key)
    scale = get_scale_pcs(key)
    moods = _MINOR_MOODS if is_minor else _MAJOR_MOODS
    romans = ("i", "ii°", "III", "iv", "V7", "VI", "VII") if is_minor else ("I", "ii", "iii", "IV", "V7", "vi", "vii°")
    out = []
    for deg in range(7):
        mood, qual = moods[deg]
        sym = spell_chord_symbol(scale[deg], qual, None, key)
        out.append({"degree": romans[deg], "symbol": sym, "mood": mood})
    return out


def detect_chords_from_bar(bar_dict: Dict, key: str, top_k: int = 4) -> List[Dict]:
    """Analyze notes in a single bar and return top matching chord suggestions."""
    pc_weights: Dict[int, float] = {}
    for n in (bar_dict.get("vocal_notes") or []):
        pc = int(n.get("midi", 60)) % 12
        pc_weights[pc] = pc_weights.get(pc, 0.0) + float(n.get("dur_q", 0.25)) * 1.2
    for n in (bar_dict.get("ins_notes") or []):
        pc = int(n.get("midi", 60)) % 12
        pc_weights[pc] = pc_weights.get(pc, 0.0) + float(n.get("dur_q", 0.25)) * 1.0

    if not pc_weights:
        return [
            {"symbol": d["symbol"], "score": 100, "reason": f"In-key ({d['mood']})"}
            for d in get_diatonic_palette(key)[:top_k]
        ]

    scale_set = set(get_scale_pcs(key))
    total_w = sum(pc_weights.values()) or 1.0
    candidates: List[Tuple[float, str, str]] = []

    for root in range(12):
        for qual in ("", "m", "7", "m7", "maj7", "sus4", "sus2", "dim"):
            ivs = CHORD_INTERVALS[qual]
            c_pcs = {(root + iv) % 12 for iv in ivs}
            in_w = sum(w for pc, w in pc_weights.items() if pc in c_pcs)
            out_w = sum(w for pc, w in pc_weights.items() if pc not in c_pcs)
            diatonic_bonus = 0.14 if c_pcs.issubset(scale_set) else (0.04 if root in scale_set else -0.05)
            root_bonus = (pc_weights.get(root, 0.0) / total_w) * 0.22
            raw_score = (in_w - out_w * 0.65) / total_w + diatonic_bonus + root_bonus - len(ivs) * 0.015
            sym = spell_chord_symbol(root, qual, None, key)
            reason = "In-key match" if c_pcs.issubset(scale_set) else "Color / chromatic match"
            candidates.append((raw_score, sym, reason))

    candidates.sort(key=lambda x: -x[0])
    seen = set()
    results = []
    for sc, sym, rsn in candidates:
        if sym in seen:
            continue
        seen.add(sym)
        pct = max(35, min(99, int(round(sc * 85 + 20))))
        results.append({"symbol": sym, "score": pct, "reason": rsn})
        if len(results) >= top_k:
            break
    return results


def apply_chord_preset_to_measures(
    measures: List[Measure],
    preset_id: str,
    custom_chords_str: str = "",
    align_melody: bool = True,
    snap_mode: str = "smart",
) -> List[Measure]:
    if not measures or (not preset_id or preset_id == "none"):
        return copy.deepcopy(measures)

    out = copy.deepcopy(measures)
    custom_list: List[str] = []

    if preset_id == "custom":
        raw_tokens = [t.strip().strip('"') for t in re.split(r"[,|\s]+", custom_chords_str or "") if t.strip()]
        for tok in raw_tokens:
            parsed = parse_chord_symbol(tok)
            if parsed is not None:
                custom_list.append(spell_chord_symbol(parsed[0], parsed[1], parsed[2], out[0].key))
        if not custom_list:
            return out
    elif preset_id.startswith("user:"):
        user_presets = load_user_presets()
        entry = user_presets.get(preset_id)
        if not entry or not entry.get("chords"):
            return out
        for tok in entry["chords"]:
            parsed = parse_chord_symbol(str(tok))
            if parsed is not None:
                custom_list.append(spell_chord_symbol(parsed[0], parsed[1], parsed[2], out[0].key))
        if not custom_list:
            return out

    for idx, m in enumerate(out):
        if preset_id == "custom" or preset_id.startswith("user:"):
            sym = custom_list[idx % len(custom_list)]
        elif preset_id in CHORD_PRESETS:
            _, is_minor, _, _ = get_key_info(m.key)
            scale = get_scale_pcs(m.key)
            prog = CHORD_PRESETS[preset_id][1 if is_minor else 0]
            deg_idx, semi_shift, qual = prog[idx % len(prog)]
            pc = (scale[deg_idx % 7] + semi_shift) % 12
            sym = spell_chord_symbol(pc, qual, None, m.key)
        else:
            continue

        m.chords = [ChordEvent(offset_q=Fraction(0, 1), symbol=sym)]
        if align_melody:
            if m.vocal_notes:
                m.vocal_notes = _align_notes_to_harmony(
                    m.vocal_notes, m.chords, m.key, m.meter_num, m.meter_den, 45, 84, mode=snap_mode
                )
            if m.ins_notes:
                m.ins_notes = _align_notes_to_harmony(
                    m.ins_notes, m.chords, m.key, m.meter_num, m.meter_den, 40, 92, mode=snap_mode
                )
    return out