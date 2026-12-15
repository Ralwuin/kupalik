# Bulgu: Steam başarımını yerel dosyadan anında yakalama

*Tarih: 2026-12-15 · Deneme betiği: `spikes/steam-detect/watch.mjs` · Spec bölüm 5.2'deki varsayımı sınar.*

## Sonuç

**Yerel algılama çalışıyor ve anlık.** Faz 2 uygulaması başarımı `appcache/stats` klasörünü izleyerek yakalayacak.
Yedek yol (oyun açıkken 30–60 sn'de bir Web API) gerekmiyor; yalnızca doğrulama ve uygulama kapalıyken açılanlar için Web API kullanılır.

## Ölçümler

| Ölçüm | Sonuç |
|---|---|
| Dosya değişikliği ↔ Steam'in kaydettiği açılış zamanı | Aynı saniye: dosya 18:19:46.672'de değişti, Steam `unlocktime` 18:19:47 (saniye çözünürlüğü) |
| Başarım adı çözülebildi mi | Evet: `UserGameStatsSchema_<appid>.bin` → "Brisa" (`CAT73`), oyun 2845260 |
| `RunningAppID` güvenilir mi | Evet: açılış anında 2845260 (oyun), öncesinde başka bir değer |
| Steam Web API ne zaman gösterdi | Açılıştan < 25 sn sonra `GetPlayerAchievements` başarımı açık gösterdi |
| Dosyalar okunabiliyor mu | Bu bilgisayarda 429/429 `UserGameStats` dosyası hatasız çözüldü |
| Yerel sayı = Steam sayısı mı | 424 oyunun 392'sinde birebir; farkların hepsi açıklandı (31 aile paylaşımı/sahip olunmayan oyun, 1 oyun 1000 satır hatası — düzeltildi) |

## Dosya biçimi (uygulama için)

- Konum: `<SteamPath>/appcache/stats/` — `SteamPath`, `HKCU\Software\Valve\Steam` kayıt değerinden.
- Kullanıcı dosyası: `UserGameStats_<accountId>_<appId>.bin`; `accountId = steamId64 − 76561197960265728`.
  Aynı bilgisayarda başka Steam hesaplarının dosyaları da var: **yalnızca bağlı hesabın accountId'si okunur.**
- Valve ikili KeyValues. Kök `cache` altında her istatistik `{ data: int32 bit alanı, AchievementTimes: { bit: unix zamanı } }`.
- Şema dosyası `UserGameStatsSchema_<appId>.bin`: `<appId>.stats.<statId>.bits.<bit> = { name: api adı, display: { name: { english, turkish, ... } } }`.
- **Yalnızca şemada `bits` altında tanımlı bitler başarımdır.** Diğer `data` değerleri sayaçtır (öldürme sayısı vb.); bunları bit olarak saymak yanlış sayılar verir (ilk denemede bu hata yapıldı ve düzeltildi).

## Uygulamanın uyması gereken kurallar (denemede görülen tuzaklar)

1. **İlk kez görülen dosya kutlanmaz.** Steam bir oyunun dosyasını ilk kez oluşturduğunda (denemede 2803010 ve 2776810 için,
   2024'te açılmış 100'er başarım) bütün eski başarımlar "yeni" görünür. Kural: dosyanın önceki hâli yoksa yalnızca taban
   olarak kaydet; ayrıca bir açılışı ancak `AchievementTimes` zamanı son birkaç dakika içindeyse kutla.
2. **Tek yazma birden çok olay üretir.** Bir açılışta ~700 ms içinde 8 `change` olayı geldi. Olaylar dosya başına ~300 ms birleştirilmeli (debounce).
3. **Kutlama yerel algılamayla hemen gösterilir; kayıt sunucuda Web API ile doğrulanır** (spec 5.2). Web API < 25 sn'de tutarlı.
4. Algılama dosya tabanlı olduğu için oyunun pencere modundan bağımsızdır. Tam ekranda yalnızca bildirimin *görünmesi* kısıtlıdır (spec 3).

## Açık konu

- **Aile paylaşımıyla oynanan oyunlar** `GetOwnedGames`'te yok; yerel dosyaları var. Bunların başarımları şu an aktarılmıyor.
  Dahil edilip edilmeyeceği kullanıcıya sorulacak.
