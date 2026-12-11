#!/usr/bin/env python3
"""Family Chain - all audio synthesized locally with numpy. No AI
audio, no downloads. 44.1kHz 16-bit mono WAVs. Music loops are
exactly periodic: notes are scheduled on a grid and decay to silence
well before the loop boundary, so the loop point is clean. The
melodies use a pentatonic scale (C D E G A) for a warm market feel,
with a gamelan-like bell tone on the menu loop.
"""
import os
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "audio", "wav")
os.makedirs(OUT, exist_ok=True)

SR = 44100
rng = np.random.default_rng(20261208)


def write(name, data, peak_db=-3.0):
    data = np.asarray(data, dtype=np.float64)
    peak = np.max(np.abs(data)) + 1e-12
    target = 10 ** (peak_db / 20.0)
    data = np.clip(data * (target / peak), -1.0, 1.0)
    path = os.path.join(OUT, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((data * 32767).astype(np.int16).tobytes())
    print("wrote", path, f"{len(data)/SR:.2f}s")


def env(n, attack=0.005, decay=None):
    t = np.arange(n) / SR
    a = np.minimum(1.0, t / attack)
    if decay is None:
        decay = n / SR
    d = np.exp(-t / max(decay, 1e-4))
    return a * d


def sine(freq, dur, amp=0.5, decay=0.15):
    n = int(dur * SR)
    t = np.arange(n) / SR
    return amp * np.sin(2 * np.pi * freq * t) * env(n, decay=decay)


def tri(freq, dur, amp=0.4, decay=0.2):
    n = int(dur * SR)
    t = np.arange(n) / SR
    ph = (freq * t) % 1.0
    wave_ = 4 * np.abs(ph - 0.5) - 1.0
    return amp * wave_ * env(n, decay=decay)


def bell(freq, dur, amp=0.5, decay=0.4):
    """Gamelan-like bell: fundamental + inharmonic partials."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = amp * np.sin(2 * np.pi * freq * t) * env(n, decay=decay)
    out += 0.35 * amp * np.sin(2 * np.pi * freq * 2.76 * t) * env(n, decay=decay * 0.5)
    out += 0.2 * amp * np.sin(2 * np.pi * freq * 5.4 * t) * env(n, decay=decay * 0.3)
    return out


def noise_burst(dur, amp=0.5, cutoff=3000):
    n = int(dur * SR)
    x = rng.standard_normal(n)
    alpha = cutoff / (cutoff + SR)
    y = np.zeros(n)
    for i in range(1, n):
        y[i] = y[i - 1] + alpha * (x[i] - y[i - 1])
    return amp * y * env(n, decay=dur / 3)


def mix_at(base, clip, at):
    n0 = int(at * SR)
    end = min(len(base), n0 + len(clip))
    if end > n0:
        base[n0:end] += clip[:end - n0]
    return base


def note_seq(notes, note_dur, amp=0.4, wave_fn=sine):
    total = int(len(notes) * note_dur * SR)
    out = np.zeros(total)
    for i, f in enumerate(notes):
        if f:
            out = mix_at(out, wave_fn(f, note_dur * 1.05, amp=amp,
                                      decay=note_dur * 0.9), i * note_dur)
    return out


# ------------------------------------------------------------------- SFX ---
# click: bright button blip
write("sfx_click.wav", mix_at(sine(880, 0.08, 0.5, 0.05),
                             sine(1320, 0.06, 0.25, 0.04), 0.0))
# pickup: a grocery pops into the basket (bright pop + chime)
_pk = np.zeros(int(0.22 * SR))
_pk = mix_at(_pk, sine(1046, 0.1, 0.5, 0.06), 0.0)
_pk = mix_at(_pk, sine(1568, 0.16, 0.4, 0.1), 0.06)
_pk = mix_at(_pk, noise_burst(0.03, 0.2, 6000), 0.0)
write("sfx_pickup.wav", _pk)
# join: a family member joins the chain (warm two-note chime)
write("sfx_join.wav",
      mix_at(sine(784, 0.2, 0.45, 0.14),
             sine(1046, 0.24, 0.4, 0.16), 0.08))
# tangle: the chain knots (descending buzz)
_tan = np.zeros(int(0.4 * SR))
_tan = mix_at(_tan, tri(220, 0.18, 0.5, 0.12), 0.0)
_tan = mix_at(_tan, tri(165, 0.2, 0.5, 0.14), 0.12)
_tan = mix_at(_tan, noise_burst(0.1, 0.2, 1200), 0.05)
write("sfx_tangle.wav", _tan)
# stumble: a bump into the shelves (low thud)
_st = np.zeros(int(0.18 * SR))
_st = mix_at(_st, sine(110, 0.14, 0.7, 0.08), 0.0)
_st = mix_at(_st, noise_burst(0.06, 0.35, 800), 0.0)
write("sfx_stumble.wav", _st)
# rival: the rival family takes a grocery (descending two-note aww)
write("sfx_rival.wav",
      mix_at(sine(659, 0.18, 0.4, 0.12),
             sine(523, 0.22, 0.4, 0.14), 0.12))
# win: the list is complete (rising pentatonic arpeggio)
write("sfx_win.wav", note_seq([523, 587, 659, 784, 880, 1046], 0.13, 0.45))
# lose: the shop closed (descending minor)
write("sfx_lose.wav", note_seq([392, 370, 330, 262], 0.22, 0.45, tri))
# mission: warm chime
write("sfx_mission.wav",
      mix_at(sine(784, 0.25, 0.45, 0.18), sine(1174, 0.3, 0.35, 0.2), 0.12))
# tick: soft tap (closing-time warning)
_tick = np.zeros(int(0.03 * SR))
_tick = mix_at(_tick, sine(1800, 0.03, 0.5, 0.015), 0.0)
_tick = mix_at(_tick, noise_burst(0.02, 0.3, 5000), 0.0)
write("sfx_tick.wav", _tick)
# dark: an aisle's lights go out (low bell sting)
write("sfx_dark.wav", bell(196, 0.6, 0.5, 0.4))

# ------------------------------------------------------------------ music ---
# Menu: calm evening loop, 8s, C pentatonic bells, slow and warm.
menu_notes = [523, 0, 659, 0, 784, 0, 659, 0,
              523, 0, 587, 0, 659, 0, 784, 0]
menu = note_seq(menu_notes, 0.5, 0.3, bell)
bass = note_seq([131, 0, 165, 0, 196, 0, 165, 0,
                 131, 0, 147, 0, 165, 0, 196, 0], 0.5, 0.2, tri)
write("bgm_menu.wav", menu + bass)
# Game: bouncy market groove, 8s, C pentatonic, 8th notes at 0.25s,
# with a soft evening-cricket wash underneath.
game_notes = [523, 0, 659, 523, 0, 784, 0, 659,
              523, 0, 659, 523, 0, 784, 880, 0]
game = note_seq(game_notes, 0.25, 0.32)
gbass = note_seq([131, 131, 165, 131, 131, 196, 165, 131,
                  131, 131, 165, 131, 175, 196, 220, 0], 0.25, 0.22, tri)
crickets = noise_burst(4.0, 0.03, 5000)
write("bgm_game.wav", game + gbass + crickets[:len(game)])
print("audio done")
