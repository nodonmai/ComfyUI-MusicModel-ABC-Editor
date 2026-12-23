from __future__ import annotations

import math
import struct
from fractions import Fraction
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .abc_theory import (
    CANONICAL_MAJOR_BY_PC,
    CANONICAL_MINOR_BY_PC,
    CHORD_INTERVALS,
    ChordEvent,
    Measure,
    NoteEvent,
    ParsedScore,
    Section,
    choose_auto_unit_denom,
    parse_chord_symbol,
    spell_chord_symbol,
)

_KRUMHANSL_MAJOR = (6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88)
_KRUMHANSL_MINOR = (6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17)

_MIDI_SF_MAJOR = {
    -7: "Cb", -6: "Gb", -5: "Db", -4: "Ab", -3: "Eb", -2: "Bb", -1: "F",
    0: "C", 1: "G", 2: "D", 3: "A", 4: "E", 5: "B", 6: "F#", 7: "C#",
}
_MIDI_SF_MINOR = {
    -7: "Abm", -6: "Ebm", -5: "Bbm", -4: "Fm", -3: "Cm", -2: "Gm", -1: "Dm",
    0: "Am", 1: "Em", 2: "Bm", 3: "F#m", 4: "C#m", 5: "G#m", 6: "D#m", 7: "A#m",
}


def _midi_vlq(val: int) -> bytes:
    val = max(0, int(val))
    buf = [val & 0x7F]
    val >>= 7
    while val:
        buf.append((val & 0x7F) | 0x80)
        val >>= 7
    return bytes(reversed(buf))


def _read_vlq(data: bytes, pos: int, end: int) -> Tuple[int, int]:
    val = 0
    for _ in range(4):
        if pos >= end:
            break
        b = data[pos]
        pos += 1
        val = (val << 7) | (b & 0x7F)
        if not (b & 0x80):
            break
    return val, pos


def _midi_track_chunk(events: List[Tuple[int, int, bytes]]) -> bytes:
    events_sorted = sorted(events, key=lambda x: (x[0], x[1]))
    out = bytearray()
    prev_tick = 0
    for tick, _, msg in events_sorted:
        delta = max(0, tick - prev_tick)
        out.extend(_midi_vlq(delta))
        out.extend(msg)
        prev_tick = tick
    out.extend(b"\x00\xFF\x2F\x00")
    return b"MTrk" + struct.pack(">I", len(out)) + bytes(out)


