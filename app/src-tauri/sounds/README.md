# Sesler

- `bronze.wav`, `silver.wav`, `gold.wav`, `platinum.wav`: kendi seslerimiz (`app/scripts/make-sounds.py`).
- `private/unlock.wav`: bronz, gümüş ve altında çalan ses. "Achievement Unlocked", DenielCZ,
  https://pixabay.com/sound-effects/achievement-unlocked-463070/ (Pixabay Content License: uygulamada kullanılabilir,
  tek başına dağıtılamaz). Bu yüzden depoda yok; indirip `app/scripts/import-unlock-sound.py` ile hazırlanır.
  Dosya yoksa derleme kendi seslerimizle yapılır, yayın derlemesi ise durur.
