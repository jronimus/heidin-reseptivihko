fn main() {
    let source_icon = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap())
        .join("icons")
        .join("icon.ico");
    let build_icon = std::env::temp_dir().join("heidin-reseptivihko-build-icon.ico");
    std::fs::copy(&source_icon, &build_icon).expect("Windows-kuvaketta ei voitu valmistella");

    let windows = tauri_build::WindowsAttributes::new().window_icon_path(build_icon);
    let attributes = tauri_build::Attributes::new().windows_attributes(windows);
    tauri_build::try_build(attributes).expect("Tauri-rakennuskomennon suoritus epäonnistui");
}
