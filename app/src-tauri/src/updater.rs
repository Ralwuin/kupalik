//! Otomatik güncelleme: açılışta ve 24 saatte bir GitHub Releases'taki `latest.json` denetlenir.
//! Güncelleme imzası uygulamadaki genel anahtarla doğrulanır. Oyun açıkken kurulmaz (oyunu bölmemek için):
//! oyun kapanınca kısa, sessiz kurulum çalışır ve uygulama yeni sürümle yeniden açılır.

use crate::steam_locator::running_app_id;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

pub const CHECK_EVERY: Duration = Duration::from_secs(24 * 3600);
const GAME_WAIT: Duration = Duration::from_secs(60);

async fn check_and_install(app: &AppHandle) -> Result<(), tauri_plugin_updater::Error> {
    let Some(update) = app.updater()?.check().await? else { return Ok(()) };
    while running_app_id() != 0 {
        tokio::time::sleep(GAME_WAIT).await;
    }
    update.download_and_install(|_, _| {}, || {}).await?;
    app.restart();
}

pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        // Açılışın hemen yükünü artırmamak için kısa bir gecikme.
        tokio::time::sleep(Duration::from_secs(30)).await;
        loop {
            if let Err(e) = check_and_install(&app).await {
                eprintln!("güncelleme denetlenemedi: {e}");
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}
