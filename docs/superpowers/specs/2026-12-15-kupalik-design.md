# Kupalık: Steam başarım uygulaması ve sosyal site — tasarım

*Tarih: 2026-12-15 · "Kupalık" geçici ad, taslaklarda yer tutucu olarak kullanıldı.*

## 1. Amaç ve neden

Kullanıcı ve arkadaşları Steam'de oynadıkları oyunların başarımlarını tek bir yerde, PlayStation kupa sistemi gibi
seviyeli ve puanlı bir şekilde toplamak istiyor. Bir başarım açıldığı an uygulamada da kazanılmalı ve küçük bir
kutlamayla bildirilmeli. Her kullanıcının özenle kişiselleştirebildiği bir profili olmalı. Arkadaşlar birbirlerinin
profillerine, oyunlarına ve başarımlarına bakabilmeli.

Ruh hâli: **sosyal bir ortam, yarışma mekânı değil.** PSNProfiles'ın mantığı (oyunlar, kupalar, profil arama, oyun
sayfası) ama daha modern, sade ve kullanışlı.

## 2. Hedefler, hedef dışı, anti-hedefler

**Hedefler**
- Steam hesabını bağlayınca geçmişteki tüm başarımların otomatik aktarılması, puan ve seviyenin buna göre oluşması.
- Yeni başarımın olabildiğince hızlı (hedef: birkaç saniye) algılanması; ses + ekranın altında küçük bildirim.
- Nadirliğe dayalı kupa seviyeleri (bronz/gümüş/altın) ve oyun %100 bitince platin.
- PlayStation tarzı, giderek yavaşlayan seviye sistemi.
- Uygulamada tam kişiselleştirilebilir profil; web sitesinde arkadaşların profillerini, oyun sayfalarını görme.
- Sosyal özellikler: tebrik/tepki, başarımlara not/ipucu, yıllık özet.
- Herkesin yazabildiği başarım rehberleri (PSNProfiles "guides" gibi), herkese açık sıralama ve profilde aylık
  başarım/puan zaman çizelgesi (kullanıcı kararları, 2026-12-15).
- **Tasarım ana hedeftir:** her ekran güzel, modern, "yapay zekâ şablonu" görünmeyen bir kalitede olmalı.

**Hedef dışı (v1)**
- Epic, PlayStation, Xbox, GOG. İlk sürüm yalnızca Steam. (Veri modeli platform alanı taşısın ki sonra eklenebilsin.)
- macOS / Linux uygulaması. Yalnızca Windows.
- Hileyle açılmış başarımları (Steam Achievement Manager vb.) tespit etmek.

