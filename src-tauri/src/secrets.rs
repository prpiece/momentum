//! The account's refresh token in the OS keychain (v1.1 spec, "Token storage"), and the sync device id,
//! kept outside the database file so a copied database is detected (SYNC-06).
//! Only named keys are allowed, so the webview can't use this as a general keychain reader.

const KEYS: &[&str] = &["refresh_token", "device_id", "backup_passphrase"];

/// The service is the app identifier, so a dev or sync-test run (other identifier) never touches the installed app's token.
fn entry(identifier: &str, key: &str) -> Result<keyring::Entry, String> {
    if !KEYS.contains(&key) {
        return Err(format!("unknown secret {key}"));
    }
    keyring::Entry::new(identifier, key).map_err(map_keyring_err)
}

fn map_keyring_err(e: keyring::Error) -> String {
    match e {
        keyring::Error::NoStorageAccess(_) | keyring::Error::PlatformFailure(_) => {
            format!("KEYRING_UNAVAILABLE: {e}")
        }
        other => other.to_string(),
    }
}

#[tauri::command]
pub async fn secret_get(app: tauri::AppHandle, key: String) -> Result<Option<String>, String> {
    let id = app.config().identifier.clone();
    tauri::async_runtime::spawn_blocking(move || match entry(&id, &key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(map_keyring_err(e)),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn secret_set(app: tauri::AppHandle, key: String, value: String) -> Result<(), String> {
    let id = app.config().identifier.clone();
    tauri::async_runtime::spawn_blocking(move || entry(&id, &key)?.set_password(&value).map_err(map_keyring_err))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn secret_delete(app: tauri::AppHandle, key: String) -> Result<(), String> {
    let id = app.config().identifier.clone();
    tauri::async_runtime::spawn_blocking(move || match entry(&id, &key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(map_keyring_err(e)),
    })
    .await
    .map_err(|e| e.to_string())?
}
