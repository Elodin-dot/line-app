"""
Makes the bundled ringtones for Line. Every sound is synthesised here (sine waves, bell-style FM,
simple decays), so they are original and carry no licence. Run:  python3 tools/make-ringtones.py

Output: assets/sounds/ringtones/tone_<id>.wav  (22.05 kHz, mono, 16-bit)
Each file ends in silence so it repeats cleanly while a call rings.
"""
import wave
from pathlib import Path

import numpy as np

SR = 22050
OUT = Path(__file__).resolve().parent.parent / 'assets' / 'sounds' / 'ringtones'

N = dict(G4=392.00, A4=440.00, B4=493.88, C5=523.25, D5=587.33, E5=659.25, G5=783.99, A5=880.00, B5=987.77, C6=1046.50, D6=1174.66, E6=1318.51)


def t(dur):
    return np.arange(int(SR * dur)) / SR


def edge(x, fade=0.006):
    """Short fades so no note starts or stops with a click."""
    n = min(int(SR * fade), len(x) // 2)
    if n:
        x[:n] *= np.linspace(0, 1, n)
        x[-n:] *= np.linspace(1, 0, n)
    return x


def bell(f, dur, amp=1.0, ratio=3.5, index=1.2, decay=3.0):
    """FM bell: bright at the strike, mellowing as it rings out."""
    x = t(dur)
    env = np.exp(-decay * x)
    mod = index * np.exp(-2.2 * x) * np.sin(2 * np.pi * f * ratio * x)
    return edge(amp * env * np.sin(2 * np.pi * f * x + mod))


def marimba(f, dur=0.32, amp=1.0):
    x = t(dur)
    body = np.sin(2 * np.pi * f * x) * np.exp(-9 * x)
    ring = 0.35 * np.sin(2 * np.pi * f * 3.97 * x) * np.exp(-28 * x)
    return edge(amp * (body + ring), 0.004)


def glass(f, dur=1.6, amp=1.0):
    x = t(dur)
    env = (1 - np.exp(-60 * x)) * np.exp(-2.3 * x)
    return edge(amp * env * (np.sin(2 * np.pi * f * x) + 0.28 * np.sin(2 * np.pi * f * 2.76 * x) + 0.1 * np.sin(2 * np.pi * f * 5.4 * x)), 0.01)


def pluck(f, dur=0.9, amp=1.0):
    x = t(dur)
    env = np.exp(-4.2 * x)
    s = sum((1 / k ** 1.4) * np.sin(2 * np.pi * f * k * x) * np.exp(-(k - 1) * 1.6 * x) for k in range(1, 7))
    return edge(amp * env * s * 0.7, 0.004)


def place(buf, sound, at):
    i = int(SR * at)
    end = min(len(buf), i + len(sound))
    buf[i:end] += sound[: end - i]


def canvas(seconds):
    return np.zeros(int(SR * seconds))


def tone_brass():
    b = canvas(3.8)
    for i, n in enumerate(['G4', 'D5', 'G5']):
        place(b, bell(N[n], 1.6, 0.7, decay=3.4), 0.0 + i * 0.2)
    place(b, bell(N['B5'], 2.0, 0.55, decay=2.6), 0.9)
    place(b, bell(N['G5'], 2.0, 0.55, decay=2.6), 0.9)
    place(b, bell(N['A5'], 2.0, 0.4, decay=2.6), 0.92)
    return b


def tone_marimba():
    b = canvas(3.6)
    run = ['E5', 'G5', 'A5', 'G5', 'E5', 'G5', 'A5', 'C6']
    for rep in range(2):
        for i, n in enumerate(run):
            place(b, marimba(N[n], amp=0.9 if i % 2 == 0 else 0.7), 0.0 + rep * 1.25 + i * 0.14)
    return b


def tone_glass():
    b = canvas(4.2)
    for f in ('C5', 'G5'):
        place(b, glass(N[f], 1.9, 0.75), 0.0)
    for f in ('D5', 'A5'):
        place(b, glass(N[f], 1.9, 0.7), 1.5)
    return b


def tone_drift():
    b = canvas(4.0)
    up = ['A4', 'C5', 'D5', 'E5', 'G5', 'A5', 'C6']
    down = ['A5', 'G5', 'E5', 'D5']
    for i, n in enumerate(up):
        place(b, pluck(N[n] if n in N else 0, 1.0, 0.8), i * 0.17)
    for i, n in enumerate(down):
        place(b, pluck(N[n], 1.1, 0.65), 1.45 + i * 0.22)
    return b


def tone_classic():
    b = canvas(3.6)
    for start in (0.0, 0.55):
        x = t(0.4)
        carrier = np.sin(2 * np.pi * 440 * x) + np.sin(2 * np.pi * 480 * x)
        wob = 0.5 * (1 + np.sin(2 * np.pi * 20 * x - np.pi / 2))  # the old bell's rattle
        place(b, edge(0.5 * carrier * (0.45 + 0.55 * wob), 0.01), start)
    return b


TONES = {'brass': tone_brass, 'marimba': tone_marimba, 'glass': tone_glass, 'drift': tone_drift, 'classic': tone_classic}


def write(name, x):
    x = np.nan_to_num(x)
    x = np.tanh(1.7 * x / (float(np.abs(x).max()) or 1.0))  # gentle compression: a ring must cut through
    peak = float(np.abs(x).max()) or 1.0
    x = x * (0.6 / peak)  # about as loud as the original Line ringtone (peak 0.59)
    x[-int(SR * 0.02):] *= np.linspace(1, 0, int(SR * 0.02))
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    path = OUT / f'tone_{name}.wav'
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return path


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for name, make in TONES.items():
        p = write(name, make())
        print(p.name, f'{p.stat().st_size // 1024} KB')
