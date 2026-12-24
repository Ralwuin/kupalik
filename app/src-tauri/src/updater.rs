//! Otomatik güncelleme: açılışta ve 24 saatte bir GitHub Releases'taki `latest.json` denetlenir.
//! Güncelleme imzası uygulamadaki genel anahtarla doğrulanır. Oyun açıkken kurulmaz (oyunu bölmemek için):
//! oyun kapanınca kısa, sessiz kurulum çalışır ve uygulama yeni sürümle yeniden açılır.

use crate::steam_locator::running_app_id;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

/// Ayarlar ekranında gösterilen güncelleme durumu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateState {
    Checking,
    UpToDate,
    Downloading,
    ReadyAfterGame,
    Failed,
    /// Geliştirici derlemesi: güncelleme denetlenmez.
    Disabled,
}

static STATE: std::sync::Mutex<UpdateState> = std::sync::Mutex::new(if cfg!(debug_assertions) { UpdateState::Disabled } else { UpdateState::Checking });

pub fn state() -> UpdateState {
    *STATE.lock().expect("güncelleme durumu")
}

fn set(s: UpdateState) {
    *STATE.lock().expect("güncelleme durumu") = s;
}

pub const CHECK_EVERY: Duration = Duration::from_secs(24 * 3600);
const GAME_WAIT: Duration = Duration::from_secs(60);

async fn wait_for_game() {
    while running_app_id() != 0 {
        set(UpdateState::ReadyAfterGame);
        tokio::time::sleep(GAME_WAIT).await;
    }
}

async fn check_and_install(app: &AppHandle) -> Result<(), tauri_plugin_updater::Error> {
    set(UpdateState::Checking);
    let Some(update) = app.updater()?.check().await? else {
        set(UpdateState::UpToDate);
        return Ok(());
    };
    wait_for_game().await;
    set(UpdateState::Downloading);
    let bytes = update.download(|_, _| {}, || {}).await?;
    // İndirme sürerken oyun açılmış olabilir: kurulum oyunu bölmesin.
    wait_for_game().await;
    update.install(bytes)?;
    app.restart();
}

pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        // Açılışın hemen yükünü artırmamak için kısa bir gecikme.
        tokio::time::sleep(Duration::from_secs(30)).await;
        loop {
            if let Err(e) = check_and_install(&app).await {
                set(UpdateState::Failed);
                eprintln!("güncelleme denetlenemedi: {e}");
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}
