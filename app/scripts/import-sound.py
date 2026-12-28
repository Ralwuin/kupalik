"""İndirilen bir sesi bildirim sesi yapar: baştaki sessizliği atar, sesi yükseltir, sonunu yumuşatır.

Kullanım: python app/scripts/import-sound.py <indirilen.mp3> unlock|platinum   (ffmpeg gerekir)
unlock: bronz, gümüş ve altın (sounds/private/unlock.wav, depoya girmez); platinum: sounds/platinum.wav. Kaynaklar: sounds/README.md
"""
import array, math, pathlib, subprocess, sys, wave

RATE, PEAK, FADE = 44100, 0.8, 0.06
# dosya, kanal sayısı, yükseklik
FILE, CHANNELS, LOUDNESS = {"unlock": ("private/unlock.wav", 2, 0.15), "platinum": ("platinum.wav", 1, 0.197)}[sys.argv[2]]
OUT = pathlib.Path(__file__).resolve().parent.parent / "src-tauri/sounds" / FILE

raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[1], "-ac", str(CHANNELS), "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
x = array.array("f", raw)
frames = [x[i:i + CHANNELS] for i in range(0, len(x), CHANNELS)]
level = [max(map(abs, f)) for f in frames]
peak = max(level)
first = next(i for i, v in enumerate(level) if v > peak * 0.03)
last = max(i for i, v in enumerate(level) if v > peak * 0.005)
frames = frames[max(0, first - RATE // 500):last + 1]

win = RATE // 5
power = [sum(v * v for v in f) / CHANNELS for f in frames]
loud = max(math.sqrt(sum(power[i:i + win]) / win) for i in range(0, max(1, len(power) - win), RATE // 100))
gain = min(LOUDNESS / loud, PEAK / peak)
fade = int(FADE * RATE)
pcm = array.array("h")
for i, f in enumerate(frames):
    g = gain * min(1, (len(frames) - 1 - i) / fade)
    pcm.extend(round(v * g * 32767) for v in f)

OUT.parent.mkdir(exist_ok=True)
with wave.open(str(OUT), "wb") as w:
    w.setnchannels(CHANNELS); w.setsampwidth(2); w.setframerate(RATE)
    w.writeframes(pcm.tobytes())
at = max(range(len(frames)), key=lambda i: max(map(abs, frames[i])))
print(f"{len(frames) / RATE:.3f} sn, kazanç x{gain:.2f}, tepe {peak * gain:.2f}, yükseklik {loud * gain:.3f}, asıl vuruş {at / RATE * 1000:.0f} ms")
