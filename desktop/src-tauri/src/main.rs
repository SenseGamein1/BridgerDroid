#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    {
        // AppImage wrappers override GST_PLUGIN_SYSTEM_PATH_1_0 to $APPDIR only, hiding host
        // GStreamer plugins (appsink, avdec_h264/vah264dec). Append existing host paths so
        // WebKitGTK can decode H.264 mirroring streams cleanly.
        let host_dirs = [
            "/usr/lib/gstreamer-1.0",
            "/usr/lib64/gstreamer-1.0",
            "/usr/lib/x86_64-linux-gnu/gstreamer-1.0",
            "/usr/lib/aarch64-linux-gnu/gstreamer-1.0",
        ];
        let mut parts: Vec<String> = std::env::var("GST_PLUGIN_SYSTEM_PATH_1_0")
            .ok()
            .filter(|s| !s.is_empty())
            .map(|s| s.split(':').map(String::from).collect())
            .unwrap_or_default();
        for dir in host_dirs {
            if std::path::Path::new(dir).is_dir() && !parts.iter().any(|p| p == dir) {
                parts.push(dir.to_string());
            }
        }
        if !parts.is_empty() {
            std::env::set_var("GST_PLUGIN_SYSTEM_PATH_1_0", parts.join(":"));
        }
    }
    bridgerdroid_desktop_lib::run();
}