def export_sections_to_midi_bytes(sections: Sequence[Section], bpm: int, title: str = "") -> bytes:
    ppq = 480
    meta_events: List[Tuple[int, int, bytes]] = []
    vocal_events: List[Tuple[int, int, bytes]] = []
    ins_events: List[Tuple[int, int, bytes]] = []
    chord_events: List[Tuple[int, int, bytes]] = []

    if title:
        t_bytes = title.encode("ascii", errors="replace")[:64]
        meta_events.append((0, 0, b"\xFF\x03" + _midi_vlq(len(t_bytes)) + t_bytes))

    us_per_q = max(150000, min(3000000, int(round(60_000_000 / max(20, bpm)))))
    meta_events.append((0, 0, b"\xFF\x51\x03" + us_per_q.to_bytes(3, "big")))

    vocal_events.append((0, 0, b"\xFF\x03\x0C" + b"Vocal Melody"))
    vocal_events.append((0, 2, bytes([0xC0, 52])))
    ins_events.append((0, 0, b"\xFF\x03\x0C" + b"Inst. Melody"))
    ins_events.append((0, 2, bytes([0xC1, 4])))
    chord_events.append((0, 0, b"\xFF\x03\x06" + b"Chords"))
    chord_events.append((0, 2, bytes([0xC2, 48])))

    cur_q = Fraction(0, 1)
    prev_meter: Optional[Tuple[int, int]] = None

    def collect_merged_notes(is_vocal: bool) -> List[Tuple[int, int, int]]:
        merged: List[Tuple[int, int, int]] = []
        q_cursor = Fraction(0, 1)
        open_note: Optional[Tuple[int, int]] = None
        for sec in sections:
            for m in sec.measures:
                n_list = m.vocal_notes if is_vocal else m.ins_notes
                for n in n_list:
                    s_tick = int(round(float((q_cursor + n.offset_q) * ppq)))
                    e_tick = int(round(float((q_cursor + n.offset_q + n.dur_q) * ppq)))
                    if e_tick <= s_tick:
                        continue
                    if n.tied_from_prev and open_note is not None and open_note[1] == n.midi:
                        s_tick = open_note[0]
                    elif open_note is not None:
                        merged.append((open_note[0], s_tick, open_note[1]))
                        open_note = None

                    if n.tied_to_next:
                        open_note = (s_tick, n.midi)
                    else:
                        merged.append((s_tick, e_tick, n.midi))
                        open_note = None
                q_cursor += m.length_q
        if open_note is not None:
            end_all = int(round(float(q_cursor * ppq)))
            if end_all > open_note[0]:
                merged.append((open_note[0], end_all, open_note[1]))
        return merged

    for sec in sections:
        if sec.measures:
            lbl = sec.label.encode("ascii", errors="replace")[:40]
            tick_sec = int(round(float(cur_q * ppq)))
            meta_events.append((tick_sec, 0, b"\xFF\x06" + _midi_vlq(len(lbl)) + lbl))
        for m in sec.measures:
            tick_m = int(round(float(cur_q * ppq)))
            if (m.meter_num, m.meter_den) != prev_meter:
                den_pow = max(0, int(round(math.log2(max(1, m.meter_den)))))
                meta_events.append((tick_m, 0, b"\xFF\x58\x04" + bytes([m.meter_num, den_pow, 24, 8])))
                prev_meter = (m.meter_num, m.meter_den)

            if m.chords:
                for c_i, ch in enumerate(m.chords):
                    c_start_q = cur_q + ch.offset_q
                    next_off = m.chords[c_i + 1].offset_q if c_i + 1 < len(m.chords) else m.length_q
                    c_end_q = cur_q + next_off
                    s_t = int(round(float(c_start_q * ppq)))
                    e_t = int(round(float(c_end_q * ppq)))
                    if e_t > s_t:
                        parsed = parse_chord_symbol(ch.symbol)
                        if parsed:
                            root_pc, qual, _ = parsed
                            ivs = CHORD_INTERVALS.get(qual, (0, 4, 7))
                            for iv in ivs:
                                pitch = 48 + ((root_pc + iv) % 12)
                                chord_events.append((s_t, 3, bytes([0x92, pitch, 64])))
                                chord_events.append((e_t, 1, bytes([0x82, pitch, 0])))
            cur_q += m.length_q

    for s_t, e_t, pitch in collect_merged_notes(is_vocal=True):
        p_c = max(0, min(127, pitch))
        vocal_events.append((s_t, 3, bytes([0x90, p_c, 96])))
        vocal_events.append((e_t, 1, bytes([0x80, p_c, 0])))

    for s_t, e_t, pitch in collect_merged_notes(is_vocal=False):
        p_c = max(0, min(127, pitch))
        ins_events.append((s_t, 3, bytes([0x91, p_c, 84])))
        ins_events.append((e_t, 1, bytes([0x81, p_c, 0])))

    tracks = [
        _midi_track_chunk(meta_events),
        _midi_track_chunk(ins_events),
        _midi_track_chunk(chord_events),
        _midi_track_chunk(vocal_events),
    ]
    header = b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), ppq)
    return header + b"".join(tracks)


