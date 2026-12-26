from __future__ import annotations

import copy
import math
import random
import re
from dataclasses import dataclass, field
from fractions import Fraction
from typing import Dict, List, Optional, Sequence, Tuple

SUPPORTED_DURATIONS: Tuple[int, ...] = (48, 32, 24, 16, 12, 8, 6, 4, 3, 2, 1)

CHORD_INTERVALS: Dict[str, Tuple[int, ...]] = {
    "": (0, 4, 7),
    "m": (0, 3, 7),
    "dim": (0, 3, 6),
    "aug": (0, 4, 8),
    "7": (0, 4, 7, 10),
    "maj7": (0, 4, 7, 11),
    "m7": (0, 3, 7, 10),
    "dim7": (0, 3, 6, 9),
    "m7b5": (0, 3, 6, 10),
    "sus4": (0, 5, 7),
    "sus2": (0, 2, 7),
    "6": (0, 4, 7, 9),
    "m6": (0, 3, 7, 9),
    "7sus4": (0, 5, 7, 10),
    "m(maj7)": (0, 3, 7, 11),
}

NATURAL_PC: Dict[str, int] = {
    "C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11,
}

SHARP_NAMES: Tuple[str, ...] = (
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"
)
FLAT_NAMES: Tuple[str, ...] = (
    "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"
)


def _make_key_acc(sharps: str = "", flats: str = "") -> Dict[str, int]:
    acc = {ch: 0 for ch in "ABCDEFG"}
    for ch in sharps:
        acc[ch] = 1
    for ch in flats:
        acc[ch] = -1
    return acc


KEY_DEFS: Dict[str, Tuple[int, bool, bool, Dict[str, int]]] = {
    "C":   (0,  False, False, _make_key_acc()),
    "G":   (7,  False, False, _make_key_acc(sharps="F")),
    "D":   (2,  False, False, _make_key_acc(sharps="FC")),
    "A":   (9,  False, False, _make_key_acc(sharps="FCG")),
    "E":   (4,  False, False, _make_key_acc(sharps="FCGD")),
    "B":   (11, False, False, _make_key_acc(sharps="FCGDA")),
    "F#":  (6,  False, False, _make_key_acc(sharps="FCGDAE")),
    "C#":  (1,  False, False, _make_key_acc(sharps="FCGDAEB")),
    "F":   (5,  False, True,  _make_key_acc(flats="B")),
    "Bb":  (10, False, True,  _make_key_acc(flats="BE")),
    "Eb":  (3,  False, True,  _make_key_acc(flats="BEA")),
    "Ab":  (8,  False, True,  _make_key_acc(flats="BEAD")),
    "Db":  (1,  False, True,  _make_key_acc(flats="BEADG")),
    "Gb":  (6,  False, True,  _make_key_acc(flats="BEADGC")),
    "Cb":  (11, False, True,  _make_key_acc(flats="BEADGCF")),
    "Am":  (9,  True,  False, _make_key_acc()),
    "Em":  (4,  True,  False, _make_key_acc(sharps="F")),
    "Bm":  (11, True,  False, _make_key_acc(sharps="FC")),
    "F#m": (6,  True,  False, _make_key_acc(sharps="FCG")),
    "C#m": (1,  True,  False, _make_key_acc(sharps="FCGD")),
    "G#m": (8,  True,  False, _make_key_acc(sharps="FCGDA")),
    "D#m": (3,  True,  False, _make_key_acc(sharps="FCGDAE")),
    "A#m": (10, True,  False, _make_key_acc(sharps="FCGDAEB")),
    "Dm":  (2,  True,  True,  _make_key_acc(flats="B")),
    "Gm":  (7,  True,  True,  _make_key_acc(flats="BE")),
    "Cm":  (0,  True,  True,  _make_key_acc(flats="BEA")),
    "Fm":  (5,  True,  True,  _make_key_acc(flats="BEAD")),
    "Bbm": (10, True,  True,  _make_key_acc(flats="BEADG")),
    "Ebm": (3,  True,  True,  _make_key_acc(flats="BEADGC")),
    "Abm": (8,  True,  True,  _make_key_acc(flats="BEADGCF")),
}

CANONICAL_MAJOR_BY_PC: Dict[int, str] = {
    0: "C", 1: "Db", 2: "D", 3: "Eb", 4: "E", 5: "F",
    6: "F#", 7: "G", 8: "Ab", 9: "A", 10: "Bb", 11: "B",
}
CANONICAL_MINOR_BY_PC: Dict[int, str] = {
    0: "Cm", 1: "C#m", 2: "Dm", 3: "Ebm", 4: "Em", 5: "Fm",
    6: "F#m", 7: "Gm", 8: "G#m", 9: "Am", 10: "Bbm", 11: "Bm",
}

CHORD_PRESETS: Dict[str, Tuple[List[Tuple[int, str]], List[Tuple[int, str]]]] = {
    "pop_anthem": (
        [(0, ""), (4, ""), (5, "m"), (3, "")],
        [(0, "m"), (5, ""), (2, ""), (6, "")],
    ),
    "emotional_ballad": (
        [(5, "m"), (3, ""), (0, ""), (4, "")],
        [(5, ""), (3, "m"), (0, "m"), (4, "m")],
    ),
    "doowop_50s": (
        [(0, ""), (5, "m"), (3, ""), (4, "")],
        [(0, "m"), (5, ""), (3, "m"), (4, "7")],
    ),
    "jazz_251": (
        [(1, "m7"), (4, "7"), (0, "maj7"), (5, "m7")],
        [(1, "m7b5"), (4, "7"), (0, "m7"), (5, "maj7")],
    ),
    "neosoul": (
        [(3, "maj7"), (2, "m7"), (1, "m7"), (0, "maj7")],
        [(3, "m7"), (2, "maj7"), (1, "m7b5"), (0, "m7")],
    ),
    "epic_minor": (
        [(5, "m"), (4, ""), (3, ""), (4, "7")],
        [(0, "m"), (6, ""), (5, ""), (4, "7")],
    ),
    "synthwave": (
        [(5, "m"), (3, ""), (1, "m"), (2, "m")],
        [(0, "m"), (5, ""), (3, "m"), (4, "m")],
    ),
    "lofi_chill": (
        [(1, "m7"), (4, "7sus4"), (0, "maj7"), (5, "m7")],
        [(3, "m7"), (6, "7"), (2, "maj7"), (0, "m7")],
    ),
    "blues_4bar": (
        [(0, "7"), (3, "7"), (0, "7"), (4, "7")],
        [(0, "m7"), (3, "m7"), (0, "m7"), (4, "7")],
    ),
}


@dataclass
class NoteEvent:
    offset_q: Fraction
    dur_q: Fraction
    midi: int
    tied_from_prev: bool = False
    tied_to_next: bool = False


@dataclass
class ChordEvent:
    offset_q: Fraction
    symbol: str


@dataclass
class Measure:
    meter_num: int
    meter_den: int
    key: str
    bpm: int
    chords: List[ChordEvent] = field(default_factory=list)
    vocal_notes: List[NoteEvent] = field(default_factory=list)
    ins_notes: List[NoteEvent] = field(default_factory=list)

    @property
    def length_q(self) -> Fraction:
        return Fraction(self.meter_num * 4, self.meter_den)


@dataclass
class Section:
    label: str
    measures: List[Measure] = field(default_factory=list)


@dataclass
class ParsedScore:
    tune_index: int = 1
    title: str = ""
    meter_num: int = 4
    meter_den: int = 4
    unit_denom: int = 32
    bpm: int = 120
    key: str = "C"
    sections: List[Section] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)


def normalize_key_name(raw_key: str) -> str:
    k = raw_key.strip()
    if not k:
        return "C"
    k = k.replace(":", " ").strip()
    parts = k.split()
    root_part = parts[0]
    mode_part = parts[1].lower() if len(parts) > 1 else ""

    if root_part.lower().endswith("major") or root_part.lower().endswith("maj"):
        root_part = re.sub(r"(major|maj)$", "", root_part, flags=re.IGNORECASE)
        is_minor = False
    elif root_part.lower().endswith("minor") or root_part.lower().endswith("min"):
        root_part = re.sub(r"(minor|min)$", "", root_part, flags=re.IGNORECASE)
        is_minor = True
    elif root_part.endswith("m") and len(root_part) >= 2:
        root_part = root_part[:-1]
        is_minor = True
    else:
        is_minor = mode_part.startswith("min") or mode_part == "m"

    if not root_part:
        return "C"
    root_norm = root_part[0].upper() + root_part[1:]
    pc = note_name_to_pc(root_norm)
    if pc is None:
        return "C"
    candidate = f"{root_norm}{'m' if is_minor else ''}"
    if candidate in KEY_DEFS:
        return candidate
    return CANONICAL_MINOR_BY_PC[pc] if is_minor else CANONICAL_MAJOR_BY_PC[pc]


def note_name_to_pc(name: str) -> Optional[int]:
    m = re.match(r"^([A-Ga-g])([#b]{0,2})$", name.strip())
    if not m:
        return None
    letter = m.group(1).upper()
    acc = m.group(2)
    pc = NATURAL_PC[letter]
    for ch in acc:
        pc += 1 if ch == "#" else -1
    return pc % 12


def pc_to_note_name(pc: int, prefer_flats: bool = False) -> str:
    pc = pc % 12
    return FLAT_NAMES[pc] if prefer_flats else SHARP_NAMES[pc]


def get_key_info(key: str) -> Tuple[int, bool, bool, Dict[str, int]]:
    nk = normalize_key_name(key)
    return KEY_DEFS.get(nk, KEY_DEFS["C"])


def get_scale_pcs(key: str) -> List[int]:
    tonic, is_minor, _, _ = get_key_info(key)
    intervals = (0, 2, 3, 5, 7, 8, 10) if is_minor else (0, 2, 4, 5, 7, 9, 11)
    return [(tonic + iv) % 12 for iv in intervals]


def parse_chord_symbol(symbol: str) -> Optional[Tuple[int, str, Optional[int]]]:
    s = symbol.strip()
    if not s:
        return None
    if "/" in s:
        main_part, bass_part = s.split("/", 1)
        bass_pc = note_name_to_pc(bass_part)
        if bass_pc is None:
            return None
    else:
        main_part = s
        bass_pc = None

    m = re.match(r"^([A-Ga-g][#b]{0,2})(.*)$", main_part)
    if not m:
        return None
    root_pc = note_name_to_pc(m.group(1))
    if root_pc is None:
        return None
    qual = m.group(2)
    if qual in CHORD_INTERVALS:
        return (root_pc, qual, bass_pc)
    qual_lower = qual.lower()
    if qual_lower in ("maj", "major"):
        return (root_pc, "", bass_pc)
    if qual_lower in ("min", "minor", "-"):
        return (root_pc, "m", bass_pc)
    if "maj9" in qual_lower or "maj13" in qual_lower:
        return (root_pc, "maj7", bass_pc)
    if "m9" in qual_lower or "m11" in qual_lower or "m13" in qual_lower:
        return (root_pc, "m7", bass_pc)
    if qual_lower in ("9", "11", "13"):
        return (root_pc, "7", bass_pc)
    if "sus4" in qual_lower:
        return (root_pc, "sus4", bass_pc)
    if "sus2" in qual_lower or "sus" in qual_lower:
        return (root_pc, "sus2", bass_pc)
    if "dim" in qual_lower:
        return (root_pc, "dim", bass_pc)
    if "aug" in qual_lower or "+" in qual_lower:
        return (root_pc, "aug", bass_pc)
    return None


def spell_chord_symbol(root_pc: int, quality: str, bass_pc: Optional[int], key: str) -> str:
    _, _, prefer_flats, _ = get_key_info(key)
    root_name = pc_to_note_name(root_pc, prefer_flats=prefer_flats)
    if quality not in CHORD_INTERVALS:
        quality = ""
    res = f"{root_name}{quality}"
    if bass_pc is not None:
        bass_name = pc_to_note_name(bass_pc, prefer_flats=prefer_flats)
        res += f"/{bass_name}"
    return res


def transpose_chord_symbol(symbol: str, semitones: int, target_key: str) -> str:
    parsed = parse_chord_symbol(symbol)
    if parsed is None:
        return symbol
    root_pc, qual, bass_pc = parsed
    new_root = (root_pc + semitones) % 12
    new_bass = (bass_pc + semitones) % 12 if bass_pc is not None else None
    return spell_chord_symbol(new_root, qual, new_bass, target_key)


def chord_tones_pcs(symbol: str) -> Tuple[int, ...]:
    parsed = parse_chord_symbol(symbol)
    if parsed is None:
        return (0, 4, 7)
    root_pc, qual, _ = parsed
    ivs = CHORD_INTERVALS.get(qual, (0, 4, 7))
    return tuple((root_pc + iv) % 12 for iv in ivs)


def decompose_duration(units: int) -> List[int]:
    if units <= 0:
        return []
    out: List[int] = []
    rem = units
    while rem > 0:
        for d in SUPPORTED_DURATIONS:
            if d <= rem:
                out.append(d)
                rem -= d
                break
    return out


def parse_duration_str(val: str) -> Optional[float]:
    s = (val or "").strip().lower()
    if not s or s in ("auto", "0", "0:00", "none"):
        return None
    if ":" in s:
        parts = s.split(":")
        try:
            if len(parts) == 2:
                return max(1.0, float(int(parts[0]) * 60 + float(parts[1])))
            if len(parts) == 3:
                return max(1.0, float(int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])))
        except ValueError:
            return None
    try:
        v = float(s)
        return v if v > 0 else None
    except ValueError:
        return None


def compute_sections_duration(sections: Sequence[Section], bpm: int) -> float:
    sec_per_q = 60.0 / max(20, bpm)
    total_q = Fraction(0, 1)
    for sec in sections:
        for m in sec.measures:
            total_q += m.length_q
    return round(float(total_q) * sec_per_q, 2)


