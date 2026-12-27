# Kupalık sürüm çıkarma

Kurulum dosyası ve otomatik güncellemeler GitHub Releases'ta yayınlanır. Uygulama açılışta ve 24 saatte bir
`https://github.com/Ralwuin/kupalik/releases/latest/download/latest.json` adresine bakar; yeni sürümü, imzası
uygulamadaki genel anahtarla doğrulanırsa ve o an oyun açık değilse kurar.

## Gizli anahtar

- Güncelleme imza anahtarı yalnızca geliştirme bilgisayarında: `%USERPROFILE%\.kupalik\updater.key`
  (genel anahtar `app/src-tauri/tauri.conf.json` → `plugins.updater.pubkey`). **Depoya asla girmez.**
- Anahtar kaybolursa eski kurulumlar yeni sürümleri kabul etmez; yedeğini güvenli bir yerde tut.

## Adımlar

1. Sürüm numarasını artır: `app/src-tauri/tauri.conf.json` ve `app/src-tauri/Cargo.toml` → `version` (ör. `0.1.1`).
2. Testler: `cargo test --manifest-path app/src-tauri/Cargo.toml --lib` ve kökte `npm test`.
3. Derle (her zaman bu betikle: `npm run tauri build` programın içine Windows kullanıcı adını yazar):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File app\scripts\build-release.ps1
   ```
   Betik derler, programı tarar ve ancak "Temiz" çıkarsa paketleyip imzalar; bilgisayara ait bir ad bulursa durur.
   Çıktı: `app/src-tauri/target/release/bundle/nsis/Kupalık_<sürüm>_x64-setup.exe` ve yanında `.sig`.
4. Dosya adını ASCII yap: `Kupalik_<sürüm>_x64-setup.exe` (URL'de Türkçe karakter sorun çıkarmasın; imza içeriğe bağlıdır, ada değil).
5. `latest.json` hazırla:
   ```json
   {
     "version": "<sürüm>",
     "notes": "Kısa Türkçe açıklama",
     "pub_date": "<ISO 8601 tarih>",
     "platforms": {
       "windows-x86_64": {
         "signature": "<.sig dosyasının içeriği>",
         "url": "https://github.com/Ralwuin/kupalik/releases/download/v<sürüm>/Kupalik_<sürüm>_x64-setup.exe"
       }
     }
   }
   ```
6. Yayınla: `gh release create v<sürüm> Kupalik_<sürüm>_x64-setup.exe Kupalik_<sürüm>_x64-setup.exe.sig latest.json --target <dal adı ya da tam commit kimliği> --title "Kupalık <sürüm>" --notes-file notlar.md`
   - `--target` kısa commit kimliği kabul etmez.
   - İndirme adreslerini yayından **önce** denemeyin: GitHub "bulunamadı" yanıtını birkaç dakika önbellekte tutar.

## Kurulum notu (kullanıcılar için)

Kurulum dosyası kod imzalı değildir: Windows ilk açılışta "Windows bilgisayarınızı korudu" uyarısı gösterir.
**Ek bilgi → Yine de çalıştır** ile bir kez geçilir.
