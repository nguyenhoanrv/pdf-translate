//! Whether this install can update itself in place. macOS and Windows always can. On Linux only an AppImage can: the updater
//! replaces the AppImage file named by `APPIMAGE`, so it must really be running from one. A `.deb`/`.rpm` install would need root
//! (`pkexec dpkg -i`) and the release manifest has no key for it, and a directory extracted from an AppImage has no `APPIMAGE`, where
//! the plugin would overwrite the running executable itself. The webview calls `updates_supported` before every update check.

use std::path::Path;

/// `bundle_type` is the packaging the binary was built for (`None` when unknown); `appimage` is the value of `APPIMAGE`.
pub fn supported(linux: bool, bundle_is_appimage: bool, appimage: Option<&Path>) -> bool {
    if !linux {
        return true;
    }
    bundle_is_appimage
        && appimage.is_some_and(|p| {
            p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("AppImage"))
        })
}

#[tauri::command]
pub fn updates_supported() -> bool {
    let appimage = std::env::var_os("APPIMAGE");
    supported(
        cfg!(target_os = "linux"),
        matches!(tauri::utils::platform::bundle_type(), Some(tauri::utils::config::BundleType::AppImage)),
        appimage.as_deref().map(Path::new),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("twinlex-updates-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn other_platforms_always_update() {
        assert!(supported(false, false, None));
    }

    #[test]
    fn linux_needs_an_appimage_file_and_the_appimage_build() {
        let dir = scratch("appimage");
        let image = dir.join("Twinlex.PDF_0.1.2_amd64.AppImage");
        std::fs::write(&image, b"x").unwrap();
        assert!(supported(true, true, Some(&image)));
        assert!(!supported(true, true, None), "APPIMAGE chưa đặt: bản đã giải nén hoặc chạy thẳng binary");
        assert!(!supported(true, false, Some(&image)), "bản .deb/.rpm hoặc binary dựng thường");
        assert!(!supported(true, true, Some(&dir.join("không-có.AppImage"))), "tệp không tồn tại");
        let other = dir.join("tep.bin");
        std::fs::write(&other, b"x").unwrap();
        assert!(!supported(true, true, Some(&other)), "không đuôi .AppImage");
        assert!(!supported(true, true, Some(&dir)), "thư mục");
        let _ = std::fs::remove_dir_all(dir);
    }

    /// The release is built from `tauri.conf.json` as it is: it must keep the release key, the HTTPS endpoint and signed versions, and never
    /// carry the test-build overrides (plain HTTP, another key) the updater checks pass through `--config`.
    #[test]
    fn the_release_config_has_no_test_override() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater = &config["plugins"]["updater"];
        assert!(updater.get("dangerousInsecureTransportProtocol").is_none(), "cờ chỉ dành cho bản thử");
        assert_eq!(updater["requireSignedVersion"], true);
        let endpoints = updater["endpoints"].as_array().expect("endpoints");
        assert!(!endpoints.is_empty() && endpoints.iter().all(|e| e.as_str().is_some_and(|e| e.starts_with("https://"))), "endpoint phải là HTTPS");
        assert_eq!(
            updater["pubkey"],
            "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDY3Q0E4RjQzMDAzNENGRkQKUldUOXp6UUFRNC9LWjlmNmhSY2E2S2NCdk03b1hOQlhUamFrbTllMU85OTFhVmFjVjljQmo5ckIK",
            "khóa công khai phát hành"
        );
    }
}