_NOTE_OR_REST_RE = re.compile(
    r"""
    (?P<chord>"[^"]*")
    | \[(?P<inline>[A-Za-z]:[^\]]*)\]
    | (?P<fullrest>Z)(?P<fullcount>\d+)?
    | (?P<rest>z)(?P<restdur>\d+)?(?P<restfrac>/\d+)?
    | (?P<acc>\^\^|__|\^|_|=)?(?P<pitch>[A-Ga-g])(?P<oct>[',]*)(?P<dur>\d+)?(?P<frac>/\d+)?(?P<tie>-)?
    """,
    re.VERBOSE,
)


def _parse_meter(val: str) -> Tuple[int, int]:
    val = val.strip()
    if val == "C":
        return (4, 4)
    if val == "C|":
        return (2, 2)
    m = re.match(r"^(\d+)\s*/\s*(\d+)$", val)
    if m:
        return (max(1, int(m.group(1))), max(1, int(m.group(2))))
    return (4, 4)


def _parse_unit_len(val: str) -> int:
    val = val.strip()
    m = re.match(r"^1\s*/\s*(\d+)$", val)
    if m:
        d = int(m.group(1))
        if d > 0 and (d & (d - 1)) == 0:
            return min(1024, max(1, d))
    return 32


def _parse_tempo(val: str) -> int:
    val = val.strip()
    m_frac = re.search(r"(\d+)\s*/\s*(\d+)\s*=\s*(\d+)", val)
    if m_frac:
        num = max(1, int(m_frac.group(1)))
        den = max(1, int(m_frac.group(2)))
        bpm_raw = int(m_frac.group(3))
        q_bpm = int(round(bpm_raw * (num / den) * 4.0))
        return max(20, min(360, q_bpm))
    m = re.search(r"=\s*(\d+)", val)
    if m:
        return max(20, min(360, int(m.group(1))))
    m2 = re.search(r"(\d+)", val)
    if m2:
        return max(20, min(360, int(m2.group(1))))
    return 120


def _abc_pitch_to_midi(
    letter_tok: str,
    oct_tok: str,
    explicit_acc: Optional[str],
    bar_acc: Dict[str, int],
    tied_midi: Optional[int],
) -> int:
    letter = letter_tok.upper()
    base = 60 + NATURAL_PC[letter]
    if letter_tok.islower():
        base += 12
    for ch in oct_tok:
        base += 12 if ch == "'" else -12

    if explicit_acc:
        acc_map = {"^^": 2, "^": 1, "=": 0, "_": -1, "__": -2}
        acc_val = acc_map[explicit_acc]
        bar_acc[letter] = acc_val
        return base + acc_val

    if tied_midi is not None:
        return tied_midi

    return base + bar_acc.get(letter, 0)


def parse_abc(abc_text: str) -> ParsedScore:
    score = ParsedScore()
    if not abc_text or not abc_text.strip():
        return score

    lines = abc_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")

    in_body = False
    has_parsed_bars = False
    cur_meter = (4, 4)
    cur_unit_denom = 32
    cur_bpm = 120
    cur_key = "C"

    raw_sections: List[Tuple[str, Dict[str, List[Tuple[str, int, int, str, int, int]]]]] = []
    cur_sec_label = "intro"
    has_explicit_section = False

    def ensure_section(label: str) -> Dict[str, List[Tuple[str, int, int, str, int, int]]]:
        if raw_sections and raw_sections[-1][0] == label and not (
            raw_sections[-1][1]["Vocal"] or raw_sections[-1][1]["Ins"]
        ):
            return raw_sections[-1][1]
        sec_dict: Dict[str, List[Tuple[str, int, int, str, int, int]]] = {"Vocal": [], "Ins": []}
        raw_sections.append((label, sec_dict))
        return sec_dict

    cur_sec_dict: Optional[Dict[str, List[Tuple[str, int, int, str, int, int]]]] = None
    cur_voice = "Vocal"
    voice_state: Dict[str, Tuple[int, int, str, int, int]] = {}

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue

        if line.startswith("%"):
            comment_body = line[1:].strip().lower()
            if comment_body:
                in_body = True
                has_explicit_section = True
                cur_sec_label = comment_body
                cur_sec_dict = ensure_section(cur_sec_label)
            continue

        if not in_body:
            if line.startswith("X:"):
                try:
                    score.tune_index = int(re.sub(r"\D", "", line[2:]) or "1")
                except ValueError:
                    score.tune_index = 1
                continue
            if line.startswith("T:"):
                score.title = line[2:].strip()
                continue
            if line.startswith("M:"):
                cur_meter = _parse_meter(line[2:])
                score.meter_num, score.meter_den = cur_meter
                continue
            if line.startswith("L:"):
                cur_unit_denom = _parse_unit_len(line[2:])
                score.unit_denom = cur_unit_denom
                continue
            if line.startswith("Q:"):
                cur_bpm = _parse_tempo(line[2:])
                score.bpm = cur_bpm
                continue
            if line.startswith("V:"):
                rest_v = line[2:].strip()
                if "clef=" in rest_v or "name=" in rest_v or "snm=" in rest_v:
                    continue
                in_body = True
            elif line.startswith("K:"):
                cur_key = normalize_key_name(line[2:])
                score.key = cur_key
                in_body = True
                continue
            else:
                if len(line) >= 2 and line[1] == ":" and line[0].isalpha():
                    continue
                in_body = True

        if line.startswith("V:"):
            v_name = line[2:].strip().split()[0]
            cur_voice = "Ins" if v_name.lower().startswith(("ins", "inst")) else "Vocal"
            if cur_sec_dict is None:
                cur_sec_dict = ensure_section("section_1" if not has_explicit_section else cur_sec_label)
            if cur_voice not in voice_state:
                voice_state[cur_voice] = (cur_meter[0], cur_meter[1], cur_key, cur_bpm, cur_unit_denom)
            continue

        if line.startswith("M:"):
            new_m = _parse_meter(line[2:])
            cur_meter = new_m
            if not has_parsed_bars:
                score.meter_num, score.meter_den = new_m
            v_m = voice_state.get(cur_voice, (cur_meter[0], cur_meter[1], cur_key, cur_bpm, cur_unit_denom))
            voice_state[cur_voice] = (new_m[0], new_m[1], v_m[2], v_m[3], v_m[4])
            continue

        if line.startswith("K:"):
            new_k = normalize_key_name(line[2:])
            cur_key = new_k
            if not has_parsed_bars:
                score.key = new_k
            v_m = voice_state.get(cur_voice, (cur_meter[0], cur_meter[1], cur_key, cur_bpm, cur_unit_denom))
            voice_state[cur_voice] = (v_m[0], v_m[1], new_k, v_m[3], v_m[4])
            continue

        if line.startswith("L:"):
            new_l = _parse_unit_len(line[2:])
            cur_unit_denom = new_l
            if not has_parsed_bars:
                score.unit_denom = new_l
            v_m = voice_state.get(cur_voice, (cur_meter[0], cur_meter[1], cur_key, cur_bpm, cur_unit_denom))
            voice_state[cur_voice] = (v_m[0], v_m[1], v_m[2], v_m[3], new_l)
            continue

        if line.startswith("Q:"):
            new_q = _parse_tempo(line[2:])
            cur_bpm = new_q
            if not has_parsed_bars:
                score.bpm = new_q
            v_m = voice_state.get(cur_voice, (cur_meter[0], cur_meter[1], cur_key, cur_bpm, cur_unit_denom))
            voice_state[cur_voice] = (v_m[0], v_m[1], v_m[2], new_q, v_m[4])
            continue

        if cur_sec_dict is None:
            cur_sec_dict = ensure_section("section_1" if not has_explicit_section else cur_sec_label)
        if cur_voice not in voice_state:
            voice_state[cur_voice] = (cur_meter[0], cur_meter[1], cur_key, cur_bpm, cur_unit_denom)

        music_part = line.split("%")[0].strip()
        if not music_part:
            continue

        music_part = music_part.replace("||", "|").replace("|]", "|").replace("[|", "|")
        bar_tokens = [b.strip() for b in music_part.split("|")]
        m_num, m_den, v_key, v_bpm, v_unit = voice_state[cur_voice]
        for b_tok in bar_tokens:
            if not b_tok:
                continue
            has_parsed_bars = True
            m_full = re.fullmatch(r"Z(\d+)?", b_tok)
            if m_full:
                cnt = int(m_full.group(1) or "1")
                for _ in range(cnt):
                    cur_sec_dict[cur_voice].append(("Z", m_num, m_den, v_key, v_bpm, v_unit))
            else:
                cur_sec_dict[cur_voice].append((b_tok, m_num, m_den, v_key, v_bpm, v_unit))

    def decode_voice_bars(
        raw_bars: List[Tuple[str, int, int, str, int, int]],
        open_tie_midi: Optional[int],
    ) -> Tuple[List[Tuple[int, int, str, int, List[ChordEvent], List[NoteEvent]]], Optional[int]]:
        decoded = []
        for bar_str, m_num, m_den, b_key, b_bpm, b_unit in raw_bars:
            unit_q = Fraction(4, b_unit)
            bar_len_q = Fraction(m_num * 4, m_den)
            chords: List[ChordEvent] = []
            notes: List[NoteEvent] = []

            if bar_str == "Z":
                open_tie_midi = None
                decoded.append((m_num, m_den, b_key, b_bpm, chords, notes))
                continue

            _, _, _, key_acc = get_key_info(b_key)
            bar_acc = dict(key_acc)
            cur_offset_q = Fraction(0, 1)
            active_key = b_key

            for m in _NOTE_OR_REST_RE.finditer(bar_str):
                if m.group("chord") is not None:
                    raw_ch = m.group("chord")[1:-1].strip()
                    if raw_ch:
                        parsed_ch = parse_chord_symbol(raw_ch)
                        if parsed_ch is not None:
                            ch_str = spell_chord_symbol(parsed_ch[0], parsed_ch[1], parsed_ch[2], active_key)
                        else:
                            ch_str = raw_ch
                        chords.append(ChordEvent(offset_q=cur_offset_q, symbol=ch_str))
                elif m.group("inline") is not None:
                    inl = m.group("inline").strip()
                    if inl.startswith("K:"):
                        active_key = normalize_key_name(inl[2:])
                        _, _, _, n_acc = get_key_info(active_key)
                        bar_acc = dict(n_acc)
                    elif inl.startswith("M:"):
                        m_num, m_den = _parse_meter(inl[2:])
                        bar_len_q = Fraction(m_num * 4, m_den)
                elif m.group("fullrest") is not None:
                    cur_offset_q = bar_len_q
                    open_tie_midi = None
                elif m.group("rest") is not None:
                    mult = Fraction(int(m.group("restdur") or "1"), 1)
                    if m.group("restfrac"):
                        mult /= int(m.group("restfrac")[1:])
                    cur_offset_q += mult * unit_q
                    open_tie_midi = None
                elif m.group("pitch") is not None:
                    mult = Fraction(int(m.group("dur") or "1"), 1)
                    if m.group("frac"):
                        mult /= int(m.group("frac")[1:])
                    dur_q = mult * unit_q
                    is_tie_out = m.group("tie") == "-"
                    tied_in = open_tie_midi is not None
                    midi = _abc_pitch_to_midi(
                        m.group("pitch"),
                        m.group("oct") or "",
                        m.group("acc"),
                        bar_acc,
                        open_tie_midi,
                    )
                    notes.append(
                        NoteEvent(
                            offset_q=cur_offset_q,
                            dur_q=dur_q,
                            midi=midi,
                            tied_from_prev=tied_in,
                            tied_to_next=is_tie_out,
                        )
                    )
                    cur_offset_q += dur_q
                    open_tie_midi = midi if is_tie_out else None

            decoded.append((m_num, m_den, active_key, b_bpm, chords, notes))
        return decoded, open_tie_midi

    vocal_tie: Optional[int] = None
    ins_tie: Optional[int] = None

    for sec_label, sec_dict in raw_sections:
        v_bars, vocal_tie = decode_voice_bars(sec_dict["Vocal"], vocal_tie)
        i_bars, ins_tie = decode_voice_bars(sec_dict["Ins"], ins_tie)
        n_bars = max(len(v_bars), len(i_bars))
        if n_bars == 0:
            continue
        sec_measures: List[Measure] = []
        for idx in range(n_bars):
            if idx < len(v_bars):
                m_num, m_den, k, b, v_chords, v_notes = v_bars[idx]
            else:
                m_num, m_den, k, b, _, _ = i_bars[idx]
                v_chords, v_notes = [], []

            if idx < len(i_bars):
                _, _, _, _, i_chords, i_notes = i_bars[idx]
            else:
                i_chords, i_notes = [], []

            merged_chords = v_chords if v_chords else i_chords
            sec_measures.append(
                Measure(
                    meter_num=m_num,
                    meter_den=m_den,
                    key=k,
                    bpm=b,
                    chords=merged_chords,
                    vocal_notes=v_notes,
                    ins_notes=i_notes,
                )
            )
        score.sections.append(Section(label=sec_label, measures=sec_measures))

    return score


