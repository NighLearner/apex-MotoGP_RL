"""Cuts a steady stretch out of a real F1 car recording and turns it into a seamless loop at one fixed pitch.
Source: "Red Bull-Cosworth RB1 (2005).ogg" by Edvvc, Wikimedia Commons, CC BY-SA 3.0 (convert to mono 44.1 kHz wav first).
Usage: python3 make-engine-loop.py in.wav out.wav [start] [end]"""
import sys, numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfiltfilt

src, out = sys.argv[1], sys.argv[2]
t0, t1 = float(sys.argv[3]) if len(sys.argv) > 3 else 18.55, float(sys.argv[4]) if len(sys.argv) > 4 else 19.95
sr, x = wavfile.read(src); x = x.astype(np.float64) / 32768
seg = x[int(t0 * sr):int(t1 * sr)]

# 1. follow the pitch: best repeat distance near the strong ~640 Hz tone, every 10 ms
band = sosfiltfilt(butter(4, [450, 900], 'bandpass', fs=sr, output='sos'), seg)
hop, win = sr // 100, 2048; times, f0 = [], []
for i in range(0, len(band) - win, hop):
    s = band[i:i + win] * np.hanning(win); S = np.abs(np.fft.rfft(s, 1 << 16)); fr = np.fft.rfftfreq(1 << 16, 1 / sr)
    m = (fr > 500) & (fr < 800); times.append((i + win / 2) / sr); f0.append(fr[m][np.argmax(S[m])])
f0 = np.array(f0); f0 = np.convolve(np.pad(f0, 4, 'edge'), np.ones(9) / 9, 'valid')
print('pitch Hz: min %.0f max %.0f mean %.0f' % (f0.min(), f0.max(), f0.mean()))

# 2. stretch time so the pitch is the same everywhere, and even out the loudness
target = float(np.median(f0)); ft = np.interp(np.arange(len(seg)) / sr, times, f0)
phase = np.cumsum(ft / target); phase -= phase[0]                    # where each input sample lands in the output
flat = np.interp(np.arange(int(phase[-1])), phase, seg)
env = np.sqrt(sosfiltfilt(butter(2, 12, 'lowpass', fs=sr, output='sos'), flat ** 2).clip(1e-8)); flat = flat / env

# 3. loop: a whole number of engine cycles, ends cross-faded
period = sr / target; fade = int(round(period * 40)); n = int(round(np.floor((len(flat) - fade) / (period * 4)) * period * 4))
body = flat[:n + fade].copy(); k = np.linspace(0, 1, fade)
body[:fade] = body[:fade] * np.sin(k * np.pi / 2) + body[n:n + fade] * np.cos(k * np.pi / 2)
loop = body[:n]; loop = loop / np.abs(loop).max() * 0.89
wavfile.write(out, sr, (loop * 32767).astype(np.int16))
print('loop %.3f s, base pitch %.1f Hz, seam jump %.4f' % (n / sr, target, abs(loop[0] - loop[-1])))
