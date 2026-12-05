/// Every app command, so each window needs an `allow-<command>` permission to call it (RUST-08).
/// Keep in step with `generate_handler!` in lib.rs; capabilities/default.json grants them to the main window only.
const COMMANDS: &[&str] = &[
    "set_close_to_tray", "quit_app", "first_paint", "set_all_zoom", "ensure_window",
    "agent_reply", "agent_ready", "agent_tokens", "agent_cli_info", "agent_cli_path",
    "secret_get", "secret_set", "secret_delete", "toggle_mini", "open_pop_window", "write_text_file", "write_png", "read_text_file",
    "backups_dir", "image_dir", "pick_path", "import_image", "write_image", "list_images", "delete_image",
    "write_backup_zip", "write_auto_backup", "set_backup_folder", "read_backup_zip", "restore_backup_attachments", "fetch_ics",
    "voice_model_status", "voice_download", "voice_cancel_download", "voice_remove", "voice_start",
    "voice_input_devices", "voice_stop", "voice_cancel",
];

const WINDOWS_MANIFEST: &str = r#"
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*" />
    </dependentAssembly>
  </dependency>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
      <activeCodePage xmlns="http://schemas.microsoft.com/SMI/2019/WindowsSettings">UTF-8</activeCodePage>
    </windowsSettings>
  </application>
</assembly>
"#;

fn main() {
    let attrs = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS))
        .windows_attributes(tauri_build::WindowsAttributes::new().app_manifest(WINDOWS_MANIFEST));
    tauri_build::try_build(attrs).expect("failed to run tauri-build");
}