def _detect_key_from_midis(notes_weighted: Sequence[Tuple[int, float]]) -> str:
    if not notes_weighted:
        return "C"
    hist = [0.0] * 12
    for midi, weight in notes_weighted:
        hist[midi % 12] += max(0.05, weight)
    best_key = "C"
    best_corr = -1e9
    for tonic in range(12):
        maj_score = sum(hist[(tonic + i) % 12] * _KRUMHANSL_MAJOR[i] for i in range(12))
        if maj_score > best_corr:
            best_corr = maj_score
            best_key = CANONICAL_MAJOR_BY_PC[tonic]
        min_score = sum(hist[(tonic + i) % 12] * _KRUMHANSL_MINOR[i] for i in range(12))
        if min_score > best_corr:
            best_corr = min_score
            best_key = CANONICAL_MINOR_BY_PC[tonic]
    return best_key


def _infer_chord_from_pcs(pc_weights: Dict[int, float], key: str) -> Optional[str]:
    if not pc_weights:
        return None
    best_sym: Optional[str] = None
    best_score = -1e9
    total_w = sum(pc_weights.values()) or 1.0
    for root in range(12):
        for qual in ("", "m", "7", "m7", "maj7", "sus4", "dim", "aug"):
            ivs = CHORD_INTERVALS[qual]
            chord_pcs = {(root + iv) % 12 for iv in ivs}
            in_w = sum(w for pc, w in pc_weights.items() if pc in chord_pcs)
            out_w = sum(w for pc, w in pc_weights.items() if pc not in chord_pcs)
            root_bonus = pc_weights.get(root, 0.0) * 0.25
            cov_bonus = sum(0.08 for pc in chord_pcs if pc in pc_weights)
            score = (in_w - out_w * 0.9) / total_w + root_bonus / total_w + cov_bonus - len(ivs) * 0.02
            if score > best_score:
                best_score = score
                best_sym = spell_chord_symbol(root, qual, None, key)
    return best_sym


def _flatten_to_monophonic_bar_notes(
    bar_notes: List[Tuple[Fraction, Fraction, int]],
    bar_len_q: Fraction,
) -> List[NoteEvent]:
    if not bar_notes:
        return []
    sorted_n = sorted(bar_notes, key=lambda x: (x[0], -x[2], -x[1]))
    grouped: List[Tuple[Fraction, Fraction, int]] = []
    for off, dur, midi in sorted_n:
        if grouped and grouped[-1][0] == off:
            continue
        grouped.append((off, dur, midi))

    out: List[NoteEvent] = []
    for idx, (off, dur, midi) in enumerate(grouped):
        if off >= bar_len_q:
            continue
        next_off = grouped[idx + 1][0] if idx + 1 < len(grouped) else bar_len_q
        clamped_dur = min(dur, next_off - off, bar_len_q - off)
        if clamped_dur > 0:
            out.append(NoteEvent(offset_q=off, dur_q=clamped_dur, midi=midi))
    return out


