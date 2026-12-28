# Yayın derlemesi. Derleyici, kaynak dosyaların tam yollarını (C:\Users\<ad>\...) programın içine yazar;
# burada kısaltılır, sonra program taranır: bu bilgisayarın kullanıcı adı kalmışsa derleme başarısız sayılır.
# Kullanım: powershell -NoProfile -ExecutionPolicy Bypass -File app\scripts\build-release.ps1 [-NoBundle]
param([switch]$NoBundle)
$ErrorActionPreference = 'Stop'
$app = Split-Path $PSScriptRoot -Parent
$repo = Split-Path $app -Parent
if (-not (Test-Path (Join-Path $app 'src-tauri\sounds\private\unlock.wav'))) { throw 'Başarım sesi (sounds\private\unlock.wav) yok: bkz. sounds\README.md.' }

# Sonra yazılan eşleşme önceliklidir: proje klasörü kullanıcı klasörünün içinde olabilir.
$env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=~", "--remap-path-prefix=$repo=kupalik" -join [char]0x1f
Push-Location $app
try {
  npx.cmd tauri build --no-bundle
  if ($LASTEXITCODE -ne 0) { throw "Derleme başarısız ($LASTEXITCODE)." }
} finally {
  Pop-Location
  Remove-Item Env:CARGO_ENCODED_RUSTFLAGS -ErrorAction SilentlyContinue
}

# Program düz metin (UTF-8) ve UTF-16 olarak taranır. Kısa adlar ("Can") başka sözcüklerin içinde de geçer:
# onlarda yalnızca kullanıcı klasörünün yolu aranır.
$latin = [Text.Encoding]::GetEncoding(28591)
$text = $latin.GetString([IO.File]::ReadAllBytes((Join-Path $app 'src-tauri\target\release\kupalik.exe')))
$user = Split-Path $env:USERPROFILE -Leaf
$needles = @("Users\$user", "Users/$user") + @($user, $env:USERNAME, $env:COMPUTERNAME | Where-Object { $_.Length -ge 5 }) | Select-Object -Unique
foreach ($needle in $needles) {
  foreach ($enc in [Text.Encoding]::UTF8, [Text.Encoding]::Unicode) {
    if ($text.IndexOf($latin.GetString($enc.GetBytes($needle)), [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      throw 'Programın içinde bu bilgisayara ait bir ad kaldı: YAYINLAMA.'
    }
  }
}
Write-Output 'Temiz: programın içinde kullanıcı ya da bilgisayar adı yok.'
if ($NoBundle) { return }

# İmza anahtarı yalnızca paketleme adımında ortamdadır; derlenen paketler onu göremez.
Push-Location $app
try {
  $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.kupalik\updater.key" -Raw
  $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
  npx.cmd tauri bundle
  if ($LASTEXITCODE -ne 0) { throw "Paketleme başarısız ($LASTEXITCODE)." }
} finally {
  Pop-Location
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}
