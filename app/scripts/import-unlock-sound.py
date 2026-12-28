"""Bronz, gümüş ve altının ortak sesini hazırlar: baştaki sessizliği atar, sesi yükseltir, sonunu yumuşatır.

Kullanım: python app/scripts/import-unlock-sound.py <indirilen.mp3>   (ffmpeg gerekir)
Çıktı: app/src-tauri/sounds/private/unlock.wav (depoya girmez, bkz. sounds/README.md)
"""
import array, math, pathlib, subprocess, sys, wave

RATE, LOUDNESS, PEAK, FADE = 44100, 0.15, 0.8, 0.06
OUT = pathlib.Path(__file__).resolve().parent.parent / "src-tauri/sounds/private/unlock.wav"

raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[1], "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
x = array.array("f", raw)
frames = [(x[i], x[i + 1]) for i in range(0, len(x) - 1, 2)]
level = [max(abs(l), abs(r)) for l, r in frames]
peak = max(level)
first = next(i for i, v in enumerate(level) if v > peak * 0.03)
last = max(i for i, v in enumerate(level) if v > peak * 0.005)
frames = frames[max(0, first - RATE // 500):last + 1]

win = RATE // 5
power = [(l * l + r * r) / 2 for l, r in frames]
loud = max(math.sqrt(sum(power[i:i + win]) / win) for i in range(0, max(1, len(power) - win), RATE // 100))
gain = min(LOUDNESS / loud, PEAK / peak)
fade = int(FADE * RATE)
pcm = array.array("h")
for i, f in enumerate(frames):
    g = gain * min(1, (len(frames) - 1 - i) / fade)
    pcm.extend(round(v * g * 32767) for v in f)

OUT.parent.mkdir(exist_ok=True)
with wave.open(str(OUT), "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE)
    w.writeframes(pcm.tobytes())
at = max(range(len(frames)), key=lambda i: max(map(abs, frames[i])))
print(f"{len(frames) / RATE:.3f} sn, kazanç x{gain:.2f}, tepe {peak * gain:.2f}, yükseklik {loud * gain:.3f}, asıl vuruş {at / RATE * 1000:.0f} ms")