def _parse_midi_file(midi_bytes: bytes) -> Dict[str, Any]:
    if len(midi_bytes) < 14 or midi_bytes[:4] != b"MThd":
        raise ValueError("Invalid MIDI file: missing MThd header.")

    hdr_len = struct.unpack(">I", midi_bytes[4:8])[0]
    _fmt, num_tracks, division = struct.unpack(">HHH", midi_bytes[8:14])
    ppq = 480 if (division & 0x8000) else max(1, division)

    pos = 8 + hdr_len
    tracks: List[Dict[str, Any]] = []
    tempo_events: List[Tuple[int, int]] = []
    meter_events: List[Tuple[int, int, int]] = []
    key_events: List[Tuple[int, str]] = []
    marker_events: List[Tuple[int, str]] = []
    parsed_title = ""

    for t_idx in range(num_tracks):
        while pos + 8 <= len(midi_bytes) and midi_bytes[pos:pos + 4] != b"MTrk":
            skip_len = struct.unpack(">I", midi_bytes[pos + 4:pos + 8])[0]
            pos += 8 + skip_len
        if pos + 8 > len(midi_bytes):
            break

        trk_len = struct.unpack(">I", midi_bytes[pos + 4:pos + 8])[0]
        trk_start = pos + 8
        trk_end = min(len(midi_bytes), trk_start + trk_len)
        pos = trk_end

        cur_tick = 0
        running_status = 0
        trk_name = ""
        open_notes: Dict[Tuple[int, int], Tuple[int, int]] = {}
        finished_notes: List[Tuple[int, int, int, int]] = []
        percussion_note_count = 0

        p = trk_start
        while p < trk_end:
            delta, p = _read_vlq(midi_bytes, p, trk_end)
            cur_tick += delta
            if p >= trk_end:
                break

            b = midi_bytes[p]
            if b < 0x80:
                status = running_status
            else:
                status = b
                p += 1
                if status < 0xF0:
                    running_status = status

            if status == 0xFF:
                if p >= trk_end:
                    break
                meta_type = midi_bytes[p]
                p += 1
                m_len, p = _read_vlq(midi_bytes, p, trk_end)
                m_data = midi_bytes[p:min(trk_end, p + m_len)]
                p = min(trk_end, p + m_len)

                if meta_type == 0x2F:
                    break
                elif meta_type == 0x03:
                    txt = m_data.decode("utf-8", errors="ignore").strip()
                    if txt:
                        if not trk_name:
                            trk_name = txt
                        if t_idx == 0 and not parsed_title:
                            parsed_title = txt
                elif meta_type in (0x06, 0x01):
                    lbl = m_data.decode("utf-8", errors="ignore").strip().lower()
                    if lbl and len(lbl) <= 24 and not lbl.startswith("track"):
                        marker_events.append((cur_tick, lbl))
                elif meta_type == 0x51 and len(m_data) == 3:
                    us = int.from_bytes(m_data, "big")
                    if us > 0:
                        tempo_events.append((cur_tick, max(20, min(320, int(round(60_000_000 / us))))))
                elif meta_type == 0x58 and len(m_data) >= 2:
                    meter_events.append((cur_tick, max(1, m_data[0]), 2 ** min(5, m_data[1])))
                elif meta_type == 0x59 and len(m_data) == 2:
                    sf = struct.unpack("b", bytes([m_data[0]]))[0]
                    mi = m_data[1]
                    key_events.append((cur_tick, (_MIDI_SF_MINOR if mi == 1 else _MIDI_SF_MAJOR).get(sf, "C")))
            elif status in (0xF0, 0xF7):
                s_len, p = _read_vlq(midi_bytes, p, trk_end)
                p = min(trk_end, p + s_len)
            elif 0x80 <= status <= 0xEF:
                msg_type = status & 0xF0
                ch = status & 0x0F
                if msg_type in (0xC0, 0xD0):
                    if p < trk_end:
                        p += 1
                else:
                    if p + 1 >= trk_end:
                        break
                    d1 = midi_bytes[p]
                    d2 = midi_bytes[p + 1]
                    p += 2
                    if ch == 9:
                        if msg_type == 0x90 and d2 > 0:
                            percussion_note_count += 1
                        continue
                    if msg_type == 0x90 and d2 > 0:
                        key_nc = (ch, d1)
                        if key_nc in open_notes:
                            st, _ = open_notes[key_nc]
                            if cur_tick > st:
                                finished_notes.append((st, cur_tick, d1, ch))
                        open_notes[key_nc] = (cur_tick, d2)
                    elif msg_type == 0x80 or (msg_type == 0x90 and d2 == 0):
                        key_nc = (ch, d1)
                        if key_nc in open_notes:
                            st, _ = open_notes.pop(key_nc)
                            if cur_tick > st:
                                finished_notes.append((st, cur_tick, d1, ch))

        for (ch, pitch), (st, _) in open_notes.items():
            finished_notes.append((st, max(st + ppq // 4, cur_tick), pitch, ch))

        if finished_notes:
            by_ch: Dict[int, List[Tuple[int, int, int, int]]] = {}
            for note in finished_notes:
                by_ch.setdefault(int(note[3]), []).append(note)
            multi_ch = len(by_ch) > 1
            for ch in sorted(by_ch):
                base_nm = trk_name or f"Track {t_idx + 1}"
                suffix = f" [ch {ch + 1}]" if multi_ch else ""
                tracks.append({
                    "idx": len(tracks),
                    "name": f"{base_nm}{suffix}",
                    "notes": by_ch[ch],
                    "percussion_note_count": 0,
                })
        if percussion_note_count:
            if trk_name:
                perc_name = f"{trk_name} [drums]" if finished_notes else trk_name
            else:
                perc_name = f"Track {t_idx + 1} [drums]" if finished_notes else "Percussion"
            tracks.append({
                "idx": len(tracks),
                "name": perc_name,
                "notes": [],
                "percussion_note_count": percussion_note_count,
            })

    return {
        "ppq": ppq,
        "tracks": tracks,
        "tempo_events": tempo_events,
        "meter_events": meter_events,
        "key_events": key_events,
        "marker_events": marker_events,
        "title": parsed_title,
    }


def _midi_tick_to_q(tick: int, ppq: int) -> Fraction:
    return Fraction(max(0, int(round((tick / ppq) * 4.0))), 4)


def _midi_track_q_notes(tr: Dict[str, Any], ppq: int) -> List[Tuple[Fraction, Fraction, int]]:
    out: List[Tuple[Fraction, Fraction, int]] = []
    for st, et, pitch, _ch in tr.get("notes") or []:
        sq = _midi_tick_to_q(st, ppq)
        eq = _midi_tick_to_q(et, ppq)
        if eq <= sq:
            eq = sq + Fraction(1, 4)
        out.append((sq, eq - sq, pitch))
    return out


def _normalize_midi_track_role(raw: Any) -> str:
    s = str(raw or "").strip().lower()
    if s in ("ins", "inst", "instrumental", "melody", "lead", "instrument"):
        return "ins"
    if s in ("vocal", "voice", "vocals", "vox"):
        return "vocal"
    if s in ("chord", "chords", "harmony", "harmonies"):
        return "chords"
    return "ignore"


def inspect_midi_bytes(midi_bytes: bytes) -> Dict[str, Any]:
    parsed = _parse_midi_file(midi_bytes)
    ppq = parsed["ppq"]
    tempo_events = parsed["tempo_events"]
    meter_events = parsed["meter_events"]
    key_events = parsed["key_events"]
    marker_events = parsed["marker_events"]
    raw_tracks = parsed["tracks"]

    init_bpm = tempo_events[0][1] if tempo_events else 120
    init_meter = (meter_events[0][1], meter_events[0][2]) if meter_events else (4, 4)
    all_q_notes: List[Tuple[Fraction, Fraction, int]] = []
    for tr in raw_tracks:
        all_q_notes.extend(_midi_track_q_notes(tr, ppq))

    if key_events:
        init_key = key_events[0][1]
    else:
        init_key = _detect_key_from_midis([(p, float(d)) for _, d, p in all_q_notes])

    max_q = Fraction(4, 1)
    for sq, dq, _ in all_q_notes:
        if sq + dq > max_q:
            max_q = sq + dq
    bar_len_q = Fraction(init_meter[0] * 4, init_meter[1])
    num_bars = max(1, int(math.ceil(float(max_q / bar_len_q))))

    track_infos: List[Dict[str, Any]] = []
    for tr in raw_tracks:
        notes = tr.get("notes") or []
        perc_count = int(tr.get("percussion_note_count") or 0)
        if not notes and perc_count <= 0:
            continue
        channels = sorted({int(ch) for _, _, _, ch in notes})
        name = str(tr.get("name") or "").strip() or f"Track {tr['idx'] + 1}"
        nm = name.lower()
        if notes:
            pitches = [int(pitch) for _, _, pitch, _ in notes]
            pitch_min = min(pitches)
            pitch_max = max(pitches)
            avg_pitch = round(sum(pitches) / len(pitches), 2)
            onset_counts: Dict[int, int] = {}
            for st, _, _, _ in notes:
                onset_counts[st] = onset_counts.get(st, 0) + 1
            avg_poly = round(len(notes) / max(1, len(onset_counts)), 2)
            sweep: List[Tuple[int, int]] = []
            for st, et, _, _ in notes:
                sweep.append((st, 1))
                sweep.append((et, -1))
            sweep.sort(key=lambda x: (x[0], x[1]))
            cur_poly = max_poly = 0
            for _, delta in sweep:
                cur_poly += delta
                if cur_poly > max_poly:
                    max_poly = cur_poly
        else:
            pitch_min = pitch_max = None
            avg_pitch = None
            avg_poly = 0.0
            max_poly = 0

        if not notes:
            role = "ignore"
            reason = "Percussion-only track (channel 10 / drums) — skipped in ABC lanes."
        elif any(k in nm for k in ("vocal", "voice", "vox", "sing", "lyric")):
            role = "vocal"
            reason = "Track name suggests a vocal melody."
        elif any(k in nm for k in ("chord", "harmony", "pad", "str", "organ", "comp")):
            role = "chords"
            reason = "Track name suggests chord/harmony material — used for chord symbols."
        elif any(k in nm for k in ("drum", "perc", "kit", "snare", "kick", "hat")):
            role = "ignore"
            reason = "Track name suggests percussion/housekeeping."
        elif any(k in nm for k in ("ins", "inst", "melody", "lead", "piano", "guitar", "synth", "flute", "bass")):
            role = "ins"
            reason = "Track name suggests an instrumental/melodic line."
        elif avg_poly >= 1.8:
            role = "chords"
            reason = f"Polyphonic material ({avg_poly} notes/onset) — better suited for chord symbols."
        else:
            role = "ins"
            reason = "Monophonic/melodic material — suitable for the Instrumental lane."

        track_infos.append({
            "idx": int(tr["idx"]),
            "name": name,
            "note_count": len(notes),
            "percussion_note_count": perc_count,
            "is_percussion_only": len(notes) == 0 and perc_count > 0,
            "channels": channels,
            "pitch_min": pitch_min,
            "pitch_max": pitch_max,
            "avg_pitch": avg_pitch,
            "avg_polyphony": avg_poly,
            "max_polyphony": max_poly,
            "suggested_role": role,
            "role_reason": reason,
        })

    return {
        "title": parsed["title"],
        "bpm": init_bpm,
        "meter": f"{init_meter[0]}/{init_meter[1]}",
        "meter_num": init_meter[0],
        "meter_den": init_meter[1],
        "key": init_key,
        "bars": num_bars,
        "duration_sec": round(float(max_q) * 60.0 / max(1, init_bpm), 2),
        "marker_count": len(marker_events),
        "track_count": len(track_infos),
        "tracks": track_infos,
    }


def midi_bytes_to_score(
    midi_bytes: bytes,
    title_fallback: str = "Imported MIDI",
    options: Optional[Dict[str, Any]] = None,
) -> ParsedScore:
    parsed = _parse_midi_file(midi_bytes)
    ppq = parsed["ppq"]
    raw_tracks = parsed["tracks"]
    tempo_events = parsed["tempo_events"]
    meter_events = parsed["meter_events"]
    key_events = parsed["key_events"]
    marker_events = parsed["marker_events"]
    parsed_title = parsed["title"]

    track_by_idx = {int(tr["idx"]): tr for tr in raw_tracks if tr.get("notes")}
    if not track_by_idx:
        raise ValueError("No melodic notes found in this MIDI file (only percussion or empty tracks).")

    init_bpm = tempo_events[0][1] if tempo_events else 120
    init_meter = (meter_events[0][1], meter_events[0][2]) if meter_events else (4, 4)

    def tick_to_q(t: int) -> Fraction:
        return _midi_tick_to_q(t, ppq)

    def dur_to_q(s_t: int, e_t: int) -> Tuple[Fraction, Fraction]:
        sq = tick_to_q(s_t)
        eq = tick_to_q(e_t)
        if eq <= sq:
            eq = sq + Fraction(1, 4)
        return sq, eq - sq

    explicit_tracks_opt = isinstance(options, dict) and isinstance(options.get("tracks"), list)
    merge_mode = str((options or {}).get("merge_mode") or "separate").strip().lower() if isinstance(options, dict) else "separate"
    infer_chords = bool(options.get("infer_chords", True)) if isinstance(options, dict) else True

    vocal_raw: List[Tuple[Fraction, Fraction, int]] = []
    ins_raw: List[Tuple[Fraction, Fraction, int]] = []
    chord_raw: List[Tuple[Fraction, Fraction, int]] = []

    if explicit_tracks_opt:
        selected_roles: Dict[int, str] = {}
        for item in options.get("tracks") or []:
            if not isinstance(item, dict):
                continue
            try:
                idx = int(item.get("idx"))
            except (TypeError, ValueError):
                continue
            role = _normalize_midi_track_role(item.get("role"))
            if role != "ignore" and idx in track_by_idx:
                selected_roles[idx] = role
        if not selected_roles:
            raise ValueError("No MIDI tracks were selected for import.")
        if merge_mode == "merge":
            for idx in selected_roles:
                ins_raw.extend(_midi_track_q_notes(track_by_idx[idx], ppq))
        else:
            for idx, role in selected_roles.items():
                q_notes = _midi_track_q_notes(track_by_idx[idx], ppq)
                if role == "vocal":
                    vocal_raw.extend(q_notes)
                elif role == "chords":
                    chord_raw.extend(q_notes)
                else:
                    ins_raw.extend(q_notes)
    else:
        # Legacy auto-classification (keeps direct midi_bytes_to_score callers working).
        used_indices = set()
        for tr in track_by_idx.values():
            nm = str(tr.get("name") or "").lower()
            q_list = _midi_track_q_notes(tr, ppq)
            if any(k in nm for k in ("vocal", "voice", "vox", "sing", "lyric")):
                vocal_raw.extend(q_list)
                used_indices.add(tr["idx"])
            elif any(k in nm for k in ("chord", "pad", "harmony", "str", "organ")):
                chord_raw.extend(q_list)
                used_indices.add(tr["idx"])
            elif any(k in nm for k in ("ins", "melody", "lead", "piano", "guitar", "synth", "flute")):
                ins_raw.extend(q_list)
                used_indices.add(tr["idx"])

        remaining = [tr for tr in track_by_idx.values() if tr["idx"] not in used_indices]
        for tr in remaining:
            q_list = _midi_track_q_notes(tr, ppq)
            onsets: Dict[Fraction, int] = {}
            for sq, _, _ in q_list:
                onsets[sq] = onsets.get(sq, 0) + 1
            avg_poly = sum(onsets.values()) / max(1, len(onsets))
            avg_pitch = sum(x[2] for x in q_list) / max(1, len(q_list))

            if avg_poly >= 1.8 and not chord_raw:
                chord_raw.extend(q_list)
                if not ins_raw:
                    ins_raw.extend(q_list)
            elif avg_pitch >= 54 and not ins_raw:
                ins_raw.extend(q_list)
            elif not vocal_raw and avg_pitch >= 55 and len(track_by_idx) >= 2:
                vocal_raw.extend(q_list)
            else:
                chord_raw.extend(q_list)

        if not ins_raw and not vocal_raw and track_by_idx:
            first_tr = next(iter(track_by_idx.values()))
            ins_raw = _midi_track_q_notes(first_tr, ppq)
            chord_raw = list(ins_raw)

    if not vocal_raw and not ins_raw and not chord_raw:
        raise ValueError("No notes found in the selected MIDI tracks.")

    all_weighted = [(p, float(d)) for _, d, p in (vocal_raw + ins_raw + chord_raw)]
    init_key = key_events[0][1] if key_events else _detect_key_from_midis(all_weighted)

    max_q = Fraction(4, 1)
    for sq, dq, _ in (vocal_raw + ins_raw + chord_raw):
        if sq + dq > max_q:
            max_q = sq + dq

    bar_len_q = Fraction(init_meter[0] * 4, init_meter[1])
    num_bars = max(1, int(math.ceil(float(max_q / bar_len_q))))

    v_by_bar: List[List[Tuple[Fraction, Fraction, int]]] = [[] for _ in range(num_bars)]
    i_by_bar: List[List[Tuple[Fraction, Fraction, int]]] = [[] for _ in range(num_bars)]
    c_by_bar: List[Dict[int, float]] = [{} for _ in range(num_bars)]

    for sq, dq, pitch in vocal_raw:
        b_idx = min(num_bars - 1, int(sq / bar_len_q))
        v_by_bar[b_idx].append((sq - b_idx * bar_len_q, dq, pitch))

    for sq, dq, pitch in ins_raw:
        b_idx = min(num_bars - 1, int(sq / bar_len_q))
        i_by_bar[b_idx].append((sq - b_idx * bar_len_q, dq, pitch))

    if chord_raw:
        for sq, dq, pitch in chord_raw:
            b_idx = min(num_bars - 1, int(sq / bar_len_q))
            c_by_bar[b_idx][pitch % 12] = c_by_bar[b_idx].get(pitch % 12, 0.0) + float(dq) * 1.0
    elif infer_chords:
        for sq, dq, pitch in vocal_raw:
            b_idx = min(num_bars - 1, int(sq / bar_len_q))
            c_by_bar[b_idx][pitch % 12] = c_by_bar[b_idx].get(pitch % 12, 0.0) + float(dq) * 0.5
        for sq, dq, pitch in ins_raw:
            b_idx = min(num_bars - 1, int(sq / bar_len_q))
            c_by_bar[b_idx][pitch % 12] = c_by_bar[b_idx].get(pitch % 12, 0.0) + float(dq) * 0.7

    measures: List[Measure] = []
    for b_idx in range(num_bars):
        v_notes = _flatten_to_monophonic_bar_notes(v_by_bar[b_idx], bar_len_q)
        i_notes = _flatten_to_monophonic_bar_notes(i_by_bar[b_idx], bar_len_q)
        ch_sym = _infer_chord_from_pcs(c_by_bar[b_idx], init_key)
        chords = [ChordEvent(Fraction(0, 1), ch_sym)] if ch_sym else []
        measures.append(
            Measure(
                meter_num=init_meter[0],
                meter_den=init_meter[1],
                key=init_key,
                bpm=init_bpm,
                chords=chords,
                vocal_notes=v_notes,
                ins_notes=i_notes,
            )
        )

    sections: List[Section] = []
    marker_bars: Dict[int, str] = {}
    for mtick, mlbl in marker_events:
        b_i = max(0, min(num_bars - 1, int(tick_to_q(mtick) / bar_len_q)))
        if b_i not in marker_bars:
            marker_bars[b_i] = mlbl

    if marker_bars:
        sorted_b = sorted(marker_bars.keys())
        if sorted_b[0] > 0:
            sections.append(Section(label="intro", measures=measures[:sorted_b[0]]))
        for idx, start_b in enumerate(sorted_b):
            end_b = sorted_b[idx + 1] if idx + 1 < len(sorted_b) else num_bars
            if end_b > start_b:
                sections.append(Section(label=marker_bars[start_b], measures=measures[start_b:end_b]))
    else:
        chunk = 8
        for start_b in range(0, num_bars, chunk):
            sec_lbl = "intro" if start_b == 0 else ("outro" if start_b + chunk >= num_bars and num_bars > 8 else "verse")
            sections.append(Section(label=sec_lbl, measures=measures[start_b:start_b + chunk]))

    score = ParsedScore(
        tune_index=1,
        title=parsed_title or title_fallback,
        meter_num=init_meter[0],
        meter_den=init_meter[1],
        unit_denom=16,
        bpm=init_bpm,
        key=init_key,
        sections=sections,
    )
    score.unit_denom = choose_auto_unit_denom(sections, fallback=16)
    return score