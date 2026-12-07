"""Synthesize a simple 120 BPM trap-ish beat for the promo (24 s, 44.1 kHz WAV)."""
import sys, wave
import numpy as np

SR = 44100
DUR = 24.0
BEAT = 0.5
N = int(SR * DUR)
out = np.zeros(N)
rng = np.random.default_rng(7)


def add(sig, t, gain=1.0):
    i = int(t * SR)
    j = min(N, i + len(sig))
    if i < N:
        out[i:j] += sig[: j - i] * gain


def kick(length=0.45):
    tt = np.arange(int(SR * length)) / SR
    f = 45 + 110 * np.exp(-tt * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-tt * 7)


def snare(length=0.25):
    tt = np.arange(int(SR * length)) / SR
    noise = rng.standard_normal(len(tt))
    noise = noise - np.convolve(noise, np.ones(4) / 4, "same")  # crude highpass
    return (noise * 0.7 + 0.4 * np.sin(2 * np.pi * 190 * tt)) * np.exp(-tt * 18)


def hat(length=0.06):
    tt = np.arange(int(SR * length)) / SR
    n = rng.standard_normal(len(tt))
    n = n - np.convolve(n, np.ones(3) / 3, "same")
    return n * np.exp(-tt * 70)


def bass(freq, length):
    tt = np.arange(int(SR * length)) / SR
    env = np.minimum(1, tt * 60) * np.exp(-tt * 1.6)
    s = np.sin(2 * np.pi * freq * tt) + 0.25 * np.sin(4 * np.pi * freq * tt)
    return np.tanh(s * 1.6) * env


def impact(length=1.6):
    tt = np.arange(int(SR * length)) / SR
    f = 30 + 80 * np.exp(-tt * 6)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 2.5)
    n = rng.standard_normal(len(tt)) * np.exp(-tt * 9) * 0.35
    return boom + n


def riser(length):
    tt = np.arange(int(SR * length)) / SR
    n = rng.standard_normal(len(tt))
    return n * (tt / length) ** 2 * 0.25


def pad(freqs, length):
    tt = np.arange(int(SR * length)) / SR
    s = sum(np.sin(2 * np.pi * f * tt + k) for k, f in enumerate(freqs))
    env = np.minimum(1, tt * 2) * np.minimum(1, (length - tt) * 3)
    return s / len(freqs) * env


# Intro (0-3 s): pad + riser, kick only on drop
add(pad([110, 130.81, 164.81], 3.0), 0, 0.25)
add(riser(2.0), 1.0, 1.0)

# Beat from 3 s to 20 s
notes = [55.0, 55.0, 65.41, 49.0]  # A1 A1 C2 G1, one bar each
for b in range(int(3 / BEAT), int(20 / BEAT)):
    t = b * BEAT
    pos = b % 4
    if pos in (0, 2) or (pos == 3 and b % 8 == 7):
        add(kick(), t, 0.95)
    if pos == 3 and b % 8 == 7:
        add(kick(), t + 0.25, 0.7)
    if pos in (1, 3):
        add(snare(), t, 0.5)
    add(hat(), t, 0.22)
    add(hat(), t + BEAT / 2, 0.14)
    if 13.5 <= t < 17.5:  # hat rolls in ranked section
        add(hat(), t + BEAT / 4, 0.1)
        add(hat(), t + 3 * BEAT / 4, 0.1)
    if pos == 0:
        add(bass(notes[(b // 4) % 4], 4 * BEAT), t, 0.55)
    if pos == 0:
        add(pad([220, 261.63, 329.63], 4 * BEAT), t, 0.06)

# Feature flash section: kick on every beat
for b in range(int(17.5 / BEAT), int(20 / BEAT)):
    add(kick(0.3), b * BEAT, 0.5)
add(riser(1.0), 19.0, 1.2)

# Impacts on scene cuts
for c in (3.0, 5.5, 10.0, 13.5, 17.5):
    add(impact(1.0), c, 0.45)
add(impact(3.5), 20.0, 1.0)
add(pad([110, 130.81, 164.81, 220], 4.0), 20.0, 0.35)

out = np.tanh(out * 0.9)
out /= np.max(np.abs(out)) + 1e-9
out *= 0.89
fade = int(SR * 0.6)
out[-fade:] *= np.linspace(1, 0, fade)
pcm = (out * 32767).astype(np.int16)
stereo = np.repeat(pcm[:, None], 2, axis=1)

with wave.open(sys.argv[1], "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(stereo.tobytes())
