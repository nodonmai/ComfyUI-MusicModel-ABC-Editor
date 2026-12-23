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


def midi_bytes_to_score(midi_bytes: bytes, title_fallback: str = "Imported MIDI") -> ParsedScore:
    if len(midi_bytes) < 14 or midi_bytes[:4] != b"MThd":
        raise ValueError("Invalid MIDI file: missing MThd header.")

    hdr_len = struct.unpack(">I", midi_bytes[4:8])[0]
    _fmt, num_tracks, division = struct.unpack(">HHH", midi_bytes[8:14])
    ppq = 480 if (division & 0x8000) else max(1, division)

    pos = 8 + hdr_len
    tracks_notes: List[Dict[str, Any]] = []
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
            tracks_notes.append({"idx": t_idx, "name": trk_name.lower(), "notes": finished_notes})

    init_bpm = tempo_events[0][1] if tempo_events else 120
    init_meter = (meter_events[0][1], meter_events[0][2]) if meter_events else (4, 4)

    def tick_to_q(t: int) -> Fraction:
        return Fraction(max(0, int(round((t / ppq) * 4.0))), 4)

    def dur_to_q(s_t: int, e_t: int) -> Tuple[Fraction, Fraction]:
        sq = tick_to_q(s_t)
        eq = tick_to_q(e_t)
        if eq <= sq:
            eq = sq + Fraction(1, 4)
        return sq, eq - sq

    vocal_raw: List[Tuple[Fraction, Fraction, int]] = []
    ins_raw: List[Tuple[Fraction, Fraction, int]] = []
    chord_raw: List[Tuple[Fraction, Fraction, int]] = []

    if tracks_notes:
        used_indices = set()
        for tr in tracks_notes:
            nm = tr["name"]
            q_list = [(*dur_to_q(st, et), pitch) for st, et, pitch, _ in tr["notes"]]
            if any(k in nm for k in ("vocal", "voice", "vox", "sing", "lyric")):
                vocal_raw.extend(q_list)
                used_indices.add(tr["idx"])
            elif any(k in nm for k in ("chord", "pad", "harmony", "str", "organ")):
                chord_raw.extend(q_list)
                used_indices.add(tr["idx"])
            elif any(k in nm for k in ("ins", "melody", "lead", "piano", "guitar", "synth", "flute")):
                ins_raw.extend(q_list)
                used_indices.add(tr["idx"])

        remaining = [tr for tr in tracks_notes if tr["idx"] not in used_indices]
        for tr in remaining:
            q_list = [(*dur_to_q(st, et), pitch) for st, et, pitch, _ in tr["notes"]]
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
            elif not vocal_raw and avg_pitch >= 55 and len(tracks_notes) >= 2:
                vocal_raw.extend(q_list)
            else:
                chord_raw.extend(q_list)

        if not ins_raw and not vocal_raw and tracks_notes:
            ins_raw = [(*dur_to_q(st, et), pitch) for st, et, pitch, _ in tracks_notes[0]["notes"]]
            chord_raw = list(ins_raw)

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
        c_by_bar[b_idx][pitch % 12] = c_by_bar[b_idx].get(pitch % 12, 0.0) + float(dq) * 0.5

    for sq, dq, pitch in ins_raw:
        b_idx = min(num_bars - 1, int(sq / bar_len_q))
        i_by_bar[b_idx].append((sq - b_idx * bar_len_q, dq, pitch))
        c_by_bar[b_idx][pitch % 12] = c_by_bar[b_idx].get(pitch % 12, 0.0) + float(dq) * 0.7

    for sq, dq, pitch in chord_raw:
        b_idx = min(num_bars - 1, int(sq / bar_len_q))
        c_by_bar[b_idx][pitch % 12] = c_by_bar[b_idx].get(pitch % 12, 0.0) + float(dq) * 1.5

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