def _spell_midi_in_bar(
    midi: int,
    key: str,
    bar_acc: Dict[str, int],
    force_accidental_if_needed: bool = False,
) -> str:
    _, _, prefer_flats, _ = get_key_info(key)
    pc = midi % 12
    octave = (midi // 12) - 1

    chosen_letter: Optional[str] = None
    chosen_acc = 0

    for letter, nat_pc in NATURAL_PC.items():
        key_offset = bar_acc.get(letter, 0)
        if (nat_pc + key_offset) % 12 == pc:
            chosen_letter = letter
            chosen_acc = key_offset
            break

    if chosen_letter is None:
        name = pc_to_note_name(pc, prefer_flats=prefer_flats)
        chosen_letter = name[0]
        if len(name) == 2:
            chosen_acc = 1 if name[1] == "#" else -1
        else:
            chosen_acc = 0

    nat_pc = NATURAL_PC[chosen_letter]
    actual_octave = octave
    if nat_pc == 11 and pc == 0 and chosen_acc == 1:
        actual_octave -= 1
    elif nat_pc == 0 and pc == 11 and chosen_acc == -1:
        actual_octave += 1

    if actual_octave <= 4:
        pitch_str = chosen_letter + ("," * (4 - actual_octave))
    else:
        pitch_str = chosen_letter.lower() + ("'" * (actual_octave - 5))

    current_state = bar_acc.get(chosen_letter, 0)
    if chosen_acc != current_state or (
        force_accidental_if_needed and chosen_acc != 0 and current_state != chosen_acc
    ):
        acc_prefix_map = {2: "^^", 1: "^", 0: "=", -1: "_", -2: "__"}
        acc_prefix = acc_prefix_map.get(chosen_acc, "")
        bar_acc[chosen_letter] = chosen_acc
    else:
        acc_prefix = ""

    return f"{acc_prefix}{pitch_str}"


def _format_duration_token(prefix: str, units: int, is_rest: bool, tie_end: bool) -> str:
    parts = decompose_duration(units)
    if not parts:
        return ""
    tokens = []
    for idx, d in enumerate(parts):
        dur_str = "" if d == 1 else str(d)
        is_last = idx == len(parts) - 1
        tie_str = "" if is_rest else ("-" if (not is_last or tie_end) else "")
        tokens.append(f"{prefix}{dur_str}{tie_str}")
    return "".join(tokens)


def _serialize_bar_voice(
    measure: Measure,
    voice: str,
    unit_denom: int,
    allow_tie_out: bool,
    emit_chords: bool,
    explicit_z_vocal: bool = False,
) -> str:
    unit_q = Fraction(4, unit_denom)
    bar_units = int(round(float(measure.length_q / unit_q)))
    if bar_units <= 0:
        bar_units = 1

    notes = measure.vocal_notes if voice == "Vocal" else measure.ins_notes
    chords = measure.chords if (voice == "Vocal" and emit_chords) else []

    if not notes and not chords:
        if voice == "Vocal" and explicit_z_vocal:
            return _format_duration_token("z", bar_units, is_rest=True, tie_end=False)
        return "Z"

    chord_at_unit: Dict[int, str] = {}
    for ch in chords:
        u = int(round(float(ch.offset_q / unit_q)))
        u = max(0, min(bar_units - 1, u))
        chord_at_unit[u] = ch.symbol

    spans: List[Tuple[int, int, int, bool, bool]] = []
    for n in notes:
        s_u = int(round(float(n.offset_q / unit_q)))
        e_u = int(round(float((n.offset_q + n.dur_q) / unit_q)))
        s_u = max(0, min(bar_units, s_u))
        e_u = max(s_u, min(bar_units, e_u))
        if e_u > s_u:
            spans.append((s_u, e_u, n.midi, n.tied_from_prev, n.tied_to_next and allow_tie_out))

    spans.sort(key=lambda x: x[0])
    clean_spans: List[Tuple[int, int, int, bool, bool]] = []
    cursor = 0
    for s_u, e_u, midi, t_in, t_out in spans:
        if s_u < cursor:
            s_u = cursor
        if e_u <= s_u:
            continue
        clean_spans.append((s_u, e_u, midi, t_in, t_out))
        cursor = e_u

    splits = {0, bar_units}
    splits.update(chord_at_unit.keys())
    for s_u, e_u, _, _, _ in clean_spans:
        splits.add(s_u)
        splits.add(e_u)
    sorted_splits = sorted(splits)

    _, _, _, key_acc = get_key_info(measure.key)
    bar_acc = dict(key_acc)

    out_parts: List[str] = []
    for idx in range(len(sorted_splits) - 1):
        seg_s = sorted_splits[idx]
        seg_e = sorted_splits[idx + 1]
        seg_dur = seg_e - seg_s
        if seg_dur <= 0:
            continue

        if seg_s in chord_at_unit:
            out_parts.append(f'"{chord_at_unit[seg_s]}"')

        covering = None
        for sp in clean_spans:
            if sp[0] <= seg_s and seg_e <= sp[1]:
                covering = sp
                break

        if covering is None:
            out_parts.append(_format_duration_token("z", seg_dur, is_rest=True, tie_end=False))
        else:
            sp_s, sp_e, midi, t_in, t_out = covering
            is_continued_inside = seg_e < sp_e
            tie_end = is_continued_inside or t_out
            is_first_attack = (seg_s == sp_s) and (not t_in)
            pitch_tok = _spell_midi_in_bar(
                midi,
                measure.key,
                bar_acc,
                force_accidental_if_needed=not is_first_attack,
            )
            out_parts.append(_format_duration_token(pitch_tok, seg_dur, is_rest=False, tie_end=tie_end))

    return "".join(out_parts) if out_parts else "Z"


def serialize_score(
    sections: List[Section],
    tune_index: int = 1,
    title: str = "",
    unit_denom: int = 32,
    bpm: Optional[int] = None,
    emit_chords: bool = True,
    explicit_z_vocal: bool = False,
) -> str:
    flat_measures: List[Tuple[Optional[str], Measure]] = []
    for sec in sections:
        for idx, meas in enumerate(sec.measures):
            flat_measures.append((sec.label if idx == 0 else None, meas))

    if not flat_measures:
        return (
            f"X:{tune_index}\n"
            f"T:{title}\n"
            f"M:4/4\n"
            f"L:1/{unit_denom}\n"
            f"Q:1/4={bpm or 120}\n"
            f'V: Vocal clef=treble name="Vocal Melody" snm="Vocal"\n'
            f'V: Ins clef=treble name="Ins Melody" snm="Inst."\n'
            f"K:C\n"
            f"% intro\n"
            f"V: Vocal\nZ|\n"
            f"V: Ins\nZ|\n"
        )

    first_m = flat_measures[0][1]
    init_meter = f"{first_m.meter_num}/{first_m.meter_den}"
    init_bpm = bpm if bpm is not None else first_m.bpm
    init_key = normalize_key_name(first_m.key)

    lines: List[str] = [
        f"X:{tune_index}",
        f"T:{title}",
        f"M:{init_meter}",
        f"L:1/{unit_denom}",
        f"Q:1/4={init_bpm}",
        'V: Vocal clef=treble name="Vocal Melody" snm="Vocal"',
        'V: Ins clef=treble name="Ins Melody" snm="Inst."',
        f"K:{init_key}",
    ]

    total_bars = len(flat_measures)
    i = 0
    prev_meter = (first_m.meter_num, first_m.meter_den)
    prev_key = init_key

    while i < total_bars:
        sec_label, start_m = flat_measures[i]
        if sec_label is not None:
            lines.append(f"% {sec_label}")

        grp_meter = (start_m.meter_num, start_m.meter_den)
        grp_key = normalize_key_name(start_m.key)
        grp_indices = [i]
        j = i + 1
        while j < total_bars and len(grp_indices) < 4:
            nxt_label, nxt_m = flat_measures[j]
            if nxt_label is not None:
                break
            if (nxt_m.meter_num, nxt_m.meter_den) != grp_meter:
                break
            if normalize_key_name(nxt_m.key) != grp_key:
                break
            grp_indices.append(j)
            j += 1

        meter_changed = grp_meter != prev_meter
        key_changed = grp_key != prev_key

        vocal_bar_strs: List[str] = []
        ins_bar_strs: List[str] = []

        for g_idx in grp_indices:
            _, meas = flat_measures[g_idx]
            allow_tie = g_idx < (total_bars - 1)
            vocal_bar_strs.append(
                _serialize_bar_voice(
                    meas, "Vocal", unit_denom, allow_tie, emit_chords, explicit_z_vocal=explicit_z_vocal
                )
            )
            ins_bar_strs.append(
                _serialize_bar_voice(
                    meas, "Ins", unit_denom, allow_tie, emit_chords=False, explicit_z_vocal=False
                )
            )

        if all(b == "Z" for b in vocal_bar_strs):
            cnt = len(vocal_bar_strs)
            vocal_line = f"Z{'' if cnt == 1 else cnt}|"
        else:
            vocal_line = "|".join(vocal_bar_strs) + "|"

        if all(b == "Z" for b in ins_bar_strs):
            cnt = len(ins_bar_strs)
            ins_line = f"Z{'' if cnt == 1 else cnt}|"
        else:
            ins_line = "|".join(ins_bar_strs) + "|"

        lines.append("V: Vocal")
        if meter_changed:
            lines.append(f"M:{grp_meter[0]}/{grp_meter[1]}")
        if key_changed:
            lines.append(f"K:{grp_key}")
        lines.append(vocal_line)

        lines.append("V: Ins")
        if meter_changed:
            lines.append(f"M:{grp_meter[0]}/{grp_meter[1]}")
        if key_changed:
            lines.append(f"K:{grp_key}")
        lines.append(ins_line)

        prev_meter = grp_meter
        prev_key = grp_key
        i = j

    return "\n".join(lines) + "\n"


COMMON_ABC_SECTION_LABELS = (
    "intro",
    "verse",
    "pre-chorus",
    "chorus",
    "post-chorus",
    "bridge",
    "interlude",
    "solo",
    "instrumental",
    "outro",
)

_ABC_SPLIT_LABEL_ALIASES = {
    "prechorus": "pre-chorus",
    "postchorus": "post-chorus",
    "inst": "instrumental",
    "instrumental-only": "instrumental",
}


def split_abc_into_sections(abc_text: str, labels: Sequence[str]) -> str:
    raw_labels = [str(lbl or "").strip().lower() for lbl in (labels or []) if str(lbl or "").strip()]
    if len(raw_labels) < 2:
        raise ValueError("Choose at least two common sections to split into.")

    normalized: List[str] = []
    for raw in raw_labels:
        key = re.sub(r"[\s_]+", "-", raw)
        key = _ABC_SPLIT_LABEL_ALIASES.get(key, key)
        if key not in COMMON_ABC_SECTION_LABELS:
            raise ValueError(f"Unsupported section label: {raw!r}")
        normalized.append(key)

    score = parse_abc(abc_text)
    if not score.sections:
        raise ValueError("No sections could be parsed from this ABC.")
    measures: List[Measure] = []
    for sec in score.sections:
        measures.extend(copy.deepcopy(sec.measures))
    if len(measures) < len(normalized):
        raise ValueError(
            f"ABC has only {len(measures)} bar(s), but {len(normalized)} sections were selected — "
            "choose fewer sections."
        )

    base, extra = divmod(len(measures), len(normalized))
    new_sections: List[Section] = []
    idx = 0
    for i, label in enumerate(normalized):
        cnt = base + (1 if i < extra else 0)
        new_sections.append(Section(label=label, measures=measures[idx:idx + cnt]))
        idx += cnt

    return serialize_score(
        new_sections,
        tune_index=score.tune_index,
        title=score.title,
        unit_denom=score.unit_denom,
        bpm=score.bpm,
    )


def build_ace_flash_plan(
    *,
    bpm: int = 120,
    meter: str = "4/4",
    key: str = "C",
    duration_sec: float = 0.0,
    caption: str = "",
    language: str = "",
) -> str:
    """Build a normalized ACE Music Flash plan YAML mapping for Generate Music.

    Keys mirror what ComfyUI's ACE Music Flash encoder reads from a supplied
    plan: caption, bpm, timesignature, keyscale, language and duration.
    Caption and language stay blank unless supplied so Generate Music keeps its
    own caption widget and lyrics-language logic; Generate Music also
    overwrites duration from its own widget before use.
    """
    try:
        bpm_i = int(round(float(bpm)))
    except (TypeError, ValueError):
        bpm_i = 120
    if bpm_i <= 0:
        bpm_i = 120
    meter_txt = str(meter or "4/4").strip() or "4/4"
    nk = normalize_key_name(str(key or "C"))
    if nk.endswith("m"):
        tonic, mode = nk[:-1], "minor"
    else:
        tonic, mode = nk, "major"
    keyscale_txt = f"{tonic} {mode}"
    try:
        dur_f = float(duration_sec)
        if not math.isfinite(dur_f) or dur_f <= 0:
            dur_f = 0.0
    except (TypeError, ValueError):
        dur_f = 0.0
    dur_txt = f"{dur_f:.3f}".rstrip("0").rstrip(".") or "0"

    def quote(value: str) -> str:
        s = (
            str(value or "")
            .replace("\r", " ")
            .replace("\n", " ")
            .replace("\\", "\\\\")
            .replace('"', '\\"')
        )
        return f'"{s}"'

    lines = [
        f"caption: {quote(caption)}",
        f"bpm: {bpm_i}",
        f"timesignature: {quote(meter_txt)}",
        f"keyscale: {quote(keyscale_txt)}",
        f"language: {quote(language)}",
        f"duration: {dur_txt}",
    ]
    return "\n".join(lines) + "\n"


def choose_auto_unit_denom(sections: List[Section], fallback: int = 32) -> int:
    min_step = Fraction(1, 1)
    found = False
    for sec in sections:
        for m in sec.measures:
            for n in m.vocal_notes + m.ins_notes:
                found = True
                for val in (n.offset_q, n.dur_q):
                    if val > 0:
                        min_step = min(min_step, Fraction(1, val.denominator))
            for c in m.chords:
                if c.offset_q > 0:
                    min_step = min(min_step, Fraction(1, c.offset_q.denominator))
    if not found:
        return fallback
    needed = int(math.ceil(float(Fraction(4, 1) / min_step)))
    for d in (16, 32, 64, 128):
        if d >= needed:
            return d
    return 128


def transpose_measure(meas: Measure, semitones: int, target_key: Optional[str] = None) -> Measure:
    new_m = copy.deepcopy(meas)
    if target_key is not None:
        new_m.key = normalize_key_name(target_key)
    elif semitones != 0:
        tonic, is_minor, _, _ = get_key_info(new_m.key)
        new_tonic = (tonic + semitones) % 12
        new_m.key = CANONICAL_MINOR_BY_PC[new_tonic] if is_minor else CANONICAL_MAJOR_BY_PC[new_tonic]

    if semitones != 0:
        for n in new_m.vocal_notes:
            n.midi = max(36, min(96, n.midi + semitones))
        for n in new_m.ins_notes:
            n.midi = max(36, min(108, n.midi + semitones))
        for ch in new_m.chords:
            ch.symbol = transpose_chord_symbol(ch.symbol, semitones, new_m.key)
    elif target_key is not None:
        for ch in new_m.chords:
            ch.symbol = transpose_chord_symbol(ch.symbol, 0, new_m.key)

    return new_m


def semitone_delta_between_keys(src_key: str, dst_key: str) -> int:
    s_pc, _, _, _ = get_key_info(src_key)
    d_pc, _, _, _ = get_key_info(dst_key)
    diff = (d_pc - s_pc) % 12
    if diff > 6:
        diff -= 12
    return diff


def rebar_measures(measures: List[Measure], target_num: int, target_den: int) -> List[Measure]:
    if not measures:
        return []
    target_len_q = Fraction(target_num * 4, target_den)
    if all(m.meter_num == target_num and m.meter_den == target_den for m in measures):
        return copy.deepcopy(measures)

    abs_chords: List[Tuple[Fraction, str]] = []
    abs_vocal: List[NoteEvent] = []
    abs_ins: List[NoteEvent] = []
    bar_meta: List[Tuple[Fraction, str, int]] = []

    cur_q = Fraction(0, 1)
    for m in measures:
        bar_meta.append((cur_q, m.key, m.bpm))
        for ch in m.chords:
            abs_chords.append((cur_q + ch.offset_q, ch.symbol))
        for n in m.vocal_notes:
            abs_vocal.append(
                NoteEvent(cur_q + n.offset_q, n.dur_q, n.midi, n.tied_from_prev, n.tied_to_next)
            )
        for n in m.ins_notes:
            abs_ins.append(
                NoteEvent(cur_q + n.offset_q, n.dur_q, n.midi, n.tied_from_prev, n.tied_to_next)
            )
        cur_q += m.length_q

    total_q = cur_q
    n_new_bars = max(1, int(math.ceil(float(total_q / target_len_q))))
    new_measures: List[Measure] = []

    def meta_at(q: Fraction) -> Tuple[str, int]:
        k, b = measures[0].key, measures[0].bpm
        for start_q, mk, mb in bar_meta:
            if start_q <= q:
                k, b = mk, mb
            else:
                break
        return k, b

    for b_idx in range(n_new_bars):
        b_start = b_idx * target_len_q
        b_end = b_start + target_len_q
        k, b = meta_at(b_start)
        nm = Measure(meter_num=target_num, meter_den=target_den, key=k, bpm=b)

        for cq, sym in abs_chords:
            if b_start <= cq < b_end:
                nm.chords.append(ChordEvent(offset_q=cq - b_start, symbol=sym))

        for src_list, dst_list in ((abs_vocal, nm.vocal_notes), (abs_ins, nm.ins_notes)):
            for n in src_list:
                n_s = n.offset_q
                n_e = n.offset_q + n.dur_q
                ov_s = max(b_start, n_s)
                ov_e = min(b_end, n_e)
                if ov_e > ov_s:
                    dst_list.append(
                        NoteEvent(
                            offset_q=ov_s - b_start,
                            dur_q=ov_e - ov_s,
                            midi=n.midi,
                            tied_from_prev=(ov_s > n_s) or n.tied_from_prev,
                            tied_to_next=(ov_e < n_e) or n.tied_to_next,
                        )
                    )
        new_measures.append(nm)

    return new_measures


def mirror_measures(measures: List[Measure]) -> List[Measure]:
    rev = [copy.deepcopy(m) for m in reversed(measures)]
    for m in rev:
        for n in m.vocal_notes + m.ins_notes:
            n.tied_from_prev = False
            n.tied_to_next = False
    return rev


def _merge_fill_rests(primary: List[NoteEvent], filler: List[NoteEvent]) -> List[NoteEvent]:
    if not primary:
        return copy.deepcopy(filler)
    if not filler:
        return copy.deepcopy(primary)

    out = copy.deepcopy(primary)
    for fn in filler:
        f_s = fn.offset_q
        f_e = fn.offset_q + fn.dur_q
        overlaps = any(not (f_e <= pn.offset_q or f_s >= pn.offset_q + pn.dur_q) for pn in primary)
        if not overlaps:
            out.append(copy.deepcopy(fn))
    out.sort(key=lambda x: x.offset_q)
    return out


def apply_voice_mode(measures: List[Measure], voice_mode: str) -> Tuple[List[Measure], bool]:
    out = copy.deepcopy(measures)
    emit_chords = True

    if voice_mode in ("inst_takeover", "inst_takeover_no_chords"):
        for m in out:
            if m.vocal_notes:
                m.ins_notes = _merge_fill_rests(m.vocal_notes, m.ins_notes)
                m.vocal_notes = []
            if voice_mode == "inst_takeover_no_chords":
                m.chords = []
        if voice_mode == "inst_takeover_no_chords":
            emit_chords = False
    elif voice_mode == "inst_fill_rests":
        for m in out:
            if m.vocal_notes:
                m.ins_notes = _merge_fill_rests(m.ins_notes, m.vocal_notes)
                m.vocal_notes = []
    elif voice_mode == "melody_only":
        emit_chords = False
        for m in out:
            m.chords = []
    elif voice_mode == "vocal_only":
        for m in out:
            m.ins_notes = []
    elif voice_mode == "ins_only":
        for m in out:
            m.vocal_notes = []
    elif voice_mode == "ins_only_no_chords":
        emit_chords = False
        for m in out:
            m.vocal_notes = []
            m.chords = []
    elif voice_mode == "vocal_only_no_chords":
        emit_chords = False
        for m in out:
            m.ins_notes = []
            m.chords = []
    elif voice_mode == "spoken_word":
        for m in out:
            m.vocal_notes = []
            m.ins_notes = []
    return out, emit_chords


def neutralize_section_label(label: str) -> str:
    lbl = (label or "").strip().lower()
    if "intro" in lbl:
        return "intro"
    if "outro" in lbl:
        return "outro"
    if "interlude" in lbl:
        return "interlude"
    if "solo" in lbl:
        return "solo"
    if "chorus" in lbl or "hook" in lbl:
        return "solo"
    if "bridge" in lbl:
        return "interlude"
    return "instrumental"


def build_synced_lyrics(sections: Sequence[Section], is_instrumental: bool) -> str:
    if not sections:
        return "[instrumental]" if is_instrumental else ""
    tags: List[str] = []
    for sec in sections:
        lbl = sec.label.strip().lower()
        if is_instrumental:
            if lbl in ("intro", "outro", "interlude", "solo", "instrumental"):
                tag = f"[{lbl}]"
            else:
                tag = f"[{neutralize_section_label(lbl)}]"
        else:
            tag = f"[{lbl}]"
        tags.append(tag)
    if is_instrumental and tags and tags[0] != "[instrumental]":
        return "[instrumental]\n\n" + "\n\n".join(tags)
    return "\n\n".join(tags)


def generate_ending_bars(
    ref_sections: Sequence[Section],
    ending_style: str,
    is_instrumental: bool = False,
    emit_chords: bool = True,
) -> List[Measure]:
    if not ref_sections or not ending_style or ending_style == "none":
        return []

    ref_m: Optional[Measure] = None
    all_v: List[int] = []
    all_i: List[int] = []
    for sec in ref_sections:
        for m in sec.measures:
            ref_m = m
            all_v.extend(n.midi for n in m.vocal_notes)
            all_i.extend(n.midi for n in m.ins_notes)

    if ref_m is None:
        return []

    key = normalize_key_name(ref_m.key)
    m_num, m_den, bpm = ref_m.meter_num, ref_m.meter_den, ref_m.bpm
    bar_q = Fraction(m_num * 4, m_den)
    tonic_pc, is_minor, _, _ = get_key_info(key)
    scale = get_scale_pcs(key)

    ins_center = int(round(sum(all_i) / len(all_i))) if all_i else 64
    tonic_ins = _snap_pc_to_nearest_midi(ins_center, [tonic_pc], 52, 79)
    third_ins = _snap_pc_to_nearest_midi(tonic_ins + 3, [scale[2]], 52, 83)
    fifth_ins = _snap_pc_to_nearest_midi(tonic_ins + 7, [scale[4]], 52, 84)
    fourth_ins = _snap_pc_to_nearest_midi(tonic_ins + 5, [scale[3]], 52, 83)
    second_ins = _snap_pc_to_nearest_midi(tonic_ins + 2, [scale[1]], 52, 81)
    lead_pc = (tonic_pc - 1) % 12
    lead_ins = _snap_pc_to_nearest_midi(tonic_ins - 1, [lead_pc], 50, 82)
    oct_tonic = min(88, tonic_ins + 12)

    had_vocal = len(all_v) > 0 and (not is_instrumental)
    voc_center = int(round(sum(all_v) / len(all_v))) if all_v else 62
    tonic_voc = _snap_pc_to_nearest_midi(voc_center, [tonic_pc], 48, 76)

    i_sym = spell_chord_symbol(tonic_pc, "m" if is_minor else "", None, key)
    iv_sym = spell_chord_symbol(scale[3], "m" if is_minor else "", None, key)
    v7_sym = spell_chord_symbol(scale[4], "7", None, key)

    def make_bar(ch_sym: Optional[str], i_notes: List[NoteEvent], v_notes: List[NoteEvent]) -> Measure:
        ch_list = [ChordEvent(Fraction(0, 1), ch_sym)] if (emit_chords and ch_sym) else []
        return Measure(
            meter_num=m_num,
            meter_den=m_den,
            key=key,
            bpm=bpm,
            chords=ch_list,
            vocal_notes=v_notes,
            ins_notes=i_notes,
        )

    def snap_grid_dur(raw_q: Fraction) -> Fraction:
        u = max(Fraction(1, 4), Fraction(int(round(float(raw_q) * 4)), 4))
        return min(bar_q, u)

    half_bar = snap_grid_dur(bar_q / 2)
    q_step = min(Fraction(1, 1), snap_grid_dur(bar_q / 4))
    new_bars: List[Measure] = []

    if ending_style == "ring_out":
        v_n = [NoteEvent(Fraction(0, 1), bar_q, tonic_voc)] if had_vocal else []
        i_n = [NoteEvent(Fraction(0, 1), bar_q, tonic_ins)]
        new_bars.append(make_bar(i_sym, i_n, v_n))
        new_bars.append(make_bar(None, [], []))
        new_bars.append(make_bar(None, [], []))

    elif ending_style == "cadence":
        b1_i = [
            NoteEvent(Fraction(0, 1), half_bar, fourth_ins),
            NoteEvent(half_bar, bar_q - half_bar, third_ins),
        ] if bar_q > half_bar else [NoteEvent(Fraction(0, 1), bar_q, fourth_ins)]
        b2_i = [
            NoteEvent(Fraction(0, 1), half_bar, fifth_ins),
            NoteEvent(half_bar, bar_q - half_bar, lead_ins),
        ] if bar_q > half_bar else [NoteEvent(Fraction(0, 1), bar_q, lead_ins)]
        b3_i = [NoteEvent(Fraction(0, 1), bar_q, tonic_ins)]
        b3_v = [NoteEvent(Fraction(0, 1), bar_q, tonic_voc)] if had_vocal else []

        new_bars.append(make_bar(iv_sym, b1_i, []))
        new_bars.append(make_bar(v7_sym, b2_i, []))
        new_bars.append(make_bar(i_sym, b3_i, b3_v))
        new_bars.append(make_bar(None, [], []))
        new_bars.append(make_bar(None, [], []))

    elif ending_style == "flourish":
        def step_seq(pitches: Sequence[int]) -> List[NoteEvent]:
            ev: List[NoteEvent] = []
            cur = Fraction(0, 1)
            for p_idx, midi in enumerate(pitches):
                if cur >= bar_q:
                    break
                is_last = p_idx == len(pitches) - 1
                d = (bar_q - cur) if is_last else min(q_step, bar_q - cur)
                if d > 0:
                    ev.append(NoteEvent(cur, d, midi))
                cur += d
            return ev

        b1_i = step_seq([fourth_ins, third_ins, fifth_ins, third_ins])
        b2_i = step_seq([fifth_ins, second_ins + 12 if second_ins + 12 <= 84 else fifth_ins, lead_ins, fifth_ins])
        # Land on a full-bar tonic resolution, then two silent tail bars.
        b3_i = [NoteEvent(Fraction(0, 1), bar_q, tonic_ins)]
        b3_v = [NoteEvent(Fraction(0, 1), bar_q, tonic_voc)] if had_vocal else []

        new_bars.append(make_bar(iv_sym, b1_i, []))
        new_bars.append(make_bar(v7_sym, b2_i, []))
        new_bars.append(make_bar(i_sym, b3_i, b3_v))
        new_bars.append(make_bar(None, [], []))
        new_bars.append(make_bar(None, [], []))

    elif ending_style == "ritardando":
        b1_pitches = [fifth_ins, fourth_ins, third_ins, second_ins]
        b1_i: List[NoteEvent] = []
        cur = Fraction(0, 1)
        for p in b1_pitches:
            if cur >= bar_q:
                break
            d = min(q_step, bar_q - cur)
            b1_i.append(NoteEvent(cur, d, p))
            cur += d
        b2_i = [
            NoteEvent(Fraction(0, 1), half_bar, fifth_ins),
            NoteEvent(half_bar, bar_q - half_bar, lead_ins),
        ] if bar_q > half_bar else [NoteEvent(Fraction(0, 1), bar_q, lead_ins)]
        b3_i = [NoteEvent(Fraction(0, 1), bar_q, tonic_ins)]
        b3_v = [NoteEvent(Fraction(0, 1), bar_q, tonic_voc)] if had_vocal else []

        new_bars.append(make_bar(iv_sym, b1_i, []))
        new_bars.append(make_bar(v7_sym, b2_i, []))
        new_bars.append(make_bar(i_sym, b3_i, b3_v))
        new_bars.append(make_bar(None, [], []))
        new_bars.append(make_bar(None, [], []))

    elif ending_style == "fade_out":
        # ABC-only fade-out shape: a 2-bar tied tonic sustain (the model's natural
        # release reads as a fade) followed by two full silent tail bars.
        b1_i = [NoteEvent(Fraction(0, 1), bar_q, tonic_ins, tied_to_next=True)]
        b1_v = [NoteEvent(Fraction(0, 1), bar_q, tonic_voc, tied_to_next=True)] if had_vocal else []
        b2_i = [NoteEvent(Fraction(0, 1), bar_q, tonic_ins, tied_from_prev=True)]
        b2_v = [NoteEvent(Fraction(0, 1), bar_q, tonic_voc, tied_from_prev=True)] if had_vocal else []
        new_bars.append(make_bar(i_sym, b1_i, b1_v))
        new_bars.append(make_bar(i_sym, b2_i, b2_v))
        new_bars.append(make_bar(None, [], []))
        new_bars.append(make_bar(None, [], []))

    return new_bars


def apply_ending_style(
    sections: List[Section],
    ending_style: str,
    is_instrumental: bool = False,
    emit_chords: bool = True,
) -> List[Section]:
    if not sections or not ending_style or ending_style == "none":
        return sections
    out = copy.deepcopy(sections)
    new_bars = generate_ending_bars(out, ending_style, is_instrumental=is_instrumental, emit_chords=emit_chords)
    if new_bars:
        if "outro" in out[-1].label.lower():
            out[-1].measures.extend(new_bars)
        else:
            out.append(Section(label="outro", measures=new_bars))
    return out


def ensure_trailing_empty_bars(sections: List[Section], min_tail_bars: int = 2) -> List[Section]:
    """Guarantee an outro section has at least min_tail_bars silent bars at the end."""
    if not sections or min_tail_bars <= 0:
        return sections
    last_sec = sections[-1]
    if "outro" not in (last_sec.label or "").strip().lower():
        return sections
    if not last_sec.measures:
        last_sec.measures.append(Measure(meter_num=4, meter_den=4, key="C", bpm=120))
    tail = 0
    for m in reversed(last_sec.measures):
        if not m.vocal_notes and not m.ins_notes and not m.chords:
            tail += 1
        else:
            break
    ref = last_sec.measures[-1]
    while tail < min_tail_bars:
        last_sec.measures.append(
            Measure(meter_num=ref.meter_num, meter_den=ref.meter_den, key=ref.key, bpm=ref.bpm)
        )
        tail += 1
    return sections


def estimate_ending_duration(
    sections: Sequence[Section],
    ending_style: str,
    bpm: int,
) -> float:
    if not sections or not ending_style or ending_style == "none":
        return 0.0
    last_m: Optional[Measure] = None
    for sec in reversed(sections):
        if sec.measures:
            last_m = sec.measures[-1]
            break
    if last_m is None:
        return 0.0
    n_bars_by_style = {
        "ring_out": 3,
        "cadence": 5,
        "flourish": 5,
        "ritardando": 5,
        "fade_out": 4,
    }
    n_bars = n_bars_by_style.get(ending_style, 0)
    if n_bars <= 0:
        return 0.0
    sec_per_q = 60.0 / max(20, bpm)
    return float(last_m.length_q) * n_bars * sec_per_q


@dataclass
class SongBucket:
    chord_bars: List[Tuple[str, List[ChordEvent]]] = field(default_factory=list)
    vocal_bars: List[Tuple[str, Fraction, List[NoteEvent]]] = field(default_factory=list)
    ins_bars: List[Tuple[str, Fraction, List[NoteEvent]]] = field(default_factory=list)
    vocal_min_midi: int = 55
    vocal_max_midi: int = 79
    ins_min_midi: int = 48
    ins_max_midi: int = 84


def build_song_bucket(scores: Sequence[ParsedScore]) -> SongBucket:
    bucket = SongBucket()
    v_midis: List[int] = []
    i_midis: List[int] = []
    for sc in scores:
        for sec in sc.sections:
            for m in sec.measures:
                if m.chords:
                    bucket.chord_bars.append((m.key, copy.deepcopy(m.chords)))
                if m.vocal_notes:
                    bucket.vocal_bars.append((m.key, m.length_q, copy.deepcopy(m.vocal_notes)))
                    v_midis.extend(n.midi for n in m.vocal_notes)
                if m.ins_notes:
                    bucket.ins_bars.append((m.key, m.length_q, copy.deepcopy(m.ins_notes)))
                    i_midis.extend(n.midi for n in m.ins_notes)
    if v_midis:
        bucket.vocal_min_midi = max(40, min(v_midis) - 2)
        bucket.vocal_max_midi = min(88, max(v_midis) + 2)
    if i_midis:
        bucket.ins_min_midi = max(36, min(i_midis) - 3)
        bucket.ins_max_midi = min(96, max(i_midis) + 3)
    return bucket


def _snap_pc_to_nearest_midi(ref_midi: int, allowed_pcs: Sequence[int], min_m: int, max_m: int) -> int:
    if not allowed_pcs:
        return max(min_m, min(max_m, ref_midi))
    best_midi = ref_midi
    best_dist = 999
    for oct_shift in (-12, 0, 12):
        base_oct = ((ref_midi // 12) * 12) + oct_shift
        for pc in allowed_pcs:
            cand = base_oct + pc
            if min_m <= cand <= max_m:
                d = abs(cand - ref_midi)
                if d < best_dist:
                    best_dist = d
                    best_midi = cand
    if best_dist == 999:
        for oct_shift in (-24, -12, 0, 12, 24):
            base_oct = ((ref_midi // 12) * 12) + oct_shift
            for pc in allowed_pcs:
                cand = base_oct + pc
                d = abs(cand - ref_midi)
                if d < best_dist:
                    best_dist = d
                    best_midi = cand
    while best_midi < min_m and best_midi + 12 <= max_m:
        best_midi += 12
    while best_midi > max_m and best_midi - 12 >= min_m:
        best_midi -= 12
    return best_midi


def _diatonic_chord_table(key: str) -> Dict[str, List[Tuple[int, str]]]:
    _, is_minor, _, _ = get_key_info(key)
    if not is_minor:
        return {
            "T": [(0, ""), (0, "maj7"), (0, "6"), (5, "m"), (5, "m7"), (2, "m7")],
            "S": [(3, ""), (3, "maj7"), (1, "m"), (1, "m7"), (3, "6"), (5, "m7")],
            "D": [(4, ""), (4, "7"), (4, "7sus4"), (6, "dim"), (6, "m7b5"), (4, "sus4")],
        }
    return {
        "T": [(0, "m"), (0, "m7"), (0, "m6"), (2, ""), (2, "maj7"), (5, "")],
        "S": [(3, "m"), (3, "m7"), (1, "m7b5"), (5, ""), (5, "maj7"), (3, "m6")],
        "D": [(4, "m"), (4, "7"), (4, "m7"), (6, ""), (6, "7"), (4, "7sus4")],
    }


def _classify_chord_function(symbol: str, key: str) -> str:
    parsed = parse_chord_symbol(symbol)
    if parsed is None:
        return "T"
    root_pc, _, _ = parsed
    scale = get_scale_pcs(key)
    if root_pc in scale:
        deg = scale.index(root_pc)
    else:
        deg = min(range(7), key=lambda i: min((root_pc - scale[i]) % 12, (scale[i] - root_pc) % 12))
    if deg in (0, 2, 5):
        return "T"
    if deg in (1, 3):
        return "S"
    return "D"


def _colorize_chord(symbol: str, key: str, rng: random.Random) -> str:
    parsed = parse_chord_symbol(symbol)
    if parsed is None:
        return symbol
    root_pc, qual, bass_pc = parsed
    color_map = {
        "": ["maj7", "6", "sus2", "sus4", ""],
        "m": ["m7", "m6", "sus4", "m"],
        "7": ["7sus4", "7", ""],
        "maj7": ["", "6", "maj7"],
        "m7": ["m", "m6", "m7"],
        "sus4": ["7sus4", "", "sus2"],
        "6": ["maj7", "", "6"],
        "m6": ["m7", "m", "m6"],
    }
    choices = color_map.get(qual, [qual])
    return spell_chord_symbol(root_pc, rng.choice(choices), bass_pc, key)


def _substitute_chord(symbol: str, key: str, rng: random.Random, allow_tritone: bool) -> str:
    func = _classify_chord_function(symbol, key)
    table = _diatonic_chord_table(key)
    scale = get_scale_pcs(key)
    if allow_tritone and func == "D" and rng.random() < 0.25:
        b2_pc = (scale[0] + 1) % 12
        return spell_chord_symbol(b2_pc, "7", None, key)
    deg_idx, qual = rng.choice(table[func])
    return spell_chord_symbol(scale[deg_idx], qual, None, key)


def _active_chord_at(chords: List[ChordEvent], offset_q: Fraction, fallback_key: str) -> str:
    if not chords:
        return fallback_key
    chosen = chords[0].symbol
    for ch in chords:
        if ch.offset_q <= offset_q:
            chosen = ch.symbol
        else:
            break
    return chosen


def _align_notes_to_harmony(
    notes: List[NoteEvent],
    chords: List[ChordEvent],
    key: str,
    meter_num: int,
    meter_den: int,
    min_midi: int,
    max_midi: int,
    mode: str = "smart",
) -> List[NoteEvent]:
    scale_pcs = set(get_scale_pcs(key))
    beat_q = Fraction(4, meter_den)
    prev_midi: Optional[int] = None
    out: List[NoteEvent] = []

    for n in notes:
        n2 = copy.deepcopy(n)
        ch_sym = _active_chord_at(chords, n2.offset_q, key)
        c_pcs = set(chord_tones_pcs(ch_sym))
        beat_pos = n2.offset_q / beat_q
        is_downbeat = (beat_pos == 0) or (meter_num == 4 and beat_pos == 2)

        if mode == "chord_tones":
            allowed = list(c_pcs)
        elif mode == "scale":
            allowed = sorted(scale_pcs)
        else:
            allowed = list(c_pcs) if is_downbeat else sorted(c_pcs | scale_pcs)

        ref = n2.midi
        if prev_midi is not None and abs(ref - prev_midi) > 12:
            while ref - prev_midi > 7:
                ref -= 12
            while prev_midi - ref > 7:
                ref += 12
        n2.midi = _snap_pc_to_nearest_midi(ref, allowed, min_midi, max_midi)
        prev_midi = n2.midi
        out.append(n2)
    return out


def snap_measures_harmony(
    measures: List[Measure],
    snap_mode: str = "smart",
    voice_target: str = "both",
) -> List[Measure]:
    out = copy.deepcopy(measures)
    for m in out:
        if voice_target in ("vocal", "both") and m.vocal_notes:
            m.vocal_notes = _align_notes_to_harmony(
                m.vocal_notes, m.chords, m.key, m.meter_num, m.meter_den, 40, 88, mode=snap_mode
            )
        if voice_target in ("ins", "both") and m.ins_notes:
            m.ins_notes = _align_notes_to_harmony(
                m.ins_notes, m.chords, m.key, m.meter_num, m.meter_den, 36, 96, mode=snap_mode
            )
    return out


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

    for idx, m in enumerate(out):
        if preset_id == "custom":
            sym = custom_list[idx % len(custom_list)]
        elif preset_id in CHORD_PRESETS:
            _, is_minor, _, _ = get_key_info(m.key)
            scale = get_scale_pcs(m.key)
            prog = CHORD_PRESETS[preset_id][1 if is_minor else 0]
            deg_idx, qual = prog[idx % len(prog)]
            sym = spell_chord_symbol(scale[deg_idx % 7], qual, None, m.key)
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


def measures_to_json_bars(measures: Sequence[Measure], bpm_fallback: int = 120) -> List[Dict]:
    bars_out = []
    for m in measures:
        bars_out.append({
            "meter_num": m.meter_num,
            "meter_den": m.meter_den,
            "key": m.key,
            "bpm": m.bpm or bpm_fallback,
            "chords": [
                {"offset_q": round(float(c.offset_q), 6), "symbol": c.symbol}
                for c in m.chords
            ],
            "vocal_notes": [
                {
                    "offset_q": round(float(n.offset_q), 6),
                    "dur_q": round(float(n.dur_q), 6),
                    "midi": int(n.midi),
                    **({"tied_from_prev": True} if n.tied_from_prev else {}),
                    **({"tied_to_next": True} if n.tied_to_next else {}),
                }
                for n in m.vocal_notes
            ],
            "ins_notes": [
                {
                    "offset_q": round(float(n.offset_q), 6),
                    "dur_q": round(float(n.dur_q), 6),
                    "midi": int(n.midi),
                    **({"tied_from_prev": True} if n.tied_from_prev else {}),
                    **({"tied_to_next": True} if n.tied_to_next else {}),
                }
                for n in m.ins_notes
            ],
        })
    return bars_out


def json_bars_to_measures(
    raw_bars: Sequence[Dict],
    fallback_key: str = "C",
    fallback_bpm: int = 120,
) -> List[Measure]:
    out: List[Measure] = []
    for b in raw_bars:
        m_num = max(1, int(b.get("meter_num", 4)))
        m_den = max(1, int(b.get("meter_den", 4)))
        key = normalize_key_name(str(b.get("key") or fallback_key))
        bpm = max(20, min(360, int(b.get("bpm") or fallback_bpm)))
        max_q = Fraction(m_num * 4, m_den)

        chords: List[ChordEvent] = []
        for c in (b.get("chords") or []):
            sym = str(c.get("symbol") or "").strip()
            if not sym:
                continue
            parsed = parse_chord_symbol(sym)
            if parsed is not None:
                sym = spell_chord_symbol(parsed[0], parsed[1], parsed[2], key)
            off = Fraction(float(c.get("offset_q", 0))).limit_denominator(64)
            off = max(Fraction(0, 1), min(max_q - Fraction(1, 16), off))
            chords.append(ChordEvent(offset_q=off, symbol=sym))
        chords.sort(key=lambda x: x.offset_q)

        def parse_note_list(items: Sequence[Dict]) -> List[NoteEvent]:
            res: List[NoteEvent] = []
            for it in (items or []):
                off = Fraction(float(it.get("offset_q", 0))).limit_denominator(64)
                dur = Fraction(float(it.get("dur_q", 0.25))).limit_denominator(64)
                if off < 0:
                    off = Fraction(0, 1)
                if off >= max_q:
                    continue
                if off + dur > max_q:
                    dur = max_q - off
                if dur <= 0:
                    continue
                midi = max(24, min(108, int(it.get("midi", 60))))
                res.append(
                    NoteEvent(
                        offset_q=off,
                        dur_q=dur,
                        midi=midi,
                        tied_from_prev=bool(it.get("tied_from_prev", False)),
                        tied_to_next=bool(it.get("tied_to_next", False)),
                    )
                )
            res.sort(key=lambda x: x.offset_q)
            return res

        out.append(
            Measure(
                meter_num=m_num,
                meter_den=m_den,
                key=key,
                bpm=bpm,
                chords=chords,
                vocal_notes=parse_note_list(b.get("vocal_notes") or []),
                ins_notes=parse_note_list(b.get("ins_notes") or []),
            )
        )
    return out


def _ornament_notes(
    notes: List[NoteEvent],
    key: str,
    prob: float,
    rng: random.Random,
    min_midi: int,
    max_midi: int,
) -> List[NoteEvent]:
    if not notes:
        return []
    scale = get_scale_pcs(key)
    out: List[NoteEvent] = []
    for n in notes:
        if (
            not n.tied_from_prev
            and not n.tied_to_next
            and n.dur_q >= Fraction(1, 2)
            and rng.random() < prob
        ):
            half = n.dur_q / 2
            step_dir = rng.choice((-1, 1))
            cand_midi = _snap_pc_to_nearest_midi(n.midi + step_dir * 2, scale, min_midi, max_midi)
            if cand_midi == n.midi:
                cand_midi = _snap_pc_to_nearest_midi(n.midi + step_dir, scale, min_midi, max_midi)
            out.append(NoteEvent(n.offset_q, half, n.midi, False, False))
            out.append(NoteEvent(n.offset_q + half, half, cand_midi, False, False))
        else:
            out.append(copy.deepcopy(n))
    return out


def _transform_motif_notes(
    notes: List[NoteEvent],
    bar_len_q: Fraction,
    key: str,
    rng: random.Random,
    mode_choice: str,
    min_midi: int,
    max_midi: int,
) -> List[NoteEvent]:
    if not notes:
        return []
    scale = get_scale_pcs(key)
    out = copy.deepcopy(notes)

    if mode_choice == "shift":
        shift_semis = rng.choice((-4, -3, -2, 2, 3, 4, 5, -5))
        for n in out:
            n.midi = _snap_pc_to_nearest_midi(n.midi + shift_semis, scale, min_midi, max_midi)
            n.tied_from_prev = False
            n.tied_to_next = False
    elif mode_choice == "invert":
        pivot = sum(n.midi for n in out) // len(out)
        for n in out:
            mirrored = 2 * pivot - n.midi
            n.midi = _snap_pc_to_nearest_midi(mirrored, scale, min_midi, max_midi)
            n.tied_from_prev = False
            n.tied_to_next = False
    elif mode_choice == "retrograde":
        durs = [n.dur_q for n in out]
        midis = [n.midi for n in reversed(out)]
        cursor = out[0].offset_q
        rebuilt: List[NoteEvent] = []
        for d, m in zip(durs, midis):
            if cursor + d <= bar_len_q:
                rebuilt.append(NoteEvent(cursor, d, m, False, False))
                cursor += d
        out = rebuilt
    return out


def _synthesize_bar_melody(
    chords: List[ChordEvent],
    bar_len_q: Fraction,
    key: str,
    bucket_bars: List[Tuple[str, Fraction, List[NoteEvent]]],
    rng: random.Random,
    min_midi: int,
    max_midi: int,
) -> List[NoteEvent]:
    scale = get_scale_pcs(key)
    compatible = [b for b in bucket_bars if b[1] == bar_len_q and b[2]]
    if compatible:
        _, _, src_notes = rng.choice(compatible)
        rhythm_template = [(n.offset_q, n.dur_q) for n in src_notes]
    else:
        rhythm_template = []
        cur = Fraction(0, 1)
        while cur < bar_len_q:
            d = rng.choice((Fraction(1, 2), Fraction(1, 2), Fraction(1, 1)))
            if cur + d > bar_len_q:
                d = bar_len_q - cur
            rhythm_template.append((cur, d))
            cur += d

    center = (min_midi + max_midi) // 2
    cur_midi = _snap_pc_to_nearest_midi(
        center,
        chord_tones_pcs(_active_chord_at(chords, Fraction(0, 1), key)),
        min_midi,
        max_midi,
    )
    out: List[NoteEvent] = []
    for off_q, dur_q in rhythm_template:
        step = rng.choices([-4, -2, -1, 0, 1, 2, 4], weights=[1, 3, 4, 2, 4, 3, 1])[0]
        cur_midi = _snap_pc_to_nearest_midi(cur_midi + step, scale, min_midi, max_midi)
        out.append(NoteEvent(offset_q=off_q, dur_q=dur_q, midi=cur_midi))
    return out


def remix_measures(
    measures: List[Measure],
    remix_pct: int,
    remix_mode: str,
    bucket: SongBucket,
    seed: int,
) -> List[Measure]:
    if remix_pct <= 0 or not measures:
        return copy.deepcopy(measures)

    pct = max(0, min(100, remix_pct))
    p = pct / 100.0
    rng = random.Random(seed)
    out = copy.deepcopy(measures)

    do_harmony = remix_mode in ("Balanced (Theory + Bucket)", "Bucket Shuffle Only", "Harmony Only (Keep Melody)")
    do_melody = remix_mode in ("Balanced (Theory + Bucket)", "Bucket Shuffle Only", "Melody Only (Keep Chords)")
    bucket_only = remix_mode == "Bucket Shuffle Only"

    if do_harmony:
        n_bars = len(out)
        if bucket_only and bucket.chord_bars:
            for m in out:
                if m.chords and rng.random() < p:
                    src_k, src_chords = rng.choice(bucket.chord_bars)
                    delta = semitone_delta_between_keys(src_k, m.key)
                    new_chords = [
                        ChordEvent(ch.offset_q, transpose_chord_symbol(ch.symbol, delta, m.key))
                        for ch in src_chords
                        if ch.offset_q < m.length_q
                    ]
                    if new_chords:
                        m.chords = new_chords
        else:
            for idx, m in enumerate(out):
                if not m.chords:
                    continue
                is_phrase_end = (idx == n_bars - 1) or ((idx + 1) % 4 == 0)
                if pct <= 25:
                    for ch in m.chords:
                        if rng.random() < p * 1.4:
                            ch.symbol = _colorize_chord(ch.symbol, m.key, rng)
                elif pct <= 65:
                    if rng.random() < (p - 0.15) and bucket.chord_bars and not is_phrase_end:
                        src_k, src_chords = rng.choice(bucket.chord_bars)
                        delta = semitone_delta_between_keys(src_k, m.key)
                        m.chords = [
                            ChordEvent(ch.offset_q, transpose_chord_symbol(ch.symbol, delta, m.key))
                            for ch in src_chords
                            if ch.offset_q < m.length_q
                        ] or m.chords
                    else:
                        for ch in m.chords:
                            if rng.random() < p:
                                ch.symbol = _substitute_chord(ch.symbol, m.key, rng, allow_tritone=(pct >= 50))
                else:
                    scale = get_scale_pcs(m.key)
                    table = _diatonic_chord_table(m.key)
                    if is_phrase_end:
                        func = "D" if (idx < n_bars - 1) else rng.choice(("T", "D"))
                    else:
                        func = ("T", "S", "D")[idx % 3] if rng.random() < 0.7 else rng.choice(("T", "S", "D"))
                    deg_idx, qual = rng.choice(table[func])
                    new_sym = spell_chord_symbol(scale[deg_idx], qual, None, m.key)
                    if len(m.chords) > 1 and rng.random() < 0.6:
                        for c_i, ch in enumerate(m.chords):
                            sub_f = func if c_i == 0 else rng.choice(("T", "S", "D"))
                            d_i, q_i = rng.choice(table[sub_f])
                            ch.symbol = spell_chord_symbol(scale[d_i], q_i, None, m.key)
                    else:
                        m.chords = [ChordEvent(offset_q=Fraction(0, 1), symbol=new_sym)]

    if do_melody:
        for m in out:
            for is_vocal in (True, False):
                notes = m.vocal_notes if is_vocal else m.ins_notes
                if not notes:
                    continue
                b_pool = bucket.vocal_bars if is_vocal else bucket.ins_bars
                min_m = bucket.vocal_min_midi if is_vocal else bucket.ins_min_midi
                max_m = bucket.vocal_max_midi if is_vocal else bucket.ins_max_midi

                if bucket_only:
                    if b_pool and rng.random() < p:
                        compat = [b for b in b_pool if b[1] == m.length_q] or b_pool
                        src_k, _, src_notes = rng.choice(compat)
                        delta = semitone_delta_between_keys(src_k, m.key)
                        notes = [
                            NoteEvent(
                                sn.offset_q,
                                min(sn.dur_q, m.length_q - sn.offset_q),
                                max(min_m, min(max_m, sn.midi + delta)),
                                False,
                                False,
                            )
                            for sn in src_notes
                            if sn.offset_q < m.length_q
                        ]
                else:
                    if pct <= 25:
                        notes = _ornament_notes(notes, m.key, p * 1.2, rng, min_m, max_m)
                        if rng.random() < p * 0.6:
                            notes = _transform_motif_notes(notes, m.length_q, m.key, rng, "shift", min_m, max_m)
                    elif pct <= 65:
                        if rng.random() < p and b_pool:
                            compat = [b for b in b_pool if b[1] == m.length_q] or b_pool
                            src_k, _, src_notes = rng.choice(compat)
                            delta = semitone_delta_between_keys(src_k, m.key)
                            notes = [
                                NoteEvent(
                                    sn.offset_q,
                                    min(sn.dur_q, m.length_q - sn.offset_q),
                                    max(min_m, min(max_m, sn.midi + delta)),
                                    False,
                                    False,
                                )
                                for sn in src_notes
                                if sn.offset_q < m.length_q
                            ]
                        if rng.random() < p:
                            op = rng.choice(("shift", "invert", "retrograde"))
                            notes = _transform_motif_notes(notes, m.length_q, m.key, rng, op, min_m, max_m)
                        notes = _ornament_notes(notes, m.key, p * 0.4, rng, min_m, max_m)
                    else:
                        if rng.random() < p:
                            notes = _synthesize_bar_melody(
                                m.chords, m.length_q, m.key, b_pool, rng, min_m, max_m
                            )
                        else:
                            op = rng.choice(("invert", "retrograde", "shift"))
                            notes = _transform_motif_notes(notes, m.length_q, m.key, rng, op, min_m, max_m)

                if not bucket_only or do_harmony:
                    notes = _align_notes_to_harmony(
                        notes, m.chords, m.key, m.meter_num, m.meter_den, min_m, max_m
                    )

                if is_vocal:
                    m.vocal_notes = notes
                else:
                    m.ins_notes = notes

    for m in out:
        for n in m.vocal_notes + m.ins_notes:
            n.tied_from_prev = False
            n.tied_to_next = False

    return out


def _clear_boundary_ties(sections: List[Section]) -> None:
    if not sections:
        return
    last_sec = next((s for s in reversed(sections) if s.measures), None)
    if last_sec and last_sec.measures:
        for n in last_sec.measures[-1].vocal_notes + last_sec.measures[-1].ins_notes:
            n.tied_to_next = False
    first_sec = next((s for s in sections if s.measures), None)
    if first_sec and first_sec.measures:
        for n in first_sec.measures[0].vocal_notes + first_sec.measures[0].ins_notes:
            n.tied_from_prev = False


def trim_sections_to_duration(
    sections: List[Section],
    target_sec: float,
    bpm: int,
) -> List[Section]:
    if not sections or target_sec <= 0:
        return copy.deepcopy(sections)

    work = copy.deepcopy(sections)
    cur_sec = compute_sections_duration(work, bpm)
    if cur_sec <= target_sec + 0.5:
        return work

    sec_per_q = 60.0 / max(20, bpm)

    held_outro: Optional[Section] = None
    if len(work) >= 2 and "outro" in work[-1].label.lower():
        outro_dur = compute_sections_duration([work[-1]], bpm)
        if outro_dur < target_sec:
            held_outro = work.pop()

    def total_dur() -> float:
        return compute_sections_duration(work + ([held_outro] if held_outro else []), bpm)

    while work and total_dur() > target_sec + 0.25:
        last_sec = work[-1]
        if not last_sec.measures:
            work.pop()
            continue

        sec_dur = compute_sections_duration([last_sec], bpm)
        without_last_dur = total_dur() - sec_dur

        if len(work) > 1 and without_last_dur >= target_sec:
            work.pop()
            continue

        base_dur = without_last_dur
        acc_s = 0.0
        kept: List[Measure] = []
        min_bars = 1 if (len(work) == 1 and held_outro is None) else 0
        for idx, m in enumerate(last_sec.measures):
            m_s = float(m.length_q) * sec_per_q
            if idx < min_bars:
                kept.append(m)
                acc_s += m_s
                continue
            if abs((base_dur + acc_s + m_s) - target_sec) <= abs((base_dur + acc_s) - target_sec):
                kept.append(m)
                acc_s += m_s
            else:
                break

        if kept:
            last_sec.measures = kept
        else:
            work.pop()
        break

    if held_outro is not None:
        work.append(held_outro)

    _clear_boundary_ties(work)
    return work


def extend_sections_to_duration(
    sections: List[Section],
    target_sec: float,
    bpm: int,
    bucket: SongBucket,
    remix_mode: str,
    extension_remix_pct: int,
    seed: int,
    allow_trim: bool = True,
) -> List[Section]:
    if not sections or target_sec <= 0:
        return copy.deepcopy(sections)

    cur_sec = compute_sections_duration(sections, bpm)
    if cur_sec > target_sec + 0.5:
        if allow_trim:
            return trim_sections_to_duration(sections, target_sec, bpm)
        return copy.deepcopy(sections)
    if cur_sec >= target_sec - 0.5:
        return copy.deepcopy(sections)

    sec_per_q = 60.0 / max(20, bpm)
    work = copy.deepcopy(sections)

    held_outro: Optional[Section] = None
    if len(work) >= 2 and "outro" in work[-1].label.lower():
        held_outro = work.pop()

    pool = [s for s in work if "intro" not in s.label.lower()]
    if not pool:
        pool = list(work)

    pool_idx = 0
    ext_counter = 0
    while compute_sections_duration(work + ([held_outro] if held_outro else []), bpm) < target_sec and ext_counter < 64:
        src_sec = pool[pool_idx % len(pool)]
        pool_idx += 1
        ext_counter += 1
        if not src_sec.measures:
            continue

        cur_with_outro = compute_sections_duration(work + ([held_outro] if held_outro else []), bpm)
        remaining_s = target_sec - cur_with_outro
        if remaining_s <= 0.25:
            break

        cand = copy.deepcopy(src_sec)
        cand_dur_s = compute_sections_duration([cand], bpm)

        if cand_dur_s > remaining_s:
            kept: List[Measure] = []
            acc_s = 0.0
            for m in cand.measures:
                m_s = float(m.length_q) * sec_per_q
                if abs((acc_s + m_s) - remaining_s) <= abs(acc_s - remaining_s):
                    kept.append(m)
                    acc_s += m_s
                else:
                    break
            if kept:
                cand.measures = kept
                for n in cand.measures[-1].vocal_notes + cand.measures[-1].ins_notes:
                    n.tied_to_next = False
            else:
                break

        if extension_remix_pct > 0:
            cand.measures = remix_measures(
                cand.measures,
                remix_pct=extension_remix_pct,
                remix_mode=remix_mode,
                bucket=bucket,
                seed=seed + 70000 + ext_counter * 1013,
            )
        work.append(cand)

    if held_outro is not None:
        work.append(held_outro)

    _clear_boundary_ties(work)
    return work


def validate_abc_dialect(abc_text: str) -> Tuple[bool, List[str]]:
    warnings: List[str] = []
    if not abc_text or not abc_text.strip():
        return False, ["Empty ABC output."]

    parsed = parse_abc(abc_text)
    if not parsed.sections:
        return False, ["No musical sections parsed."]

    unit_q = Fraction(4, parsed.unit_denom)
    for s_idx, sec in enumerate(parsed.sections):
        for m_idx, m in enumerate(sec.measures):
            expected_q = m.length_q
            for voice_name, n_list in (("Vocal", m.vocal_notes), ("Ins", m.ins_notes)):
                if n_list:
                    max_end = max(n.offset_q + n.dur_q for n in n_list)
                    if max_end > expected_q:
                        warnings.append(
                            f"Section {s_idx+1} ({sec.label}) bar {m_idx+1} {voice_name} overflows meter."
                        )
                for n in n_list:
                    units = n.dur_q / unit_q
                    if units.denominator != 1:
                        warnings.append(
                            f"Non-integer unit duration in {sec.label} bar {m_idx+1} {voice_name}."
                        )
            for ch in m.chords:
                if parse_chord_symbol(ch.symbol) is None:
                    warnings.append(f"Non-standard chord symbol '{ch.symbol}' in {sec.label} bar {m_idx+1}.")

    last_bar_notes_v = parsed.sections[-1].measures[-1].vocal_notes
    last_bar_notes_i = parsed.sections[-1].measures[-1].ins_notes
    if any(n.tied_to_next for n in last_bar_notes_v + last_bar_notes_i):
        warnings.append("Trailing unresolved tie at end of song.")

    return len(warnings) == 0, warnings[:10]


def analyze_abc_import(abc_text: str, clip_mode: bool = True) -> Dict[str, Any]:
    """Parse ABC and report SheetSage2/Yue2/ACE-safe strict mismatches.

    The parser stays permissive; this analyzer is used at import boundaries so
    users can review non-conforming notation before a best-effort import.
    """
    text = str(abc_text or "").replace("\r\n", "\n").replace("\r", "\n")
    mismatches: List[Dict[str, str]] = []

    def add_mismatch(code: str, message: str) -> None:
        for item in mismatches:
            if item.get("code") == code and item.get("message") == message:
                return
        mismatches.append({"code": code, "message": message})

    if not text.strip():
        return {"valid": False, "error": "ABC text is empty.", "strict_ok": False, "mismatches": []}

    header_fields = set()
    seen_k = False
    body_started = False
    section_markers: List[str] = []
    active_voice_names: List[str] = []
    cur_voice = "Vocal"
    cur_meter = (4, 4)
    cur_unit = 32
    section_idx = 0
    voice_bar_counts = {"Vocal": 0, "Ins": 0}
    chord_bars = {"Vocal": set(), "Ins": set()}

    for raw_line in text.split("\n"):
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith("%%"):
            add_mismatch("directive", f"ABC directive lines are not supported: {line[:48]}")
            continue
        if line.startswith("%"):
            cb = line[1:].strip()
            if cb:
                section_idx += 1
                if seen_k or body_started:
                    section_markers.append(cb.lower())
                    voice_bar_counts = {"Vocal": 0, "Ins": 0}
                    chord_bars = {"Vocal": set(), "Ins": set()}
            continue

        fm = re.match(r"^([A-Za-z]):(.*)$", line)
        if fm:
            up = fm.group(1).upper()
            rest = fm.group(2)
            if up in ("X", "T", "M", "L", "Q", "R", "C", "N", "O", "S", "H", "B", "D", "F", "G", "I", "U", "P", "V", "W", "K"):
                if up == "X":
                    if "X" in header_fields or seen_k or body_started:
                        add_mismatch("multiple_tunes", "Multiple tunes in one ABC file are not supported (expected one X: tune).")
                    header_fields.add("X")
                elif up == "T":
                    if seen_k or body_started:
                        add_mismatch("unsupported_field", "Header fields inside the music body are not supported.")
                elif up == "M":
                    header_fields.add("M")
                    cur_meter = _parse_meter(rest)
                elif up == "L":
                    header_fields.add("L")
                    cur_unit = _parse_unit_len(rest)
                elif up == "Q":
                    header_fields.add("Q")
                elif up == "K":
                    header_fields.add("K")
                    seen_k = True
                    body_started = True
                elif up == "V":
                    vraw = rest.strip().split()[0] if rest.strip() else ""
                    vlow = vraw.lower()
                    has_attrs = ("clef=" in rest.lower()) or ("name=" in rest.lower()) or ("snm=" in rest.lower())
                    if vlow and not (vlow.startswith(("ins", "inst")) or vlow in ("vocal", "voice", "vox")):
                        add_mismatch(
                            "unsupported_voice",
                            f"Unsupported voice '{vraw}' — only Vocal and Ins are supported (extra voices are not preserved).",
                        )
                    if has_attrs:
                        continue
                    active_voice_names.append(vraw)
                    cur_voice = "Ins" if vlow.startswith(("ins", "inst")) else "Vocal"
                    body_started = True
                elif up in ("W",):
                    add_mismatch("lyrics_line", f"Lyrics line {up}: is not supported (use separate lyrics input instead).")
                elif up in ("I", "U", "P"):
                    add_mismatch("unsupported_field", f"ABC {up}: field is not supported in the SheetSage2-compatible subset.")
                else:
                    if seen_k or body_started:
                        add_mismatch("unsupported_field", f"Header field {up}: inside the music body is not supported.")
                continue

        music_line = line.split("%", 1)[0].strip()
        if not music_line:
            continue
        body_started = True
        clean = re.sub(r'"[^"]*"', '""', music_line)
        if re.search(r"\|:|:\||::", clean):
            add_mismatch("repeat", "Repeat signs (|: :| ::) are not supported — write the bars out linearly.")
        if re.search(r"\[\d", clean):
            add_mismatch("volta", "Volta/ending brackets ([1, [2 ...) are not supported.")
        if re.search(r"\(\d", clean):
            add_mismatch("tuplet", "Tuplets like (3... are not supported.")
        if re.search(r"\{[^}]*\}", clean):
            add_mismatch("grace", "Grace notes { ... } are not supported.")
        if re.search(r"![^!]*!", clean) or re.search(r"\+[^+\s][^+]*\+", clean):
            add_mismatch("decoration", "Decorations (!...!, +...+) are not supported.")
        for im in re.finditer(r"\[([A-Za-z]):", clean):
            if im.group(1).upper() not in ("K", "M"):
                add_mismatch("inline_field", f"Inline field [{im.group(1)}:...] is not supported (only [K:]/[M:] are handled).")
        if re.search(r"\[[A-Ga-g]", clean):
            add_mismatch("bracket_chord", "Bracketed simultaneous note chords like [CEG] are not supported — use quoted chord symbols.")
        if re.search(r"(^|[\s|])x(?=\d|[\s|/])", clean):
            add_mismatch("invisible_rest", "Invisible rests 'x' are not supported — use z rests.")
        if re.search(r"[<>]", clean):
            add_mismatch("broken_rhythm", "Broken-rhythm symbols '>' / '<' are not supported.")

        for tok_raw in music_line.split("|"):
            tok = tok_raw.strip()
            if not tok:
                continue
            z_full = re.fullmatch(r"Z(\d+)?", tok)
            if z_full:
                cnt = int(z_full.group(1) or "1")
                voice_bar_counts[cur_voice] += cnt
                continue
            total_units = Fraction(0, 1)
            has_chord = False
            pos = 0
            for m in _NOTE_OR_REST_RE.finditer(tok):
                if m.start() > pos:
                    gap = tok[pos:m.start()].strip()
                    if gap:
                        add_mismatch("unsupported_syntax", f"Unsupported ABC characters in music: {gap[:24]!r}")
                pos = m.end()
                if m.group("chord") is not None:
                    has_chord = True
                    continue
                if m.group("inline") is not None:
                    inl = m.group("inline").strip()
                    if inl.startswith("M:"):
                        cur_meter = _parse_meter(inl[2:])
                    continue
                if m.group("fullrest") is not None:
                    total_units = Fraction(cur_meter[0] * cur_unit, cur_meter[1])
                    continue
                if m.group("rest") is not None:
                    mult = Fraction(int(m.group("restdur") or "1"), 1)
                    if m.group("restfrac"):
                        mult /= int(m.group("restfrac")[1:])
                    total_units += mult
                    continue
                if m.group("pitch") is not None:
                    mult = Fraction(int(m.group("dur") or "1"), 1)
                    if m.group("frac"):
                        mult /= int(m.group("frac")[1:])
                    total_units += mult
            if pos < len(tok):
                gap = tok[pos:].strip()
                if gap:
                    add_mismatch("unsupported_syntax", f"Unsupported ABC characters in music: {gap[:24]!r}")
            expected = Fraction(cur_meter[0] * cur_unit, cur_meter[1])
            voice_bar_counts[cur_voice] += 1
            bar_no = voice_bar_counts[cur_voice]
            if total_units != expected:
                kind = "incomplete" if total_units < expected else "overfull"
                add_mismatch(
                    "bar_duration",
                    f"{cur_voice} bar {bar_no} is {kind}: {float(total_units):g}/{float(expected):g} L-units "
                    "(write complete bars using z rests).",
                )
            if has_chord:
                chord_bars[cur_voice].add((section_idx, bar_no))

    for field in ("X", "M", "L", "Q", "K"):
        if field not in header_fields:
            add_mismatch(
                "missing_header",
                f"Missing required {field}: header field (SheetSage2-compatible ABC expects X, M, L, Q and K).",
            )
    if clip_mode and len(section_markers) > 1:
        add_mismatch(
            "multiple_sections",
            f"Clip import accepts one tune and one section; found {len(section_markers)} % section markers. "
            "Use whole-song ABC import or remove extra section labels.",
        )

    section_conflicts = sorted(chord_bars["Vocal"] & chord_bars["Ins"])
    if section_conflicts:
        labels = ", ".join(f"bar {b}" for _, b in section_conflicts[:6])
        add_mismatch(
            "chord_voice_conflict",
            f"Chord symbols appear on both Vocal and Ins in the same bar ({labels}). "
            "Keep quoted chord symbols on only one voice per bar.",
        )

    parsed = parse_abc(text)
    if not parsed.sections or not any(len(sec.measures) > 0 for sec in parsed.sections):
        return {
            "valid": False,
            "error": "No musical sections or bars could be parsed from this ABC.",
            "strict_ok": False,
            "mismatches": mismatches,
            "warnings": [m["message"] for m in mismatches],
        }

    unlabeled = len(active_voice_names) == 0
    if unlabeled:
        for sec in parsed.sections:
            for m in sec.measures:
                if m.vocal_notes:
                    m.ins_notes.extend(m.vocal_notes)
                    m.vocal_notes = []

    _, dialect_warnings = validate_abc_dialect(text)
    for w in dialect_warnings:
        add_mismatch("dialect_warning", w)

    all_measures: List[Measure] = [m for sec in parsed.sections for m in sec.measures]
    bars_json = measures_to_json_bars(all_measures, bpm_fallback=parsed.bpm or 120)
    ins_count = sum(len(m.ins_notes) for m in all_measures)
    vocal_count = sum(len(m.vocal_notes) for m in all_measures)
    chord_count = sum(len(m.chords) for m in all_measures)
    first_m = all_measures[0] if all_measures else None
    meter_num = first_m.meter_num if first_m else parsed.meter_num
    meter_den = first_m.meter_den if first_m else parsed.meter_den
    key = normalize_key_name(first_m.key) if first_m else normalize_key_name(parsed.key)

    return {
        "valid": True,
        "strict_ok": len(mismatches) == 0,
        "mismatches": mismatches,
        "warnings": [m["message"] for m in mismatches],
        "title": parsed.title,
        "bpm": int(parsed.bpm or 120),
        "meter": f"{meter_num}/{meter_den}",
        "meter_num": meter_num,
        "meter_den": meter_den,
        "key": key,
        "sections": len(parsed.sections),
        "bars": len(all_measures),
        "bars_json": bars_json,
        "counts": {
            "instrumental_notes": ins_count,
            "vocal_notes": vocal_count,
            "chords": chord_count,
            "bars": len(all_measures),
        },
        "section_markers": section_markers,
        "voice_labels": active_voice_names,
        "routed_unlabeled_to_ins": unlabeled,
    }


def normalize_abc_import(abc_text: str, clip_mode: bool = True) -> Dict[str, Any]:
    """Apply safe, previewable fixes for strict-import mismatches.

    Safe fixes: drop %% / I: directives and w:/W: lyric lines, strip decorations
    and unsupported inline fields, normalize chord spellings, quantize
    non-integer L-unit durations, and pad incomplete bars with z rests.
    Ambiguous constructs (repeats, tuplets, grace notes, extra voices, bracket
    chords, etc.) are left untouched and reported as remaining mismatches.
    """
    original = analyze_abc_import(abc_text, clip_mode=clip_mode)
    if not original.get("valid", False):
        return {
            **original,
            "abc_text": "",
            "changed": False,
            "changes": [],
            "remaining_mismatches": original.get("mismatches", []),
            "original_mismatches": original.get("mismatches", []),
        }

    text = str(abc_text or "").replace("\r\n", "\n").replace("\r", "\n")
    stats = {
        "lyrics_lines": 0,
        "directive_lines": 0,
        "decorations": 0,
        "inline_fields": 0,
        "chord_spellings": 0,
        "quantized_durations": 0,
        "padded_bars": 0,
    }
    cur_meter = (4, 4)
    cur_unit = 32
    cur_key = "C"

    def normalize_chords_in_text(s: str) -> str:
        parts = re.split(r'("[^"]*")', s)
        for i in range(1, len(parts), 2):
            inner = parts[i][1:-1].strip()
            parsed = parse_chord_symbol(inner)
            if parsed is not None:
                new_sym = spell_chord_symbol(parsed[0], parsed[1], parsed[2], cur_key)
                if new_sym != inner:
                    stats["chord_spellings"] += 1
                    parts[i] = f'"{new_sym}"'
        return "".join(parts)

    def strip_unquoted(s: str, fn) -> str:
        parts = re.split(r'("[^"]*")', s)
        for i in range(0, len(parts), 2):
            parts[i] = fn(parts[i])
        return "".join(parts)

    def strip_decorations(s: str) -> str:
        def clean(seg: str) -> str:
            for pat in (r"![^!]*!", r"\+[^+]*\+"):
                seg, cnt = re.subn(pat, "", seg)
                stats["decorations"] += cnt
            return seg
        return strip_unquoted(s, clean)

    def strip_inline_fields(s: str) -> str:
        def clean(seg: str) -> str:
            def repl(m: re.Match) -> str:
                if m.group(1).upper() in ("K", "M"):
                    return m.group(0)
                stats["inline_fields"] += 1
                return ""
            return re.sub(r"\[([A-Za-z]):[^\]]*\]", repl, seg)
        return strip_unquoted(s, clean)

    def quantize_units(units: Fraction) -> int:
        if units.denominator == 1:
            return int(units)
        return max(1, int(math.floor(float(units) + 0.5)))

    def normalize_bar_token(tok: str) -> str:
        nonlocal cur_meter
        if re.fullmatch(r"Z(\d+)?", tok):
            return tok
        unquoted = re.sub(r'"[^"]*"', '""', tok)
        check = re.sub(r"\[[KM]:[^\]]*\]", "", unquoted)
        if re.search(r"[:{}\[\]]|[<>]|\(\d|(^|[\s|])x(?=\d|[\s|/])", check):
            # Unsupported construct in this bar: leave its timing untouched so
            # the remaining mismatch stays visible after normalization.
            return tok

        out_parts: List[str] = []
        pos = 0
        total_units = Fraction(0, 1)
        for m in _NOTE_OR_REST_RE.finditer(tok):
            if m.start() > pos:
                out_parts.append(tok[pos:m.start()])
            pos = m.end()
            orig = m.group(0)
            if m.group("chord") is not None:
                out_parts.append(orig)
                continue
            if m.group("inline") is not None:
                inl = m.group("inline").strip()
                if inl.startswith("M:"):
                    cur_meter = _parse_meter(inl[2:])
                out_parts.append(orig)
                continue
            if m.group("fullrest") is not None:
                total_units = Fraction(cur_meter[0] * cur_unit, cur_meter[1])
                out_parts.append(orig)
                continue
            if m.group("rest") is not None:
                dur = Fraction(int(m.group("restdur") or "1"), 1)
                if m.group("restfrac"):
                    dur /= int(m.group("restfrac")[1:])
                new_units = quantize_units(dur)
                if new_units != dur:
                    stats["quantized_durations"] += 1
                total_units += Fraction(new_units, 1)
                out_parts.append("z" + ("" if new_units == 1 else str(new_units)))
                continue
            if m.group("pitch") is not None:
                dur = Fraction(int(m.group("dur") or "1"), 1)
                if m.group("frac"):
                    dur /= int(m.group("frac")[1:])
                new_units = quantize_units(dur)
                if new_units != dur:
                    stats["quantized_durations"] += 1
                total_units += Fraction(new_units, 1)
                acc = m.group("acc") or ""
                pitch = m.group("pitch")
                octv = m.group("oct") or ""
                tie = m.group("tie") or ""
                out_parts.append(f"{acc}{pitch}{octv}{'' if new_units == 1 else str(new_units)}{tie}")
                continue
            out_parts.append(orig)
        if pos < len(tok):
            out_parts.append(tok[pos:])

        expected = Fraction(cur_meter[0] * cur_unit, cur_meter[1])
        if total_units < expected:
            remainder = expected - total_units
            if remainder > 0 and remainder.denominator == 1:
                out_parts.append(_format_duration_token("z", int(remainder), is_rest=True, tie_end=False))
                stats["padded_bars"] += 1
        return "".join(out_parts)

    out_lines: List[str] = []
    for raw_line in text.split("\n"):
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped:
            out_lines.append(line)
            continue
        if stripped.startswith("%%") or stripped.upper().startswith("I:"):
            stats["directive_lines"] += 1
            continue
        if re.match(r"^[wW]:", stripped):
            stats["lyrics_lines"] += 1
            continue
        if stripped.startswith("%"):
            out_lines.append(line)
            continue
        fm = re.match(r"^([A-Za-z]):(.*)$", stripped)
        if fm:
            up = fm.group(1).upper()
            rest = fm.group(2)
            if up == "M":
                cur_meter = _parse_meter(rest)
            elif up == "L":
                cur_unit = _parse_unit_len(rest)
            elif up == "K":
                cur_key = normalize_key_name(rest.split("%", 1)[0].strip())
            out_lines.append(line)
            continue

        comment_pos = stripped.find("%")
        music = stripped[:comment_pos].strip() if comment_pos >= 0 else stripped
        suffix = stripped[comment_pos:] if comment_pos >= 0 else ""
        if not music:
            out_lines.append(line)
            continue
        music = strip_inline_fields(music)
        music = strip_decorations(music)
        music = normalize_chords_in_text(music)
        out_segs: List[str] = []
        for seg in music.split("|"):
            tok = seg.strip()
            out_segs.append(normalize_bar_token(tok) if tok else "")
        new_line = "|".join(out_segs)
        if comment_pos >= 0:
            new_line = (new_line + " " + suffix).strip()
        out_lines.append(new_line)

    normalized_text = "\n".join(out_lines).strip() + "\n"
    changes: List[str] = []
    if stats["directive_lines"]:
        changes.append(f"Removed {stats['directive_lines']} directive/instruction line(s) (%% / I:)")
    if stats["lyrics_lines"]:
        changes.append(f"Removed {stats['lyrics_lines']} lyric line(s) (w: / W:)")
    if stats["decorations"]:
        changes.append(f"Removed {stats['decorations']} decoration(s) (!...! / +...+)")
    if stats["inline_fields"]:
        changes.append(f"Removed {stats['inline_fields']} unsupported inline field(s)")
    if stats["chord_spellings"]:
        changes.append(f"Normalized {stats['chord_spellings']} chord symbol spelling(s)")
    if stats["quantized_durations"]:
        changes.append(f"Quantized {stats['quantized_durations']} non-integer duration(s) to the L-grid")
    if stats["padded_bars"]:
        changes.append(f"Padded {stats['padded_bars']} incomplete bar(s) with z rests")

    after = analyze_abc_import(normalized_text, clip_mode=clip_mode)
    result = dict(after)
    result.update({
        "abc_text": normalized_text,
        "changed": bool(changes),
        "changes": changes,
        "remaining_mismatches": after.get("mismatches", []),
        "original_mismatches": original.get("mismatches", []),
    })
    return result


def extract_playback_data(sections: List[Section], bpm: int) -> Dict:
    sec_per_q = 60.0 / max(20, bpm)
    cur_t = 0.0
    notes_ev: List[List] = []
    chords_ev: List[List] = []
    section_spans: List[Dict] = []

    for s_idx, sec in enumerate(sections):
        sec_start = cur_t
        for m in sec.measures:
            m_len_s = float(m.length_q) * sec_per_q
            if m.chords:
                for c_i, ch in enumerate(m.chords):
                    c_start = cur_t + float(ch.offset_q) * sec_per_q
                    next_off = m.chords[c_i + 1].offset_q if c_i + 1 < len(m.chords) else m.length_q
                    c_dur = max(0.05, float(next_off - ch.offset_q) * sec_per_q)
                    parsed = parse_chord_symbol(ch.symbol)
                    if parsed:
                        chords_ev.append([
                            round(c_start, 3),
                            round(c_dur, 3),
                            parsed[0],
                            list(CHORD_INTERVALS.get(parsed[1], (0, 4, 7))),
                        ])
            for n in m.vocal_notes:
                notes_ev.append([
                    round(cur_t + float(n.offset_q) * sec_per_q, 3),
                    round(float(n.dur_q) * sec_per_q, 3),
                    n.midi,
                    0,
                ])
            for n in m.ins_notes:
                notes_ev.append([
                    round(cur_t + float(n.offset_q) * sec_per_q, 3),
                    round(float(n.dur_q) * sec_per_q, 3),
                    n.midi,
                    1,
                ])
            cur_t += m_len_s
        section_spans.append({
            "index": s_idx,
            "label": sec.label,
            "start_s": round(sec_start, 3),
            "end_s": round(cur_t, 3),
            "bars": len(sec.measures),
        })

    return {
        "duration_sec": round(cur_t, 2),
        "notes": notes_ev[:4000],
        "chords": chords_ev[:1500],
        "section_spans": section_spans,
    }


def build_clip_pianoroll_preview(sec: Section) -> Dict:
    total_q = sum((m.length_q for m in sec.measures), Fraction(0, 1))
    if total_q <= 0:
        return {"bars": [], "v_notes": [], "i_notes": [], "min_midi": 60, "max_midi": 72}

    bars_info = []
    v_notes = []
    i_notes = []
    all_midis = []
    cur_q = Fraction(0, 1)

    for b_idx, m in enumerate(sec.measures):
        ch_str = " ".join(c.symbol for c in m.chords) if m.chords else "-"
        bars_info.append({"bar": b_idx + 1, "chords": ch_str})
        for n in m.vocal_notes:
            s_norm = round(float((cur_q + n.offset_q) / total_q), 4)
            d_norm = round(float(n.dur_q / total_q), 4)
            v_notes.append([s_norm, d_norm, n.midi])
            all_midis.append(n.midi)
        for n in m.ins_notes:
            s_norm = round(float((cur_q + n.offset_q) / total_q), 4)
            d_norm = round(float(n.dur_q / total_q), 4)
            i_notes.append([s_norm, d_norm, n.midi])
            all_midis.append(n.midi)
        cur_q += m.length_q

    return {
        "bars": bars_info,
        "v_notes": v_notes[:400],
        "i_notes": i_notes[:400],
        "min_midi": min(all_midis) if all_midis else 60,
        "max_midi": max(all_midis) if all_midis else 72,
    }


def summarize_score_for_ui(score: ParsedScore, source_id: str) -> Dict:
    sec_summaries = []
    for s_idx, sec in enumerate(score.sections):
        bar_summaries = []
        for b_idx, m in enumerate(sec.measures):
            chord_str = " ".join(c.symbol for c in m.chords) if m.chords else "-"
            bar_summaries.append({
                "bar": b_idx + 1,
                "meter": f"{m.meter_num}/{m.meter_den}",
                "key": m.key,
                "chords": chord_str,
                "vocal_count": len(m.vocal_notes),
                "ins_count": len(m.ins_notes),
            })
        sec_summaries.append({
            "section_idx": s_idx,
            "label": sec.label,
            "bar_count": len(sec.measures),
            "meter": f"{sec.measures[0].meter_num}/{sec.measures[0].meter_den}" if sec.measures else f"{score.meter_num}/{score.meter_den}",
            "key": sec.measures[0].key if sec.measures else score.key,
            "bars": bar_summaries,
        })

    return {
        "source_id": source_id,
        "tune_index": score.tune_index,
        "title": score.title,
        "meter": f"{score.meter_num}/{score.meter_den}",
        "unit_denom": score.unit_denom,
        "bpm": score.bpm,
        "key": score.key,
        "duration_sec": compute_sections_duration(score.sections, score.bpm),
        "sections": sec_summaries,
    }