**Anti-hedefler (çalışsa bile başarısızlık sayılır)**
- Ana sayfanın ya da profilin yarışma odaklı olması (kürsü, "kim önde" vitrini). Kullanıcı ilk taslaktaki kürsüyü reddetti.
  Sıralama yalnızca kendi ayrı sayfasında yaşar (kullanıcı 2026-12-15'te herkese açık sıralama istedi; bkz. 9.3).
- Mor/pembe geçişler, oyun görseli yerine renkli kutular, şablon görünümü ("AI slop"). Kullanıcı ilk taslağı bu yüzden reddetti.
- Oyunu bölen, ekranı kaplayan, gürültülü bildirimler.
- Kullanıcıların Steam şifresine, oturum anahtarına ya da hesabına herhangi bir erişim.
- Oyunun içine kanca atma (DLL enjeksiyonu, overlay hook): hile korumalarıyla yasaklanma riski.

## 3. Kısıtlar

- **Sunucu yok, bakım yok, ücretsiz:** Arka uç Supabase (veritabanı, auth, dosya depolama, Edge Functions), site Vercel.
  Küçük bir arkadaş grubunun ücretsiz kotada kalması beklenir.
- **Steam Web API anahtarı yalnızca sunucu tarafında** (Supabase Edge Function ortam değişkeni) durur; uygulamaya ve
  siteye asla gömülmez. Steam API limiti anahtar başına günde ~100.000 çağrı; şema ve global yüzdeler önbelleğe alınmalı.
- **Steam profilinde "Oyun ayrıntıları" herkese açık olmalı**, yoksa Web API başarımları vermez. Uygulama ilk kurulumda
  bunu kontrol eder ve ayarın nereden açılacağını gösterir.
- **Gerçek (exclusive) tam ekranda** hiçbir pencere oyunun üstüne çıkamaz. Bu modda başarım yine anında kazanılır ve ses
  çalar; görsel bildirim oyundan çıkınca / Alt+Tab'da gösterilir. Pencereli ve kenarlıksız modda bildirim oyunun üstünde görünür.
- Arayüz dili Türkçe. Steam API'den başarım adları/açıklamaları `l=turkish` ile istenir, Türkçesi yoksa İngilizce gelir.

## 4. Yaklaşımlar

Konuşulan seçenekler:

- **A. Windows uygulaması + ücretsiz bulut (Supabase)** — anında algılama, profil ve kişiselleştirmeler bulutta,
  arkadaşlar her şeyi görür, API anahtarı güvende. Bedeli: bir Supabase hesabı açmak.
- **B. Yalnızca Windows uygulaması, bulut yok** — arkadaşlar Steam ID ile eklenir, puanları uygulama hesaplar.
  Bedeli: kişiselleştirmeler arkadaşlara görünmez, API anahtarı uygulamaya gömülür.
- **C. Yalnızca web sitesi** — en kolay paylaşım. Bedeli: başarımı anında yakalayamaz; kullanıcı hız istediği için elendi.

**Seçilen:** A, kullanıcının eklediği bir ayrımla:
- **Uygulama** kullanıcının kendi alanıdır: başarım algılama ve kazanma, puan/seviye, profil düzenleme ve tüm
  kişiselleştirmeler, gelen tebrikler, ayarlar.
- **Web sitesi** sosyal vitrindir: arkadaş akışı, profil ve oyun arama, oyun sayfaları, profiller. Kimse sitede profil
  düzenlemez ve başarım kazanmaz. Tek istisna: sitede **Steam ile giriş** yapan kişi tebrik/tepki ve not bırakabilir
  (kullanıcı onayladı; gerekçe: tebrik anlık bir tepkidir, uygulamaya geçmek gerekirse kullanılmaz).

## 5. Mimari

```
[Windows uygulaması (Tauri)]                         [Supabase]
  • Steam dosyalarını izler  ──── kimlikli istek ───▶  Edge Functions (Steam API vekili, OpenID doğrulama,
  • bildirim + ses                                        puan hesabı, senkron)
  • profil düzenleme                                    Postgres (profiller, başarımlar, puanlar, sosyal)
  • otomatik güncelleme                                 Storage (avatar, kapak görselleri)
                                                             ▲
[Web sitesi (Next.js, Vercel)] ── okur; girişliyse tepki/not yazar ┘
```

**Teknoloji kararları (benim kararım, kullanıcı çıktıya odaklandı):** Uygulama Tauri + React/TypeScript (arka planda
sürekli açık kalacağı için düşük bellek). Site Next.js, Vercel'de. İkisi ortak tasarım token'larını ve mümkün olan
bileşenleri paylaşır. Uygulama Tauri updater ile kendini günceller.

### 5.1 Kimlik ve güvenlik
- Hem uygulama hem site **Steam OpenID 2.0** ile giriş yapar: kullanıcı gerçek steamcommunity.com sayfasına yönlenir,
  şifreyi orada girer; bize yalnızca Steam ID döner. Şifre, e-posta, envanter, takas, cüzdan erişimi yoktur.
- Steam'den dönen yanıt sunucu tarafında Steam'e `check_authentication` ile doğrulanır (sahte yanıtla başkası adına giriş engellenir).
- Doğrulanan Steam ID ile Supabase oturumu oluşturulur. Uygulama girişi sistem tarayıcısında yapılır ve uygulamaya geri döner.
- Giriş ekranında not: "Adres çubuğunda steamcommunity.com yazdığından emin ol."
- Supabase satır düzeyi güvenlik (RLS): herkes profilleri okuyabilir (erişim modeli: bölüm 9); tepki ve notlar yalnızca arkadaşlar arasında; yalnızca sahibi kendi profilini düzenler;
  puan/başarım kayıtlarını yalnızca sunucu fonksiyonları yazar (istemci kendi puanını yazamaz).

### 5.2 Başarım algılama (uygulama)
- **Hedef:** başarım Steam'de açıldığı anda yakalanması. Steam istemcisi başarım durumunu yerel dosyalarına
  (`Steam\appcache\stats\UserGameStats_<accountid>_<appid>.bin`) yazar; uygulama bu klasörü izler. Çalışan oyun
  `HKCU\Software\Valve\Steam\RunningAppID` kayıt değerinden okunur.
- **Doğrulanması gereken varsayım:** yerel dosyanın anında güncellendiği ve okunabildiği. İnşaatın ilk işi bunu küçük bir
  deneme ile doğrulamaktır. Tutmazsa yedek yol: bir oyun çalışırken 30–60 saniyede bir Web API sorgusu, oyun kapanınca hemen bir sorgu.
- Yerel olarak algılanan başarım, sunucuda Steam Web API ile doğrulanarak kaydedilir (istemcinin uydurma başarım
  yazması engellenir). Bildirim kullanıcıyı beklememek için yerel algılamada hemen gösterilir.
- Uygulama kapalıyken açılan başarımlar: uygulama açılınca senkron yapılır ve sessizce eklenir (toplu bildirim yerine
  "Sen yokken 3 başarım kazandın" özeti — benim kararım).

### 5.3 İlk aktarım
Steam bağlanınca tüm sahip olunan oyunlar ve başarımlar çekilir; her başarım o günkü global yüzdeyle puanlanır;
platinler ve seviye hesaplanır. İlerleme ekranı gösterilir (büyük kütüphanelerde dakikalar sürebilir).
**Aile paylaşımı (kullanıcı kararı, 2026-12-15):** aile paylaşımıyla oynanan oyunlar diğerleri gibi sayılır. `GetOwnedGames`
bunları vermediği için uygulama yerel dosyalardan bulup sunucuya bildirir, sunucu `GetPlayerAchievements` ile doğrular (Faz 2 tasarımı bölüm 5).

### 5.4 Arkadaşlar
Steam arkadaş listesiyle uygulama kullanıcılarının kesişimi otomatik arkadaş olur. Arkadaş listesi gizli olan için
yedek: Steam profil linkiyle elle ekleme (benim kararım).

## 6. Puan, kupa ve seviye

Kullanıcı kararı: değer Steam global açılma yüzdesinden gelir, %100'de platin. Formül benim önerim, kullanıcı onayladı.

- **Kupa seviyesi** (p = başarımı açan oyuncu yüzdesi): Bronz p ≥ 25 · Gümüş 5 ≤ p < 25 · Altın p < 5.
- **Puan:** `puan = min(500, round(15 × √(100 / p)))`, en az 15. Örnek: %60 → 19, %10 → 47, %1 → 150, %0,5 → 212, %0,1 → 474.
  Seviye sınırlarında sıçrama yok; puan yüzdeyle sürekli artar.
- **Platin:** oyunun tüm başarımları açılınca ayrı bir kupa. Puan `300 + puan(p_min)`; p_min oyundaki en nadir başarımın
  yüzdesi (platin nadirliği için üst sınır yaklaşık değer, arayüzde "en fazla %x" diye gösterilir).
  Başarımı olmayan oyunlar platine ve hesaplamaya katılmaz.
- **Kupa seviyesi ve puan, her kullanıcının açışında birlikte sabitlenir** (benim kararım): bildirimde ve profilde
  gördüğün seviye, kazandığın seviyedir. Oyun sayfasındaki başarım listesi ve kupa dağılımı ise başarımın *güncel*
  yüzdesine göre gösterilir; kullanıcının kendi satırında kazandığı seviye farklıysa küçük bir işaretle belirtilir.
- **Puan kazanıldığı an sabitlenir.** Açılma anındaki yüzde ve formül sürümü başarım kaydında saklanır; formül değişirse
  herkes için yeniden hesaplanabilir. Geçmiş başarımlar ilk aktarım günündeki yüzdeyle puanlanır.
- **Seviye:** k'dan k+1'e geçmek için `100 + 40 × (k − 1)` puan (1→2: 100, 10→11: 460, 50→51: 2.060). Üst sınır yok.
- Oyuna sonradan yeni başarım eklenirse (DLC) platin geri alınmaz; oyun "tamamlanmamış" görünür, yeniler açılınca tekrar %100 olur (benim kararım).

## 7. Başarım bildirimi (uygulama)

Kullanıcının tarifi: başarım açıldığı an ses + ekranın altında, rahatsız etmeyen küçük bir kutucuk; içinde başarımın resmi,
adı ve açıklaması; kupa seviyesine göre hafif, ayırt edilebilir efekt ve ses.

- Konum: ekranın alt ortası. **Boyut küçük: ~300 px genişlik** (taslaktaki 380 px kullanıcıya büyük geldi), simge ~44 px.
- İçerik: başarımın Steam simgesi, seviye etiketi, ad, açıklama (tek satır, taşarsa kesilir), sağda nadirlik yüzdesi ve kazanılan puan.
- Seviye efektleri (taslak: `.superpowers/brainstorm/300-1797342486/content/toast.html`):
  - Bronz: ince bronz çerçeve, tek kısa nota.
  - Gümüş: üstünden bir kez ışık geçer, iki nota.
  - Altın: sıcak parıltı, simgede ışık, üç nota.
  - Platin: kenarda yavaşça dönen buz mavisi ışık, kısa akor. Son başarımın kutucuğundan hemen sonra ayrı gelir.
- 5 saniye görünür; alttaki ince çizgi kalan süreyi gösterir. Aynı anda birden fazla başarım sırayla gösterilir.
- Seviye atlanırsa aynı kutucuğa küçük bir "Seviye 35" satırı eklenir; ayrı bildirim yok.
- Pencere: her zaman üstte, tıklamayı geçiren (click-through), görev çubuğunda görünmeyen saydam pencere.
- Ayarlar: ses aç/kapa, ses seviyesi, bildirim aç/kapa. Sesler taslaktaki gibi değil, özenle hazırlanmış dosyalar olacak.

## 8. Uygulama ekranları

- Arka planda çalışır, Windows ile başlar, sistem tepsisinde simge.
- İlk kurulum: Steam ile giriş → "Oyun ayrıntıları herkese açık mı" kontrolü → ilk aktarım ilerlemesi.
- Pencere bölümleri: Profilim (seviye, kupa sayıları, vitrin, platin rafı, oyunlar), Oyunlar (oyun başına başarım
  listesi, ilerleme), Profil düzenleme, Gelen tebrikler, Ayarlar.
- **Profil kişiselleştirme:** kendi yüklediği kapak görseli ve profil fotoğrafı (yükleme + kırpma, Supabase Storage),
  kısa tanıtım yazısı, vitrin (seçtiği 4 başarım). Kullanıcı Steam görselinden otomatik renk teması yerine kendi kapak/fotoğrafını istedi.
- Gelen tebrikler uygulamada bildirim olarak görünür (başarım bildiriminden daha sade, sessiz).
- Ayarlarda **"Sıralamada görünme"** seçeneği (varsayılan: görün). Kapalıysa kullanıcı 9.3'teki sıralamalarda yer almaz;
  profili yine herkese açıktır (benim önerim, kullanıcı onayladı).

## 9. Web sitesi

Onaylanan görsel yön: `.superpowers/brainstorm/300-1797342486/content/screens-v2.html`.

- **Ana sayfa:** üstte arkadaşın en son platini (oyunun büyük görseli üzerinde), arkadaşlardan son açılan başarımlar akışı
  (oyun görseli, kupa, nadirlik), "Şu an oyunda", arkadaşların oynadığı oyunların kapakları.
- **Arama:** oyuncu ve oyun. Oyun araması v1'de veritabanında bulunan (herhangi bir kullanıcının sahip olduğu) oyunlarla sınırlı (benim kararım).
- **Oyun sayfası:** büyük görsel, kapak, kupa dağılımı, platin oranı, giriş yaptıysa kendi ilerlemen, oynayan arkadaşlar;
  başarım listesi açıklama, nadirlik, kupa ve "kim açtı" ile; filtreler (tümü/açtıklarım/kalanlar/en nadir); gizli başarımlar tıklayınca açılır.
- **Profil:** kapak, profil fotoğrafı, ad, tanıtım, seviye/platin/başarım sayıları, vitrin, platin rafı, oyunlar ve ilerleme çubukları,
  ve **ilerleme zaman çizelgesi** (9.1). Gerçek verilerle bir önizleme sayfası yapıldı ve kullanıcıya gösterildi (depoda değil).
- **Yetişkin içerik:** Steam içerik etiketi 3 veya 4 olan ya da 1 olup 2 (şiddet) olmayan oyunların kapak görselleri
  herkese açık sayfalarda gösterilmez, yerine "18+" kutusu (önizlemede uygulandı; benim kararım).
- **Steam ile giriş** (yalnızca sosyal eylemler için):
  - **Tebrik/tepki:** arkadaşın platinine veya başarımına tepki bırakma; sahibi uygulamada bildirim alır.
  - **Notlar:** bir başarımı açan kişi oyun sayfasında o başarıma ipucu/not yazabilir; açmamış olanlar spoiler perdesi arkasında görür.
- **Yıllık özet:** yıl sonunda her kullanıcıya en çok oynanan oyunlar, en nadir başarım, platinler içeren paylaşılabilir bir sayfa.
  Steam yıllık oynama süresi vermediği için uygulama **ilk sürümünden (aşama 2) itibaren oyun oturumlarını kaydeder**
  (aşama 1 yalnızca Steam'in toplam oynama süresini saklar) (`RunningAppID`
  başlangıç/bitiş). İlk tam özet 2027 sonunda; 2026 için özet beklenmiyor (benim kararım).
- **"Şu an oyunda":** yalnızca uygulaması açık olan kullanıcılar, uygulamanın bildirdiği çalışan oyuna göre. Sunucuda
  periyodik Steam sorgusu yok (benim kararım: API bütçesi ve gizlilik).
- **Erişim modeli: yarı açık (kullanıcı kararı).**
  - Her Steam kullanıcısı uygulamayı kurup katılabilir; davet gerekmez.
  - Profiller, oyun sayfaları ve başarım listeleri herkese açıktır; uygulamayı kurmamış biri de linkle görebilir.
    Oyuncu araması tüm kullanıcıları bulur.
  - **Tepki/tebrik ve oyun sayfası notları yalnızca arkadaşlar arasıdır:** yalnızca arkadaşın içeriğine tepki
    bırakılır; notları yalnızca yazanın arkadaşları görür ve yazabilir. Böylece yabancıdan içerik gelmez, denetim yükü oluşmaz.
  - Giriş yapmamış ziyaretçi ana sayfada arkadaş akışı yerine arama kutusunu ve öne çıkan oyunları/son platinleri görür.
  - Sitede Steam ile girip uygulamayı kurmamış biri gezebilir, arkadaşlarına tepki bırakabilir ve (kütüphanesi sitede
    ilk girişte aktarıldığı için, 9.2) not ve rehber yazabilir. Profil kişiselleştirme ve canlı başarım yakalama yalnızca
    uygulamadadır (benim kararım; 9.2 ile güncellendi).
  - Yüklenen kapak/profil fotoğrafları herkese açık profilde göründüğü için boyut ve tür sınırı konur; içerik denetimi v1'de yok.
  - **İstisna — rehberler herkese açıktır** (9.2): kayıtlı herkes yazar, herkes okur. Tepki ve notlar arkadaşlar arasında kalır.

### 9.1 İlerleme zaman çizelgesi (profil) — kullanıcı kararı

- Aylık çubuk grafik: her ay açılan başarım sayısı ve kazanılan puan; kullanıcının ilk açılışından bugüne
  (`user_achievements.unlocked_at` + platin puanları `user_games.platinum_at`).
- Grafiğin üstünde işaretler: seviye atlanan anlar ve platinler ("Mart 2023 · ELDEN RING platini").
- Bir aya tıklayınca o ay açılan başarımların listesi.
- Oyun sayfasında açılan/kalan ayrımı zaten var (filtreler ve ilerleme çubuğu).

### 9.2 Rehberler — kullanıcı kararı: herkese açık

- **Kim yazar:** siteye Steam ile giriş yapmış herkes. **Benim önerim (onaylandı):** yalnızca o oyun kütüphanesinde olan
  yazabilir; rehberin yanında yazarın o oyundaki ilerlemesi gösterilir ("yazar platin almış").
  Bunun için sitede ilk girişte de kütüphane aktarılır (aynı `sync-library`/`sync-games` fonksiyonlarıyla; canlı algılama
  yine yalnızca uygulamada) — benim kararım.
- **İçerik:** zorluk (1–10), tahmini süre, kaç kez baştan oynanacağı, kaçırılabilir başarımlar, yol haritası (adımlar),
  her başarım için ipucu. Oyun sayfasındaki her başarımdan ilgili rehber ipucuna bağlantı.
- **Okuyucular:** oy verir (faydalı/değil); oylar "popüler" sıralamasını belirler.
- **Rehberler sayfası:** Popüler, Son eklenenler, oyun adıyla arama ve filtre.
- **Denetim:** her rehberde "Şikâyet et"; şikâyetler yönetici ekranına düşer, yönetici rehberi gizler/kaldırır.
  Yönetici: proje sahibi (`app_metadata.role = 'admin'`, yalnızca servis rolü yazar).

### 9.3 Sıralama — kullanıcı kararı: herkese açık

- Kayıtlı herkes görünür ("Sıralamada görünme" ayarını kapatanlar hariç, bölüm 8).
- Sekmeler: Genel, Arkadaşlar, Ülke (ülke Steam profilindeki `loccountrycode` herkese açıksa).
- Ölçütler: puan (varsayılan), platin sayısı, başarım sayısı.
- Ayrı bir sayfadır; ana sayfa sosyal akış olarak kalır (bkz. anti-hedefler).

## 10. Tasarım dili

- Referans: GradientDeck'teki Letterboxd stili ("karanlık sinema lobisi") ve Raycast (karanlık, dokunsal paneller).
  Kodlarını/görsellerini kopyalamadan ruhunu alır.
- Neredeyse siyah zemin (#0b0d10 civarı), ince çizgiler, tek vurgu rengi (mercan, ~#ff6b4a) yalnızca eylemlerde;
  kupa renkleri (bronz #c98552, gümüş #c4ccd6, altın #e9b949, platin #a9dcff) yalnızca kupalarda. Mor yok.
- Başlıklarda tırnaklı yazı (taslakta Fraunces), arayüzde sade sans (Geist), sayılarda mono.
- Ekranı oyunların gerçek Steam görselleri doldurur (header, library_600x900, library_hero).
- Ana sayfa ve profilde rekabet öğesi yok; sıralama yalnızca kendi sayfasında.
- **Kalite çıtası yüksek:** inşa sırasında ayrı bir görsel cila adımı yapılır; kurulu `interfaces` (better-ui,
  better-layout, better-typography) ve `emil-design-eng` (animasyon, hissiyat) eklentileri kullanılır.

## 11. Aşamalar (önerilen sıra)

1. Supabase kurulumu, Steam girişi, ilk aktarım, puan/seviye hesabı.
2. Uygulama: algılama denemesi (5.2 varsayımı) → canlı algılama, bildirim ve sesler, tepsi, otomatik güncelleme.
3. Uygulama: profil ekranları ve kişiselleştirme (kapak, fotoğraf, vitrin).
4. Site: ana sayfa, arama, oyun sayfası, profil ve ilerleme zaman çizelgesi, sıralama (salt okunur).
5. Site: Steam ile giriş, tebrik/tepki, notlar, rehber yazma/oylama/şikâyet ve yönetici ekranı; uygulamada gelen tebrikler.
6. Yıllık özet.
Her aşamanın sonunda görsel cila.

## 11.1 Dağıtım (benim kararım)

- Kaynak kod açık GitHub deposunda: https://github.com/Ralwuin/kupalik (kullanıcı kararı; her güncelleme oraya gönderilir).
  Depo açık olduğu için hiçbir gizli anahtar (Steam API anahtarı, Supabase servis anahtarı) depoya girmez; yalnızca
  `.env.example` girer.
- Kurulum dosyası ve güncellemeler bu deponun **GitHub Releases** bölümünde barındırılır; Tauri updater oradan okur (benim kararım).
- "Ücretsiz" kısıtı nedeniyle v1 imzasız dağıtılır: arkadaşlar ilk kurulumda Windows SmartScreen uyarısında bir kez
  "Ek bilgi → Yine de çalıştır" der. Bu can sıkarsa sonradan ucuz bir imzalama hizmeti eklenebilir.

## 12. İnşa edene bırakılanlar

- Rehber metin biçimi ve düzenleyicisi (ör. Markdown + önizleme), güvenli gösterim (HTML temizleme), rehber başına kötüye kullanım sınırları.
- Sıralamanın hesaplanma biçimi (anlık sorgu mu, periyodik özet tablo mu).

- Yerel Steam dosya biçiminin çözülmesi ve izleme yöntemi (5.2'deki deneme sonucuna göre).
- Steam şeması ve global yüzdelerin önbellek/yenileme sıklığı, API limitine göre.
- Veritabanı şemasının ayrıntıları (platform alanı ile, ileride Epic vb. için).
- Steam OpenID → Supabase oturumu bağlama yöntemi (özel JWT vb.).
- Gizli başarımların açıklaması Steam'den alınamazsa "Gizli başarım" gösterimi.
- Ses dosyalarının üretimi, simge ve logo.
- Kalıcı ad (şimdilik "Kupalık").
