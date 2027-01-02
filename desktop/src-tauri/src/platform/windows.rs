use std::mem::size_of;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use super::{
    AudioEndpointDto, AudioMixerSnapshot, AudioSessionDto, FirewallStatus, MediaSnapshot,
    PlatformBackend, RichToastPayload, ToastActionCallback, VcamStatusDto,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const VCAM_SHM_WIDTH: u32 = 1280;
const VCAM_SHM_HEIGHT: u32 = 720;
const VCAM_SHM_HEADER: usize = 32; // magic(4), width(4), height(4), seq(8), flags(4), reserved(8)
const VCAM_SHM_BYTES: usize = VCAM_SHM_HEADER + (VCAM_SHM_WIDTH as usize * VCAM_SHM_HEIGHT as usize * 4);

#[derive(Default)]
struct CpuTimesState {
    idle: u64,
    kernel: u64,
    user: u64,
    initialized: bool,
}

pub struct WindowsBackend {
    cpu_state: Mutex<CpuTimesState>,
    mic_tx: Mutex<Option<std::sync::mpsc::Sender<MicAudioMsg>>>,
    phone_audio_tx: Mutex<Option<std::sync::mpsc::Sender<MicAudioMsg>>>,
    loopback_stop: Mutex<Option<Arc<AtomicBool>>>,
    vcam_frames: AtomicU64,
    vcam_dims: Mutex<(u32, u32)>,
    vcam_shm: Mutex<Option<usize>>,
    vcam_lib: Mutex<Option<usize>>,
    vcam_session_active: AtomicBool,
    vcam_session_error: Mutex<Option<String>>,
}

enum MicAudioMsg {
    Pcm(u32, Vec<u8>, Option<String>),
    Stop,
}

impl WindowsBackend {
    pub fn new() -> Self {
        Self {
            cpu_state: Mutex::new(CpuTimesState::default()),
            mic_tx: Mutex::new(None),
            phone_audio_tx: Mutex::new(None),
            loopback_stop: Mutex::new(None),
            vcam_frames: AtomicU64::new(0),
            vcam_dims: Mutex::new((VCAM_SHM_WIDTH, VCAM_SHM_HEIGHT)),
            vcam_shm: Mutex::new(None),
            vcam_lib: Mutex::new(None),
            vcam_session_active: AtomicBool::new(false),
            vcam_session_error: Mutex::new(None),
        }
    }
}

impl PlatformBackend for WindowsBackend {
    fn platform_name(&self) -> &'static str {
        "windows"
    }

    fn hostname(&self) -> String {
        std::env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows-PC".to_string())
    }

    fn check_firewall(&self, port: u16) -> FirewallStatus {
        let mut cmd = Command::new("netsh");
        cmd.args([
            "advfirewall",
            "firewall",
            "show",
            "rule",
            "name=BridgerDroid Private LAN",
        ])
        .creation_flags(CREATE_NO_WINDOW);

        match cmd.output() {
            Ok(res) => {
                let stdout = String::from_utf8_lossy(&res.stdout);
                let present = res.status.success() && stdout.contains("BridgerDroid Private LAN");
                FirewallStatus {
                    supported: true,
                    private_rule_present: present,
                    details: if present {
                        format!("Windows Firewall Private LAN rule active (port {port})")
                    } else {
                        format!(
                            "Private LAN rule not yet registered for TCP/UDP {port}. Click 'Configure' or run installer."
                        )
                    },
                }
            }
            Err(err) => FirewallStatus {
                supported: true,
                private_rule_present: false,
                details: format!("Could not query netsh firewall: {err}"),
            },
        }
    }

    fn ensure_private_firewall_rule(&self, port: u16) -> Result<String, String> {
        let exe = std::env::current_exe().map_err(|e| format!("current_exe failed: {e}"))?;
        let exe_str = exe.to_string_lossy();
        let _port_str = port.to_string();

        let _ = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "delete",
                "rule",
                "name=BridgerDroid Private LAN",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        let tcp_ports = if matches!(port, 53317 | 53321..=53326) {
            "53317,53318,53321-53326".to_string()
        } else {
            format!("{port},53317,53318,53321-53326")
        };
        let udp_ports = if matches!(port, 53317 | 53321..=53325) {
            "53317,53321-53325".to_string()
        } else {
            format!("{port},53317,53321-53325")
        };

        let tcp = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "add",
                "rule",
                "name=BridgerDroid Private LAN",
                "dir=in",
                "action=allow",
                "profile=private",
                "protocol=TCP",
                &format!("localport={tcp_ports}"),
                &format!("program={exe_str}"),
                "enable=yes",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to invoke netsh: {e}"))?;

        if !tcp.status.success() {
            let err_msg = String::from_utf8_lossy(&tcp.stderr).trim().to_string();
            let out_msg = String::from_utf8_lossy(&tcp.stdout).trim().to_string();
            return Err(format!(
                "Firewall rule requires Administrator privileges ({out_msg} {err_msg}). Use the installer or run as Administrator once."
            ));
        }

        let _ = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "add",
                "rule",
                "name=BridgerDroid Private LAN",
                "dir=in",
                "action=allow",
                "profile=private",
                "protocol=UDP",
                &format!("localport={udp_ports}"),
                &format!("program={exe_str}"),
                "enable=yes",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        Ok(format!(
            "Configured Windows Firewall Private LAN rules (TCP {tcp_ports} / UDP {udp_ports})"
        ))
    }

    fn process_ram_mb(&self) -> f64 {
        use windows::Win32::System::ProcessStatus::{
            K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
        };
        use windows::Win32::System::Threading::GetCurrentProcess;

        unsafe {
            let mut pmc = PROCESS_MEMORY_COUNTERS::default();
            if K32GetProcessMemoryInfo(
                GetCurrentProcess(),
                &mut pmc,
                size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
            )
            .as_bool()
            {
                let mb = pmc.WorkingSetSize as f64 / (1024.0 * 1024.0);
                return (mb * 10.0).round() / 10.0;
            }
        }
        0.0
    }

    fn system_accent_hex(&self) -> Option<String> {
        use windows::core::w;
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};

        let mut val: u32 = 0;
        let mut size = size_of::<u32>() as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!(r"Software\Microsoft\Windows\DWM"),
                w!("AccentColor"),
                RRF_RT_REG_DWORD,
                None,
                Some(&mut val as *mut u32 as *mut core::ffi::c_void),
                Some(&mut size),
            )
        };
        if status.is_ok() && val != 0 {
            let r = (val & 0xFF) as u8;
            let g = ((val >> 8) & 0xFF) as u8;
            let b = ((val >> 16) & 0xFF) as u8;
            return Some(format!("#{r:02X}{g:02X}{b:02X}"));
        }
        None
    }

    fn is_launch_on_startup(&self) -> bool {
        use windows::core::w;
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
        let mut size: u32 = 0;
        let res = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!(r"Software\Microsoft\Windows\CurrentVersion\Run"),
                w!("BridgerDroid"),
                RRF_RT_REG_SZ,
                None,
                None,
                Some(&mut size),
            )
        };
        res.is_ok() && size > 0
    }

    fn set_launch_on_startup(&self, enabled: bool) -> Result<(), String> {
        use windows::core::{w, HSTRING};
        use windows::Win32::System::Registry::{
            RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegSetValueExW, HKEY,
            HKEY_CURRENT_USER, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE, REG_SZ,
        };

        let mut hkey = HKEY::default();
        let open_res = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                w!(r"Software\Microsoft\Windows\CurrentVersion\Run"),
                0,
                None,
                REG_OPTION_NON_VOLATILE,
                KEY_SET_VALUE,
                None,
                &mut hkey,
                None,
            )
        };
        if open_res.is_err() {
            return Err(format!("Failed to open Windows Run key: {open_res:?}"));
        }

        let result = if enabled {
            let exe = std::env::current_exe().map_err(|e| format!("current_exe: {e}"))?;
            let cmd = format!("\"{}\" --minimized", exe.to_string_lossy());
            let wide = HSTRING::from(cmd);
            let bytes = unsafe {
                std::slice::from_raw_parts(wide.as_ptr() as *const u8, (wide.len() + 1) * 2)
            };
            let set_res =
                unsafe { RegSetValueExW(hkey, w!("BridgerDroid"), 0, REG_SZ, Some(bytes)) };
            if set_res.is_err() {
                Err(format!("Failed to write startup value: {set_res:?}"))
            } else {
                Ok(())
            }
        } else {
            let _ = unsafe { RegDeleteValueW(hkey, w!("BridgerDroid")) };
            Ok(())
        };

        unsafe {
            let _ = RegCloseKey(hkey);
        }
        result
    }

    fn send_unicode_text(&self, text: &str) -> Result<(), String> {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
            KEYEVENTF_UNICODE,
        };

        let mut inputs: Vec<INPUT> = Vec::with_capacity(text.len() * 2);
        for code in text.encode_utf16() {
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: Default::default(),
                        wScan: code,
                        dwFlags: KEYEVENTF_UNICODE,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
            inputs.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: Default::default(),
                        wScan: code,
                        dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
        }
        if inputs.is_empty() {
            return Ok(());
        }
        let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
        if sent == 0 {
            Err("Win32 SendInput was blocked (target window may be elevated)".to_string())
        } else {
            Ok(())
        }
    }

    fn try_acquire_single_instance(&self, on_wake: Box<dyn Fn() + Send + Sync>) -> bool {
        use windows::core::w;
        use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, WAIT_OBJECT_0};
        use windows::Win32::System::Threading::{
            CreateEventW, CreateMutexW, SetEvent, WaitForSingleObject, INFINITE,
        };

        let mutex = unsafe { CreateMutexW(None, true, w!("Local\\BridgerDroid_SingleInstance")) };
        let already = unsafe { GetLastError() == ERROR_ALREADY_EXISTS };
        if already || mutex.is_err() {
            if let Ok(ev) =
                unsafe { CreateEventW(None, false, false, w!("Local\\BridgerDroid_WakeUi")) }
            {
                unsafe {
                    let _ = SetEvent(ev);
                }
            }
            return false;
        }
        if let Ok(m) = mutex {
            let _ = m;
        }

        if let Ok(ev) =
            unsafe { CreateEventW(None, false, false, w!("Local\\BridgerDroid_WakeUi")) }
        {
            let raw_ev = ev.0 as usize;
            std::thread::spawn(move || {
                let handle = windows::Win32::Foundation::HANDLE(raw_ev as *mut core::ffi::c_void);
                loop {
                    let wait = unsafe { WaitForSingleObject(handle, INFINITE) };
                    if wait == WAIT_OBJECT_0 {
                        on_wake();
                    }
                }
            });
        }
        true
    }

    fn start_global_otp_hotkey(&self, on_hotkey: Box<dyn Fn() + Send + Sync>) {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            RegisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

        std::thread::spawn(move || unsafe {
            if RegisterHotKey(None, 1, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, 0x56).is_err() {
                return;
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                if msg.message == WM_HOTKEY {
                    on_hotkey();
                }
            }
        });
    }

    fn drag_file_out(&self, local_path: &str) -> Result<(), String> {
        // Stage uncompressed file path as Win32 CF_HDROP on clipboard
        let path_owned = local_path.to_string();
        std::thread::spawn(move || {
            let _ = perform_ole_drag_file(&path_owned);
        });
        Ok(())
    }

    fn start_native_file_drag(&self, local_path: &str) -> Result<(), String> {
        self.start_native_file_drag_with_hwnd(0, local_path)
    }

    fn start_native_file_drag_with_hwnd(&self, hwnd_raw: isize, local_path: &str) -> Result<(), String> {
        // TRUE native Windows Explorer/Shell OLE DoDragDrop (CF_HDROP + IShellItem)
        // Executed synchronously on the calling UI STA thread — never overwrites clipboard on failure.
        perform_shell_drag_drop(hwnd_raw, local_path)
    }

    fn show_native_toast(&self, title: &str, body: &str) {
        self.show_rich_toast(
            RichToastPayload {
                title: title.to_string(),
                body: body.to_string(),
                ..Default::default()
            },
            None,
        );
    }

    fn show_rich_toast(&self, payload: RichToastPayload, on_action: Option<ToastActionCallback>) {
        use windows::core::{Interface, HSTRING};
        use windows::Data::Xml::Dom::XmlDocument;
        use windows::Foundation::TypedEventHandler;
        use windows::UI::Notifications::{
            ToastActivatedEventArgs, ToastNotification, ToastNotificationManager,
        };

        ensure_toast_aumid();

        let mut visual_parts = String::new();
        // Phone notifications use ONLY the source app icon (never a big BridgerDroid logo)
        let logo_owned = if payload.is_phone_notification {
            payload.app_logo_path.clone()
        } else {
            payload.app_logo_path.clone().or_else(bridgerdroid_logo_path)
        };
        if let Some(logo) = &logo_owned {
            let uri = path_to_file_uri(logo);
            visual_parts.push_str(&format!(
                "<image placement=\"appLogoOverride\" hint-crop=\"circle\" src=\"{}\"/>",
                xml_escape(&uri)
            ));
        }
        visual_parts.push_str(&format!(
            "<text>{}</text>",
            xml_escape(&payload.title)
        ));
        if !payload.body.is_empty() {
            visual_parts.push_str(&format!(
                "<text>{}</text>",
                xml_escape(&payload.body)
            ));
        }
        if !payload.attribution.is_empty() {
            visual_parts.push_str(&format!(
                "<text placement=\"attribution\">{}</text>",
                xml_escape(&payload.attribution)
            ));
        }
        if let Some(hero) = &payload.hero_image_path {
            let uri = path_to_file_uri(hero);
            visual_parts.push_str(&format!(
                "<image placement=\"hero\" src=\"{}\"/>",
                xml_escape(&uri)
            ));
        }
        if payload.progress_indeterminate || payload.progress_value.is_some() {
            let p_title = xml_escape(payload.progress_title.as_deref().unwrap_or("Progress"));
            let p_val = if payload.progress_indeterminate {
                "indeterminate".to_string()
            } else {
                format!("{:.2}", payload.progress_value.unwrap_or(0.0).clamp(0.0, 1.0))
            };
            let p_status = if payload.progress_indeterminate {
                "In progress...".to_string()
            } else {
                format!("{}%", (payload.progress_value.unwrap_or(0.0).clamp(0.0, 1.0) * 100.0).round() as u32)
            };
            visual_parts.push_str(&format!(
                "<progress title=\"{p_title}\" value=\"{p_val}\" status=\"{p_status}\"/>"
            ));
        }

        let mut actions_xml = String::new();
        let reply_act = payload.actions.iter().find(|a| a.supports_inline_reply);
        if let Some(ra) = reply_act {
            let args = xml_escape(&format!("reply\t{}\t{}", payload.notif_key, ra.action_key));
            let label = xml_escape(&ra.title);
            actions_xml.push_str(&format!(
                "<input id=\"replyBox\" type=\"text\" placeHolderContent=\"Reply...\"/>\
                 <action activationType=\"background\" arguments=\"{args}\" content=\"{label}\" hint-inputId=\"replyBox\"/>"
            ));
        }
        for act in payload.actions.iter().filter(|a| !a.supports_inline_reply).take(3) {
            let args = xml_escape(&format!("btn\t{}\t{}", payload.notif_key, act.action_key));
            let label = xml_escape(&act.title);
            actions_xml.push_str(&format!(
                "<action activationType=\"background\" arguments=\"{args}\" content=\"{label}\"/>"
            ));
        }
        if payload.show_open_action && !payload.notif_key.is_empty() && actions_xml.is_empty() {
            let open_args = xml_escape(&format!("btn\t{}\t__open__", payload.notif_key));
            actions_xml.push_str(&format!(
                "<action activationType=\"background\" arguments=\"{open_args}\" content=\"Open on Phone\"/>"
            ));
        }

        let actions_block = if actions_xml.is_empty() {
            String::new()
        } else {
            format!("<actions>{actions_xml}</actions>")
        };
        let audio_block = if payload.silent {
            "<audio silent=\"true\"/>"
        } else {
            ""
        };
        let launch_args = xml_escape(&format!("open\t{}\t__open__", payload.notif_key));
        let xml = format!(
            "<toast launch=\"{launch_args}\"><visual><binding template=\"ToastGeneric\">{visual_parts}</binding></visual>{actions_block}{audio_block}</toast>"
        );

        let Ok(doc) = XmlDocument::new() else { return };
        if doc.LoadXml(&HSTRING::from(xml)).is_err() {
            return;
        }
        let Ok(toast) = ToastNotification::CreateToastNotification(&doc) else {
            return;
        };
        if !payload.tag.is_empty() {
            let _ = toast.SetTag(&HSTRING::from(&payload.tag));
        }
        if !payload.group.is_empty() {
            let _ = toast.SetGroup(&HSTRING::from(&payload.group));
        }
        if let Some(cb) = on_action {
            let handler = TypedEventHandler::<ToastNotification, windows::core::IInspectable>::new(
                move |_sender, args_opt| {
                    if let Some(insp) = args_opt {
                        if let Ok(ta) = insp.cast::<ToastActivatedEventArgs>() {
                            let arg_str = ta
                                .Arguments()
                                .map(|s| s.to_string_lossy())
                                .unwrap_or_default();
                            let mut parts = arg_str.splitn(3, '\t');
                            let kind = parts.next().unwrap_or("");
                            let key = parts.next().unwrap_or("").to_string();
                            let act = parts.next().unwrap_or("").to_string();
                            if !key.is_empty() && !act.is_empty() {
                                let mut reply = String::new();
                                if kind == "reply" {
                                    if let Ok(user_in) = ta.UserInput() {
                                        if let Ok(val) = user_in.Lookup(&HSTRING::from("replyBox")) {
                                            if let Ok(pv) = val.cast::<windows::Foundation::IPropertyValue>() {
                                                if let Ok(txt) = pv.GetString() {
                                                    reply = txt.to_string_lossy();
                                                }
                                            }
                                        }
                                    }
                                }
                                cb(key, act, reply);
                            }
                        }
                    }
                    Ok(())
                },
            );
            let _ = toast.Activated(&handler);
        }
        if let Ok(notifier) = ToastNotificationManager::CreateToastNotifierWithId(
            &HSTRING::from("io.bridgerdroid.desktop"),
        ) {
            let _ = notifier.Show(&toast);
        }
    }

    fn remove_toast(&self, tag: &str, group: &str) {
        use windows::core::HSTRING;
        use windows::UI::Notifications::ToastNotificationManager;
        if tag.is_empty() {
            return;
        }
        if let Ok(hist) = ToastNotificationManager::History() {
            let _ = hist.RemoveGroupedTagWithId(
                &HSTRING::from(tag),
                &HSTRING::from(group),
                &HSTRING::from("io.bridgerdroid.desktop"),
            );
        }
    }

    fn clear_all_toasts(&self) {
        use windows::core::HSTRING;
        use windows::UI::Notifications::ToastNotificationManager;
        if let Ok(hist) = ToastNotificationManager::History() {
            let _ = hist.ClearWithId(&HSTRING::from("io.bridgerdroid.desktop"));
        }
    }

    fn pick_folder_dialog(&self) -> Option<String> {
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
            COINIT_APARTMENTTHREADED,
        };
        use windows::Win32::UI::Shell::{
            FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS,
            SIGDN_FILESYSPATH,
        };

        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let mut result: Option<String> = None;
            if let Ok(dialog) = CoCreateInstance::<_, IFileOpenDialog>(
                &FileOpenDialog,
                None,
                CLSCTX_ALL,
            ) {
                if let Ok(opts) = dialog.GetOptions() {
                    let _ = dialog.SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM);
                }
                if dialog.Show(None).is_ok() {
                    if let Ok(item) = dialog.GetResult() {
                        if let Ok(pwstr) = item.GetDisplayName(SIGDN_FILESYSPATH) {
                            result = pwstr.to_string().ok();
                            CoTaskMemFree(Some(pwstr.0 as *const _));
                        }
                    }
                }
            }
            if hr.is_ok() {
                CoUninitialize();
            }
            result
        }
    }

    fn save_file_dialog(&self, default_name: &str, filter_label: &str, filter_ext: &str) -> Option<String> {
        use windows::core::HSTRING;
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
            COINIT_APARTMENTTHREADED,
        };
        use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
        use windows::Win32::UI::Shell::{FileSaveDialog, IFileSaveDialog, FOS_FORCEFILESYSTEM, FOS_OVERWRITEPROMPT, SIGDN_FILESYSPATH};

        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let mut result = None;
            if let Ok(dialog) = CoCreateInstance::<_, IFileSaveDialog>(&FileSaveDialog, None, CLSCTX_ALL) {
                let label_w = HSTRING::from(filter_label);
                let pat_w = HSTRING::from(format!("*.{filter_ext}"));
                let spec = [COMDLG_FILTERSPEC {
                    pszName: windows::core::PCWSTR(label_w.as_ptr()),
                    pszSpec: windows::core::PCWSTR(pat_w.as_ptr()),
                }];
                let _ = dialog.SetFileTypes(&spec);
                let _ = dialog.SetDefaultExtension(&HSTRING::from(filter_ext));
                let _ = dialog.SetFileName(&HSTRING::from(default_name));
                if let Ok(opts) = dialog.GetOptions() {
                    let _ = dialog.SetOptions(opts | FOS_FORCEFILESYSTEM | FOS_OVERWRITEPROMPT);
                }
                if dialog.Show(None).is_ok() {
                    if let Ok(item) = dialog.GetResult() {
                        if let Ok(pwstr) = item.GetDisplayName(SIGDN_FILESYSPATH) {
                            result = pwstr.to_string().ok();
                            CoTaskMemFree(Some(pwstr.0 as *const _));
                        }
                    }
                }
            }
            if hr.is_ok() {
                CoUninitialize();
            }
            result
        }
    }

    fn open_file_dialog(&self, filter_label: &str, filter_ext: &str) -> Option<String> {
        use windows::core::HSTRING;
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
            COINIT_APARTMENTTHREADED,
        };
        use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
        use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, SIGDN_FILESYSPATH};

        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let mut result = None;
            if let Ok(dialog) = CoCreateInstance::<_, IFileOpenDialog>(&FileOpenDialog, None, CLSCTX_ALL) {
                let label_w = HSTRING::from(filter_label);
                let pat_w = HSTRING::from(format!("*.{filter_ext};*.json"));
                let spec = [COMDLG_FILTERSPEC {
                    pszName: windows::core::PCWSTR(label_w.as_ptr()),
                    pszSpec: windows::core::PCWSTR(pat_w.as_ptr()),
                }];
                let _ = dialog.SetFileTypes(&spec);
                if let Ok(opts) = dialog.GetOptions() {
                    let _ = dialog.SetOptions(opts | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST);
                }
                if dialog.Show(None).is_ok() {
                    if let Ok(item) = dialog.GetResult() {
                        if let Ok(pwstr) = item.GetDisplayName(SIGDN_FILESYSPATH) {
                            result = pwstr.to_string().ok();
                            CoTaskMemFree(Some(pwstr.0 as *const _));
                        }
                    }
                }
            }
            if hr.is_ok() {
                CoUninitialize();
            }
            result
        }
    }

    fn primary_mac_address(&self) -> Option<String> {
        use windows::Win32::NetworkManagement::IpHelper::{GetAdaptersInfo, IP_ADAPTER_INFO};
        unsafe {
            let mut buf_len: u32 = 0;
            let _ = GetAdaptersInfo(None, &mut buf_len);
            if buf_len == 0 {
                return None;
            }
            let mut buf = vec![0u8; buf_len as usize];
            let ptr = buf.as_mut_ptr() as *mut IP_ADAPTER_INFO;
            if GetAdaptersInfo(Some(ptr), &mut buf_len) != 0 {
                return None;
            }
            let mut cur = ptr;
            let mut fallback: Option<String> = None;
            while !cur.is_null() {
                let info = &*cur;
                if info.AddressLength == 6 {
                    let mac = format!(
                        "{:02X}:{:02X}:{:02X}:{:02X}:{:02X}:{:02X}",
                        info.Address[0], info.Address[1], info.Address[2],
                        info.Address[3], info.Address[4], info.Address[5]
                    );
                    let ip_bytes = &info.IpAddressList.IpAddress.String;
                    let ip_str = std::ffi::CStr::from_ptr(ip_bytes.as_ptr())
                        .to_string_lossy();
                    if ip_str != "0.0.0.0" && !ip_str.starts_with("127.") {
                        return Some(mac);
                    }
                    if fallback.is_none() && mac != "00:00:00:00:00:00" {
                        fallback = Some(mac);
                    }
                }
                cur = info.Next;
            }
            fallback
        }
    }

    fn start_multi_control_hotkey(&self, on_toggle: Box<dyn Fn() + Send + Sync>) {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            RegisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

        std::thread::spawn(move || unsafe {
            if RegisterHotKey(None, 2, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x50).is_err() {
                return;
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                if msg.message == WM_HOTKEY && msg.wParam.0 == 2 {
                    on_toggle();
                }
            }
        });
    }

    fn cursor_pos(&self) -> (i32, i32) {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut pt = POINT::default();
        unsafe {
            let _ = GetCursorPos(&mut pt);
        }
        (pt.x, pt.y)
    }

    fn virtual_screen_width(&self) -> i32 {
        use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN};
        unsafe { GetSystemMetrics(SM_CXSCREEN).max(640) }
    }

    fn virtual_screen_bounds(&self) -> (i32, i32, i32, i32) {
        use windows::Win32::UI::WindowsAndMessaging::{
            GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
            SM_YVIRTUALSCREEN,
        };
        unsafe {
            let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
            let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
            let w = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(640);
            let h = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(480);
            (x, y, w, h)
        }
    }

    fn start_pc_audio_loopback(
        &self,
        sample_rate: u32,
        on_pcm: Arc<dyn Fn(Vec<u8>) + Send + Sync>,
    ) -> Result<(), String> {
        self.stop_pc_audio_loopback();
        let stop = Arc::new(AtomicBool::new(false));
        *self.loopback_stop.lock().expect("loopback lock") = Some(Arc::clone(&stop));
        std::thread::spawn(move || {
            run_wasapi_loopback(sample_rate, stop, on_pcm);
        });
        Ok(())
    }

    fn stop_pc_audio_loopback(&self) {
        if let Some(flag) = self.loopback_stop.lock().expect("loopback lock").take() {
            flag.store(true, Ordering::Relaxed);
        }
    }

    fn vcam_status(&self) -> VcamStatusDto {
        let dll = find_vcam_dll_path();
        let dll_built = dll.is_some();
        let win11_mf = is_win11_mf_vcam_available();
        let dll_registered = is_vcam_com_registered(win11_mf);
        let session_active = self.vcam_session_active.load(Ordering::Relaxed);
        let session_error = self.vcam_session_error.lock().expect("vcam err").clone();
        let frames = self.vcam_frames.load(Ordering::Relaxed);
        let (w, h) = *self.vcam_dims.lock().expect("vcam dims");
        let backend_label = if win11_mf {
            "Windows 11 Media Foundation"
        } else {
            "Windows 10 DirectShow"
        };
        let status_msg = if session_active {
            format!("LIVE ({backend_label}) — pick 'BridgerDroid Camera' in Zoom/Discord/OBS/Camera")
        } else if let Some(err) = &session_error {
            format!("Live preview works — {err}")
        } else if dll_registered {
            format!("{backend_label} COM registered — click Start Virtual Camera to enable 'BridgerDroid Camera' in Zoom/Discord/OBS")
        } else if dll_built {
            format!("Click 'Register Virtual Camera' once (Windows UAC) to register {backend_label} 'BridgerDroid Camera' for Zoom/Discord/OBS")
        } else {
            "Virtual camera DLL not found beside app — rebuild windows-vcam/".to_string()
        };
        VcamStatusDto {
            dll_built,
            dll_registered,
            session_active,
            active: frames > 0 || session_active,
            frames_written: frames,
            width: w,
            height: h,
            dll_path: dll.map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
            status_msg,
            session_error,
        }
    }

    fn register_vcam_dll(&self) -> Result<String, String> {
        let Some(raw_dll) = find_vcam_dll_path() else {
            return Err("bridgerdroid_vcam.dll not found — compile windows-vcam/ first".to_string());
        };
        let dll = canonical_win_path(&raw_dll);
        if !dll.is_file() {
            return Err(format!("Virtual camera DLL missing at {}", dll.display()));
        }
        let win11_mf = is_win11_mf_vcam_available();
        // Both Windows 11 FrameServer (LOCAL SERVICE) and Windows 10 DirectShow capture category
        // require system-wide HKLM registration via elevated regsvr32.exe.
        run_regsvr32_elevated(&dll)?;
        if is_vcam_com_registered(win11_mf) {
            *self.vcam_session_error.lock().expect("vcam err") = None;
            let mode = if win11_mf { "Windows 11 Media Foundation" } else { "Windows 10 DirectShow" };
            Ok(format!("Registered BridgerDroid Virtual Camera ({mode})! Ready for Zoom/Discord/OBS."))
        } else {
            Err("regsvr32 completed but HKLM COM registration could not be verified — check antivirus or run BridgerDroid as Administrator once.".to_string())
        }
    }

    fn start_vcam_session(&self) -> Result<String, String> {
        let Some(dll) = find_vcam_dll_path() else {
            let msg = "bridgerdroid_vcam.dll missing beside executable".to_string();
            *self.vcam_session_error.lock().expect("vcam err") = Some(msg.clone());
            return Err(msg);
        };
        // Ensure shared memory exists BEFORE starting the MF/DirectShow camera source
        {
            let mut shm_g = self.vcam_shm.lock().expect("vcam shm");
            if shm_g.is_none() {
                *shm_g = open_or_create_vcam_shm();
            }
        }
        let mut lib_g = self.vcam_lib.lock().expect("vcam lib");
        let hmod = if let Some(raw) = *lib_g {
            raw
        } else {
            let raw = load_library_w(&dll)?;
            *lib_g = Some(raw);
            raw
        };
        let hr = unsafe { call_vcam_start(hmod)? };
        let win11_mf = is_win11_mf_vcam_available();
        if hr >= 0 {
            self.vcam_session_active.store(true, Ordering::Relaxed);
            *self.vcam_session_error.lock().expect("vcam err") = None;
            let mode = if win11_mf { "Windows 11" } else { "Windows 10 (DirectShow)" };
            Ok(format!("{mode} Virtual Camera 'BridgerDroid Camera' is now LIVE!"))
        } else {
            let hr_u = hr as u32;
            let msg = match hr_u {
                0x80070003 | 0x80070005 | 0x80040154 | 0x80004002 => {
                    "Click 'Register Virtual Camera' (1-time Windows UAC) to expose BridgerDroid Camera in Zoom/Discord/OBS — live preview works right now.".to_string()
                }
                _ => format!("Virtual Camera driver returned HRESULT 0x{hr_u:08X} — live preview still works."),
            };
            self.vcam_session_active.store(false, Ordering::Relaxed);
            *self.vcam_session_error.lock().expect("vcam err") = Some(msg.clone());
            Err(msg)
        }
    }

    fn stop_vcam_session(&self) {
        if let Some(hmod) = *self.vcam_lib.lock().expect("vcam lib") {
            unsafe { call_vcam_stop(hmod) };
        }
        self.vcam_session_active.store(false, Ordering::Relaxed);
    }

    fn ocr_image_file(&self, path: &str) -> Result<String, String> {
        run_winrt_ocr(path)
    }

    fn find_running_process(&self, names: &[String]) -> Option<String> {
        if names.is_empty() {
            return None;
        }
        find_matching_running_process(names)
    }

    fn list_waveout_devices(&self) -> Vec<String> {
        list_waveout_names()
    }

    fn start_clipboard_listener(&self, on_change: Arc<dyn Fn() + Send + Sync>) {
        // Event-driven Win32 WM_CLIPBOARDUPDATE message-only window (0% idle CPU, <1ms latency!)
        use windows::core::w;
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::System::DataExchange::AddClipboardFormatListener;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
            TranslateMessage, HWND_MESSAGE, MSG, WM_CLIPBOARDUPDATE, WNDCLASSW,
        };

        static CLIP_CB: std::sync::OnceLock<Arc<dyn Fn() + Send + Sync>> = std::sync::OnceLock::new();
        let _ = CLIP_CB.set(on_change);

        unsafe extern "system" fn wnd_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            if msg == WM_CLIPBOARDUPDATE {
                if let Some(cb) = CLIP_CB.get() {
                    cb();
                }
                return LRESULT(0);
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }

        std::thread::spawn(|| unsafe {
            let class_name = w!("BridgerDroidClipWatcher");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                lpszClassName: class_name,
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);
            let Ok(hwnd) = CreateWindowExW(
                Default::default(),
                class_name,
                w!(""),
                Default::default(),
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                None,
                None,
                None,
            ) else {
                return;
            };
            let _ = AddClipboardFormatListener(hwnd);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, hwnd, 0, 0).0 > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    fn start_power_resume_listener(&self, on_resume: Box<dyn Fn() + Send + Sync>) {
        // Hidden unowned top-level window (NOT HWND_MESSAGE) so Windows broadcasts WM_POWERBROADCAST!
        use windows::core::w;
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
            TranslateMessage, MSG, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, WM_POWERBROADCAST,
            WNDCLASSW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_OVERLAPPED,
        };

        static RESUME_CB: std::sync::OnceLock<Box<dyn Fn() + Send + Sync>> = std::sync::OnceLock::new();
        static LAST_RESUME: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);
        let _ = RESUME_CB.set(on_resume);

        unsafe extern "system" fn pwr_wnd_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            if msg == WM_POWERBROADCAST {
                let code = wparam.0 as u32;
                if code == PBT_APMRESUMEAUTOMATIC || code == PBT_APMRESUMESUSPEND {
                    let fire = {
                        let mut g = LAST_RESUME.lock().unwrap_or_else(|e| e.into_inner());
                        let now = std::time::Instant::now();
                        if g.map(|prev| now.duration_since(prev).as_secs() >= 2).unwrap_or(true) {
                            *g = Some(now);
                            true
                        } else {
                            false
                        }
                    };
                    if fire {
                        if let Some(cb) = RESUME_CB.get() {
                            std::thread::spawn(cb);
                        }
                    }
                }
                return LRESULT(1);
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }

        std::thread::spawn(|| unsafe {
            let class_name = w!("BridgerDroidPowerWatcher");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(pwr_wnd_proc),
                lpszClassName: class_name,
                ..Default::default()
            };
            let _ = RegisterClassW(&wc);
            let Ok(hwnd) = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class_name,
                w!(""),
                WS_OVERLAPPED,
                0,
                0,
                0,
                0,
                None,
                None,
                None,
                None,
            ) else {
                return;
            };
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, hwnd, 0, 0).0 > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    fn is_fullscreen_game_active(&self) -> bool {
        use windows::Win32::UI::Shell::{
            SHQueryUserNotificationState, QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN,
        };
        unsafe {
            match SHQueryUserNotificationState() {
                Ok(st) => st == QUNS_RUNNING_D3D_FULL_SCREEN || st == QUNS_BUSY,
                Err(_) => false,
            }
        }
    }

    fn capture_screenshot_png(&self) -> Result<String, String> {
        use windows::Win32::Graphics::Gdi::{
            BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
            GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
            DIB_RGB_COLORS, SRCCOPY,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN,
        };

        let w = unsafe { GetSystemMetrics(SM_CXSCREEN) }.max(1);
        let h = unsafe { GetSystemMetrics(SM_CYSCREEN) }.max(1);
        let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];

        unsafe {
            let hdc_screen = GetDC(None);
            let hdc_mem = CreateCompatibleDC(hdc_screen);
            let hbm = CreateCompatibleBitmap(hdc_screen, w, h);
            let old = SelectObject(hdc_mem, hbm);
            let _ = BitBlt(hdc_mem, 0, 0, w, h, hdc_screen, 0, 0, SRCCOPY);
            SelectObject(hdc_mem, old);

            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h, // top-down
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let rows = GetDIBits(
                hdc_mem,
                hbm,
                0,
                h as u32,
                Some(pixels.as_mut_ptr() as *mut core::ffi::c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            let _ = DeleteObject(hbm);
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            if rows == 0 {
                return Err("GDI GetDIBits screenshot capture failed".to_string());
            }
        }

        // Convert BGRA -> RGBA for PNG encode
        for chunk in pixels.as_chunks_mut::<4>().0 {
            chunk.swap(0, 2);
            chunk[3] = 255;
        }
        let img = image::RgbaImage::from_raw(w as u32, h as u32, pixels)
            .ok_or_else(|| "Invalid screenshot buffer".to_string())?;
        let dir = std::env::temp_dir().join("BridgerDroid").join("pc_shots");
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join(format!("pc_shot_{}.png", chrono::Utc::now().timestamp_millis()));
        img.save(&path).map_err(|e| format!("Save screenshot PNG: {e}"))?;
        Ok(path.to_string_lossy().to_string())
    }

    fn capture_screen_jpeg(&self, max_w: u32, quality: u8) -> Result<(u32, u32, Vec<u8>), String> {
        use image::codecs::jpeg::JpegEncoder;
        use windows::Win32::Graphics::Gdi::{
            BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
            GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
            DIB_RGB_COLORS, SRCCOPY,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN,
        };

        let w = unsafe { GetSystemMetrics(SM_CXSCREEN) }.max(1);
        let h = unsafe { GetSystemMetrics(SM_CYSCREEN) }.max(1);
        let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];

        unsafe {
            let hdc_screen = GetDC(None);
            let hdc_mem = CreateCompatibleDC(hdc_screen);
            let hbm = CreateCompatibleBitmap(hdc_screen, w, h);
            let old = SelectObject(hdc_mem, hbm);
            let _ = BitBlt(hdc_mem, 0, 0, w, h, hdc_screen, 0, 0, SRCCOPY);
            SelectObject(hdc_mem, old);

            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let rows = GetDIBits(
                hdc_mem,
                hbm,
                0,
                h as u32,
                Some(pixels.as_mut_ptr() as *mut core::ffi::c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            let _ = DeleteObject(hbm);
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(None, hdc_screen);
            if rows == 0 {
                return Err("GDI GetDIBits failed".to_string());
            }
        }

        // Convert BGRA -> RGB directly to avoid extra alpha channel memory
        let mut rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);
        for chunk in pixels.as_chunks::<4>().0 {
            rgb.push(chunk[2]);
            rgb.push(chunk[1]);
            rgb.push(chunk[0]);
        }
        let raw_img = image::RgbImage::from_raw(w as u32, h as u32, rgb)
            .ok_or_else(|| "Invalid screen buffer".to_string())?;
        let final_img = if raw_img.width() > max_w {
            let new_h = ((raw_img.height() as u64 * max_w as u64) / raw_img.width() as u64).max(1) as u32;
            image::DynamicImage::ImageRgb8(raw_img)
                .resize_exact(max_w, new_h, image::imageops::FilterType::Triangle)
                .to_rgb8()
        } else {
            raw_img
        };
        let out_w = final_img.width();
        let out_h = final_img.height();
        let mut buf = Vec::with_capacity(96 * 1024);
        let mut enc = JpegEncoder::new_with_quality(&mut buf, quality);
        enc.encode(final_img.as_raw(), out_w, out_h, image::ExtendedColorType::Rgb8)
            .map_err(|e| format!("JPEG encode: {e}"))?;
        Ok((out_w, out_h, buf))
    }

    fn release_stuck_modifiers(&self) {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
            KEYEVENTF_KEYUP, VIRTUAL_KEY,
        };
        // Release Alt/Ctrl/Shift/Win ONLY if Windows thinks they are stuck pressed
        let vks: [u16; 9] = [0xA4, 0xA5, 0x12, 0xA2, 0xA3, 0x11, 0xA0, 0xA1, 0x5B];
        let mut ups = Vec::new();
        unsafe {
            for vk in vks {
                if GetAsyncKeyState(vk as i32) < 0 {
                    ups.push(INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: VIRTUAL_KEY(vk),
                                wScan: 0,
                                dwFlags: KEYEVENTF_KEYUP,
                                time: 0,
                                dwExtraInfo: 0,
                            },
                        },
                    });
                }
            }
            if !ups.is_empty() {
                let _ = SendInput(&ups, size_of::<INPUT>() as i32);
            }
        }
    }

    fn mouse_move_abs(&self, norm_x: f32, norm_y: f32) -> Result<(), String> {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_MOVE,
            MOUSEINPUT,
        };
        let dx = (norm_x.clamp(0.0, 1.0) * 65535.0).round() as i32;
        let dy = (norm_y.clamp(0.0, 1.0) * 65535.0).round() as i32;
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx,
                    dy,
                    mouseData: 0,
                    dwFlags: MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | windows::Win32::UI::Input::KeyboardAndMouse::MOUSEEVENTF_VIRTUALDESK,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
        Ok(())
    }

    fn trim_working_set(&self) {
        use windows::Win32::System::ProcessStatus::K32EmptyWorkingSet;
        use windows::Win32::System::Threading::GetCurrentProcess;
        unsafe {
            let _ = K32EmptyWorkingSet(GetCurrentProcess());
        }
    }

    fn set_taskbar_progress(&self, hwnd_ptr: isize, completed: u64, total: u64) {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED,
        };
        use windows::Win32::UI::Shell::{ITaskbarList3, TaskbarList, TBPF_NOPROGRESS, TBPF_NORMAL};

        if hwnd_ptr == 0 {
            return;
        }
        unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            if let Ok(tb) = CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_ALL) {
                let _ = tb.HrInit();
                let hwnd = HWND(hwnd_ptr as *mut core::ffi::c_void);
                if total == 0 || completed >= total {
                    let _ = tb.SetProgressState(hwnd, TBPF_NOPROGRESS);
                } else {
                    let _ = tb.SetProgressState(hwnd, TBPF_NORMAL);
                    let _ = tb.SetProgressValue(hwnd, completed, total);
                }
            }
            if hr.is_ok() {
                CoUninitialize();
            }
        }
    }

    fn start_extra_hotkeys(
        &self,
        on_screenshot_to_phone: Box<dyn Fn() + Send + Sync>,
        on_paste_stack: Box<dyn Fn() + Send + Sync>,
    ) {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            RegisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

        std::thread::spawn(move || unsafe {
            // ID 3: Ctrl+Alt+S -> Capture PC Screenshot & beam to Phone
            let _ = RegisterHotKey(None, 3, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x53);
            // ID 4: Ctrl+Alt+V -> Paste Stack (cycle recent clipboard items)
            let _ = RegisterHotKey(None, 4, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x56);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                if msg.message == WM_HOTKEY {
                    match msg.wParam.0 {
                        3 => on_screenshot_to_phone(),
                        4 => on_paste_stack(),
                        _ => {}
                    }
                }
            }
        });
    }

    fn push_vcam_frame_jpeg(&self, jpeg_bytes: &[u8], flip_h: bool) {
        let Ok(mut img) = image::load_from_memory(jpeg_bytes) else {
            return;
        };
        if flip_h {
            img = img.fliph();
        }
        let resized = if img.width() == VCAM_SHM_WIDTH && img.height() == VCAM_SHM_HEIGHT {
            img.to_rgba8()
        } else {
            img.resize_exact(
                VCAM_SHM_WIDTH,
                VCAM_SHM_HEIGHT,
                image::imageops::FilterType::Nearest,
            )
            .to_rgba8()
        };

        let ptr = {
            let mut guard = self.vcam_shm.lock().expect("vcam shm");
            if let Some(p) = *guard {
                p
            } else {
                match open_or_create_vcam_shm() {
                    Some(p) => {
                        *guard = Some(p);
                        p
                    }
                    None => return,
                }
            }
        };
        let odd_seq = (self.vcam_frames.fetch_add(1, Ordering::Relaxed) * 2) + 1;
        let even_seq = odd_seq + 1;
        let now_ms = chrono::Utc::now().timestamp_millis() as u64;
        *self.vcam_dims.lock().unwrap_or_else(|e| e.into_inner()) = (VCAM_SHM_WIDTH, VCAM_SHM_HEIGHT);
        unsafe {
            let base = ptr as *mut u8;
            let seq_ptr = base.add(12) as *mut std::sync::atomic::AtomicU64;
            let ts_ptr = base.add(20) as *mut std::sync::atomic::AtomicU64;
            // Seqlock write: odd seq = writer active, release fence, payload, release fence, even seq = stable frame
            (*seq_ptr).store(odd_seq, Ordering::Release);
            std::sync::atomic::fence(Ordering::Release);
            std::ptr::copy_nonoverlapping(b"BDCV".as_ptr(), base, 4);
            std::ptr::copy_nonoverlapping(&VCAM_SHM_WIDTH.to_le_bytes()[0], base.add(4), 4);
            std::ptr::copy_nonoverlapping(&VCAM_SHM_HEIGHT.to_le_bytes()[0], base.add(8), 4);
            let dst = base.add(VCAM_SHM_HEADER);
            let src = resized.as_raw();
            let total_bytes = (VCAM_SHM_WIDTH as usize) * (VCAM_SHM_HEIGHT as usize) * 4;
            let dst_slice = std::slice::from_raw_parts_mut(dst, total_bytes);
            for (d, s) in dst_slice
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(src.as_chunks::<4>().0.iter())
            {
                d[0] = s[2];
                d[1] = s[1];
                d[2] = s[0];
                d[3] = 255;
            }
            (*ts_ptr).store(now_ms, Ordering::Release);
            (*seq_ptr).store(even_seq, Ordering::Release);
        }
    }

    fn get_media_state(&self) -> MediaSnapshot {
        // NEVER wait on WinRT IAsyncOperation::get() from an STA UI thread — that causes a
        // permanent NtWaitForSingleObject deadlock (Windows SMTC Event ID 1002 Hang).
        // Always execute SMTC queries on an MTA worker thread with a bounded wait.
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || {
            use windows::Media::Control::{
                GlobalSystemMediaTransportControlsSessionManager,
                GlobalSystemMediaTransportControlsSessionPlaybackStatus,
            };
            use windows::Win32::System::Com::{
                CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED,
            };
            let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let snap = (|| {
                let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
                    return MediaSnapshot::default();
                };
                let Ok(mgr) = op.get() else {
                    return MediaSnapshot::default();
                };
                let Ok(session) = mgr.GetCurrentSession() else {
                    return MediaSnapshot::default();
                };
                let is_playing = session
                    .GetPlaybackInfo()
                    .and_then(|p| p.PlaybackStatus())
                    .map(|s| s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
                    .unwrap_or(false);
                let source_app = session
                    .SourceAppUserModelId()
                    .map(|s| s.to_string_lossy())
                    .unwrap_or_default();
                let (title, artist, album) = session
                    .TryGetMediaPropertiesAsync()
                    .and_then(|p| p.get())
                    .map(|props| {
                        (
                            props.Title().map(|s| s.to_string_lossy()).unwrap_or_default(),
                            props.Artist().map(|s| s.to_string_lossy()).unwrap_or_default(),
                            props.AlbumTitle().map(|s| s.to_string_lossy()).unwrap_or_default(),
                        )
                    })
                    .unwrap_or_default();
                MediaSnapshot {
                    is_playing,
                    title,
                    artist,
                    album,
                    source_app,
                }
            })();
            if hr.is_ok() {
                unsafe { CoUninitialize() };
            }
            let _ = tx.send(snap);
        });
        rx.recv_timeout(std::time::Duration::from_millis(1200))
            .unwrap_or_default()
    }

    fn control_media(&self, action: &str) -> Result<(), String> {
        let act = action.to_string();
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || {
            use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;
            use windows::Win32::System::Com::{
                CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED,
            };
            let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let res = (|| {
                let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                    .map_err(|e| format!("SMTC RequestAsync: {e}"))?
                    .get()
                    .map_err(|e| format!("SMTC get: {e}"))?;
                let session = mgr
                    .GetCurrentSession()
                    .map_err(|_| "No active media session".to_string())?;
                let _ = match act.as_str() {
                    "play" => session.TryPlayAsync().and_then(|o| o.get()),
                    "pause" => session.TryPauseAsync().and_then(|o| o.get()),
                    "next" => session.TrySkipNextAsync().and_then(|o| o.get()),
                    "prev" => session.TrySkipPreviousAsync().and_then(|o| o.get()),
                    "stop" => session.TryStopAsync().and_then(|o| o.get()),
                    _ => session.TryTogglePlayPauseAsync().and_then(|o| o.get()),
                };
                Ok(())
            })();
            if hr.is_ok() {
                unsafe { CoUninitialize() };
            }
            let _ = tx.send(res);
        });
        rx.recv_timeout(std::time::Duration::from_millis(2000))
            .unwrap_or_else(|_| Err("Media control timed out".to_string()))
    }

    fn system_cpu_ram_pct(&self) -> (f32, f32) {
        use windows::Win32::Foundation::FILETIME;
        use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        use windows::Win32::System::Threading::GetSystemTimes;

        let ft_to_u64 = |ft: FILETIME| ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64);

        let mut ram_pct = 0.0f32;
        let mut mem = MEMORYSTATUSEX {
            dwLength: size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        if unsafe { GlobalMemoryStatusEx(&mut mem) }.is_ok() {
            ram_pct = mem.dwMemoryLoad as f32;
        }

        let mut cpu_pct = 0.0f32;
        let mut idle = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        if unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.is_ok() {
            let i = ft_to_u64(idle);
            let k = ft_to_u64(kernel);
            let u = ft_to_u64(user);
            let mut g = self.cpu_state.lock().expect("cpu lock");
            if g.initialized {
                let d_idle = i.saturating_sub(g.idle);
                let d_total = k.saturating_sub(g.kernel) + u.saturating_sub(g.user);
                if d_total > 0 {
                    cpu_pct = ((d_total.saturating_sub(d_idle)) as f32 / d_total as f32 * 100.0)
                        .clamp(0.0, 100.0);
                }
            }
            g.idle = i;
            g.kernel = k;
            g.user = u;
            g.initialized = true;
        }
        ((cpu_pct * 10.0).round() / 10.0, ram_pct)
    }

    fn execute_power_action(&self, action: &str) -> Result<(), String> {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::System::Power::SetSuspendState;
        use windows::Win32::System::Shutdown::LockWorkStation;
        use windows::Win32::UI::WindowsAndMessaging::{
            SendNotifyMessageW, HWND_BROADCAST, SC_MONITORPOWER, WM_SYSCOMMAND,
        };

        unsafe {
            match action {
                "lock" => LockWorkStation().map_err(|e| format!("LockWorkStation: {e}")),
                "sleep" => {
                    let _ = SetSuspendState(false, false, false);
                    Ok(())
                }
                "hibernate" => {
                    let _ = SetSuspendState(true, false, false);
                    Ok(())
                }
                "monitor_off" => {
                    let _ = SendNotifyMessageW(
                        HWND_BROADCAST,
                        WM_SYSCOMMAND,
                        WPARAM(SC_MONITORPOWER as usize),
                        LPARAM(2),
                    );
                    Ok(())
                }
                "wake" => {
                    let _ = self.mouse_move_rel(1, 0);
                    let _ = self.mouse_move_rel(-1, 0);
                    Ok(())
                }
                "restart" => {
                    Command::new("shutdown")
                        .args(["/r", "/t", "5"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .spawn()
                        .map_err(|e| format!("restart: {e}"))?;
                    Ok(())
                }
                "shutdown" => {
                    Command::new("shutdown")
                        .args(["/s", "/t", "5"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .spawn()
                        .map_err(|e| format!("shutdown: {e}"))?;
                    Ok(())
                }
                _ => Err(format!("Unknown power action: {action}")),
            }
        }
    }

    fn get_audio_mixer(&self) -> AudioMixerSnapshot {
        read_core_audio_mixer()
    }

    fn set_audio_session_volume(
        &self,
        target_id: &str,
        volume: Option<f32>,
        muted: Option<bool>,
    ) -> Result<(), String> {
        write_core_audio_volume(target_id, volume, muted)
    }

    fn set_default_audio_output(&self, endpoint_id: &str) -> Result<(), String> {
        // IPolicyConfig GUID {870af99c-171d-4f9e-af0d-e63df40c2bc9}
        set_default_endpoint_via_policy_config(endpoint_id)
    }

    fn foreground_process_name(&self) -> String {
        use windows::core::PWSTR;
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.0.is_null() {
                return String::new();
            }
            let raw_hwnd = hwnd.0 as usize;
            static LAST_FG: std::sync::OnceLock<Mutex<(usize, String)>> = std::sync::OnceLock::new();
            let cache = LAST_FG.get_or_init(|| Mutex::new((0, String::new())));
            if let Ok(g) = cache.lock() {
                if g.0 == raw_hwnd && !g.1.is_empty() {
                    return g.1.clone();
                }
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 {
                return String::new();
            }
            let Ok(proc_h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return String::new();
            };
            let mut buf = [0u16; 260];
            let mut len = buf.len() as u32;
            let name = if QueryFullProcessImageNameW(
                proc_h,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok()
            {
                let full = String::from_utf16_lossy(&buf[..len as usize]);
                std::path::Path::new(&full)
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default()
            } else {
                String::new()
            };
            let _ = CloseHandle(proc_h);
            if let Ok(mut g) = cache.lock() {
                *g = (raw_hwnd, name.clone());
            }
            name
        }
    }

    fn mouse_move_rel(&self, dx: i32, dy: i32) -> Result<(), String> {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_MOVE, MOUSEINPUT,
        };
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx,
                    dy,
                    mouseData: 0,
                    dwFlags: MOUSEEVENTF_MOVE,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
        Ok(())
    }

    fn mouse_button(&self, button: u32, pressed: bool) -> Result<(), String> {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
            MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_RIGHTDOWN,
            MOUSEEVENTF_RIGHTUP, MOUSEINPUT,
        };
        let flags = match (button, pressed) {
            (0, true) => MOUSEEVENTF_LEFTDOWN,
            (0, false) => MOUSEEVENTF_LEFTUP,
            (1, true) => MOUSEEVENTF_RIGHTDOWN,
            (1, false) => MOUSEEVENTF_RIGHTUP,
            (2, true) => MOUSEEVENTF_MIDDLEDOWN,
            _ => MOUSEEVENTF_MIDDLEUP,
        };
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx: 0,
                    dy: 0,
                    mouseData: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
        Ok(())
    }

    fn mouse_scroll(&self, dy: i32) -> Result<(), String> {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL, MOUSEINPUT,
        };
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx: 0,
                    dy: 0,
                    mouseData: dy as u32,
                    dwFlags: MOUSEEVENTF_WHEEL,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
        Ok(())
    }

    fn send_vk_key(&self, vk: u16, pressed: bool) -> Result<(), String> {
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
            KEYEVENTF_KEYUP, VIRTUAL_KEY,
        };
        let flags = if pressed {
            KEYBD_EVENT_FLAGS(0)
        } else {
            KEYEVENTF_KEYUP
        };
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(vk),
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
        Ok(())
    }

    fn send_hotkey_combo(&self, combo: &str) -> Result<(), String> {
        let mut vks = Vec::new();
        for part in combo.split('+') {
            let vk = map_key_name(part.trim())
                .ok_or_else(|| format!("Unknown key in combo '{combo}': {part}"))?;
            vks.push(vk);
        }
        // Always release every pressed key in reverse order (prevents stuck Alt breaking Alt+Tab!)
        let mut pressed = Vec::with_capacity(vks.len());
        let mut first_err: Option<String> = None;
        for &vk in &vks {
            if let Err(e) = self.send_vk_key(vk, true) {
                first_err = Some(e);
                break;
            }
            pressed.push(vk);
        }
        for &vk in pressed.iter().rev() {
            let _ = self.send_vk_key(vk, false);
        }
        match first_err {
            Some(e) => Err(e),
            None => Ok(()),
        }
    }

    fn play_mic_pcm(&self, sample_rate: u32, pcm_le16: &[u8]) {
        self.play_mic_pcm_to(sample_rate, pcm_le16, None);
    }

    fn play_mic_pcm_to(&self, sample_rate: u32, pcm_le16: &[u8], target_substr: Option<&str>) {
        let mut g = self.mic_tx.lock().expect("mic lock");
        if g.is_none() {
            let (tx, rx) = std::sync::mpsc::channel::<MicAudioMsg>();
            std::thread::spawn(move || run_waveout_player(rx));
            *g = Some(tx);
        }
        if let Some(tx) = g.as_ref() {
            let _ = tx.send(MicAudioMsg::Pcm(
                sample_rate,
                pcm_le16.to_vec(),
                target_substr.map(|s| s.to_string()),
            ));
        }
    }

    fn stop_mic_playback(&self) {
        if let Some(tx) = self.mic_tx.lock().expect("mic lock").as_ref() {
            let _ = tx.send(MicAudioMsg::Stop);
        }
    }

    fn play_phone_audio_pcm(&self, sample_rate: u32, pcm_le16: &[u8]) {
        let mut g = self.phone_audio_tx.lock().expect("phone audio lock");
        if g.is_none() {
            let (tx, rx) = std::sync::mpsc::channel::<MicAudioMsg>();
            std::thread::spawn(move || run_waveout_player(rx));
            *g = Some(tx);
        }
        if let Some(tx) = g.as_ref() {
            let _ = tx.send(MicAudioMsg::Pcm(sample_rate, pcm_le16.to_vec(), None));
        }
    }

    fn stop_phone_audio_playback(&self) {
        if let Some(tx) = self.phone_audio_tx.lock().expect("phone audio lock").as_ref() {
            let _ = tx.send(MicAudioMsg::Stop);
        }
    }
}

fn list_waveout_names() -> Vec<String> {
    use windows::Win32::Media::Audio::{waveOutGetDevCapsW, waveOutGetNumDevs, WAVEOUTCAPSW};
    unsafe {
        let count = waveOutGetNumDevs();
        let mut out = Vec::with_capacity(count as usize);
        for idx in 0..count {
            let mut caps = WAVEOUTCAPSW::default();
            if waveOutGetDevCapsW(idx as usize, &mut caps, size_of::<WAVEOUTCAPSW>() as u32) == 0 {
                let sz = std::ptr::addr_of!(caps.szPname).read_unaligned();
                let end = sz.iter().position(|&c| c == 0).unwrap_or(sz.len());
                let name = String::from_utf16_lossy(&sz[..end]).trim().to_string();
                if !name.is_empty() {
                    out.push(name);
                }
            }
        }
        out
    }
}

fn find_waveout_device_id(substr: Option<&str>) -> u32 {
    use windows::Win32::Media::Audio::{waveOutGetDevCapsW, waveOutGetNumDevs, WAVEOUTCAPSW, WAVE_MAPPER};
    let Some(needle) = substr.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()) else {
        return WAVE_MAPPER;
    };
    unsafe {
        let count = waveOutGetNumDevs();
        for idx in 0..count {
            let mut caps = WAVEOUTCAPSW::default();
            if waveOutGetDevCapsW(idx as usize, &mut caps, size_of::<WAVEOUTCAPSW>() as u32) == 0 {
                let sz = std::ptr::addr_of!(caps.szPname).read_unaligned();
                let end = sz.iter().position(|&c| c == 0).unwrap_or(sz.len());
                let name = String::from_utf16_lossy(&sz[..end]).to_lowercase();
                if name.contains(&needle) {
                    return idx;
                }
            }
        }
    }
    WAVE_MAPPER
}

fn run_waveout_player(rx: std::sync::mpsc::Receiver<MicAudioMsg>) {
    use std::collections::VecDeque;
    use windows::Win32::Media::Audio::{
        waveOutClose, waveOutOpen, waveOutPrepareHeader, waveOutReset, waveOutUnprepareHeader,
        waveOutWrite, HWAVEOUT, WAVEFORMATEX, WAVEHDR, WAVE_MAPPER, WHDR_DONE,
    };
    const WAVE_FORMAT_PCM: u16 = 1;

    let mut handle: Option<HWAVEOUT> = None;
    let mut active_sr: u32 = 0;
    let mut active_dev_id: u32 = WAVE_MAPPER;
    let mut pending: VecDeque<(Box<WAVEHDR>, Vec<u8>)> = VecDeque::new();

    while let Ok(msg) = rx.recv() {
        match msg {
            MicAudioMsg::Stop => unsafe {
                if let Some(h) = handle.take() {
                    let _ = waveOutReset(h);
                    while let Some((mut hdr, _buf)) = pending.pop_front() {
                        let _ = waveOutUnprepareHeader(h, &mut *hdr, size_of::<WAVEHDR>() as u32);
                    }
                    let _ = waveOutClose(h);
                }
                active_sr = 0;
                active_dev_id = WAVE_MAPPER;
            },
            MicAudioMsg::Pcm(sr, data, target_substr) => unsafe {
                let target_sr = sr.clamp(8000, 48000);
                let target_dev = find_waveout_device_id(target_substr.as_deref());
                if handle.is_none() || active_sr != target_sr || active_dev_id != target_dev {
                    if let Some(h) = handle.take() {
                        let _ = waveOutReset(h);
                        while let Some((mut hdr, _buf)) = pending.pop_front() {
                            let _ = waveOutUnprepareHeader(h, &mut *hdr, size_of::<WAVEHDR>() as u32);
                        }
                        let _ = waveOutClose(h);
                    }
                    let fmt = WAVEFORMATEX {
                        wFormatTag: WAVE_FORMAT_PCM,
                        nChannels: 1,
                        nSamplesPerSec: target_sr,
                        nAvgBytesPerSec: target_sr * 2,
                        nBlockAlign: 2,
                        wBitsPerSample: 16,
                        cbSize: 0,
                    };
                    let mut h = HWAVEOUT::default();
                    let mmr = waveOutOpen(
                        Some(&mut h),
                        target_dev,
                        &fmt,
                        0,
                        0,
                        windows::Win32::Media::Audio::MIDI_WAVE_OPEN_TYPE(0),
                    );
                    if mmr == 0 {
                        handle = Some(h);
                        active_sr = target_sr;
                        active_dev_id = target_dev;
                    } else {
                        continue;
                    }
                }
                let Some(h) = handle else { continue };
                while let Some((hdr, _)) = pending.front() {
                    if (hdr.dwFlags & WHDR_DONE) != 0 {
                        if let Some((mut done_hdr, _)) = pending.pop_front() {
                            let _ = waveOutUnprepareHeader(h, &mut *done_hdr, size_of::<WAVEHDR>() as u32);
                        }
                    } else {
                        break;
                    }
                }
                if pending.len() > 24 {
                    continue;
                }
                let mut buf = data;
                let mut hdr = Box::new(WAVEHDR {
                    lpData: windows::core::PSTR(buf.as_mut_ptr()),
                    dwBufferLength: buf.len() as u32,
                    ..Default::default()
                });
                if waveOutPrepareHeader(h, &mut *hdr, size_of::<WAVEHDR>() as u32) == 0
                    && waveOutWrite(h, &mut *hdr, size_of::<WAVEHDR>() as u32) == 0
                {
                    pending.push_back((hdr, buf));
                }
            },
        }
    }
    unsafe {
        if let Some(h) = handle.take() {
            let _ = waveOutReset(h);
            while let Some((mut hdr, _buf)) = pending.pop_front() {
                let _ = waveOutUnprepareHeader(h, &mut *hdr, size_of::<WAVEHDR>() as u32);
            }
            let _ = waveOutClose(h);
        }
    }
}

fn map_key_name(name: &str) -> Option<u16> {
    let up = name.to_uppercase();
    Some(match up.as_str() {
        "CTRL" | "CONTROL" => 0x11,
        "SHIFT" => 0x10,
        "ALT" => 0x12,
        "WIN" | "META" | "LWIN" => 0x5B,
        "ESC" | "ESCAPE" => 0x1B,
        "TAB" => 0x09,
        "ENTER" | "RETURN" => 0x0D,
        "SPACE" => 0x20,
        "BACKSPACE" => 0x08,
        "LEFT" => 0x25,
        "UP" => 0x26,
        "RIGHT" => 0x27,
        "DOWN" => 0x28,
        "VOLMUTE" => 0xAD,
        "VOLDOWN" => 0xAE,
        "VOLUP" => 0xAF,
        "DELETE" | "DEL" => 0x2E,
        "HOME" => 0x24,
        "END" => 0x23,
        "PGUP" | "PAGEUP" => 0x21,
        "PGDN" | "PAGEDOWN" => 0x22,
        "PRTSC" | "PRINTSCREEN" => 0x2C,
        "INSERT" | "INS" => 0x2D,
        "F1" => 0x70,
        "F2" => 0x71,
        "F3" => 0x72,
        "F4" => 0x73,
        "F5" => 0x74,
        "F6" => 0x75,
        "F7" => 0x76,
        "F8" => 0x77,
        "F9" => 0x78,
        "F10" => 0x79,
        "F11" => 0x7A,
        "F12" => 0x7B,
        "." => 0xBE,
        "/" => 0xBF,
        "`" => 0xC0,
        s if s.len() == 1 => {
            let c = s.as_bytes()[0];
            if c.is_ascii_alphanumeric() { c as u16 } else { return None; }
        }
        _ => return None,
    })
}

fn bridgerdroid_logo_path() -> Option<String> {
    let path = crate::core::config::app_data_dir().join("bridgerdroid-logo.png");
    if !path.exists() {
        let bytes = include_bytes!("../../icons/128x128.png");
        let _ = std::fs::write(&path, bytes);
    }
    if path.exists() {
        Some(path.to_string_lossy().to_string())
    } else {
        None
    }
}

fn ensure_toast_aumid() {
    use windows::core::{w, HSTRING};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE,
        REG_OPTION_NON_VOLATILE, REG_SZ,
    };
    let logo_path = bridgerdroid_logo_path();
    unsafe {
        let mut hkey = HKEY::default();
        if RegCreateKeyExW(
            HKEY_CURRENT_USER,
            w!(r"Software\Classes\AppUserModelId\io.bridgerdroid.desktop"),
            0,
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            None,
            &mut hkey,
            None,
        )
        .is_ok()
        {
            let name = HSTRING::from("BridgerDroid");
            let bytes = std::slice::from_raw_parts(name.as_ptr() as *const u8, (name.len() + 1) * 2);
            let _ = RegSetValueExW(hkey, w!("DisplayName"), 0, REG_SZ, Some(bytes));
            if let Some(lp) = logo_path {
                let icon_h = HSTRING::from(lp);
                let ib = std::slice::from_raw_parts(icon_h.as_ptr() as *const u8, (icon_h.len() + 1) * 2);
                let _ = RegSetValueExW(hkey, w!("IconUri"), 0, REG_SZ, Some(ib));
            }
            let bg = HSTRING::from("FF121420");
            let bb = std::slice::from_raw_parts(bg.as_ptr() as *const u8, (bg.len() + 1) * 2);
            let _ = RegSetValueExW(hkey, w!("IconBackgroundColor"), 0, REG_SZ, Some(bb));
            let _ = RegCloseKey(hkey);
        }
    }
}

fn path_to_file_uri(path: &str) -> String {
    let normalized = path.replace('\\', "/");
    if normalized.starts_with('/') {
        format!("file://{normalized}")
    } else {
        format!("file:///{normalized}")
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn friendly_audio_app_name(raw: &str) -> String {
    match raw.to_ascii_lowercase().as_str() {
        "chrome" => "Chrome".to_string(),
        "msedge" => "Edge".to_string(),
        "firefox" => "Firefox".to_string(),
        "brave" => "Brave".to_string(),
        "spotify" => "Spotify".to_string(),
        "discord" => "Discord".to_string(),
        "code" => "VS Code".to_string(),
        "vlc" => "VLC".to_string(),
        "steam" => "Steam".to_string(),
        "obs64" | "obs32" => "OBS".to_string(),
        "teams" | "ms-teams" => "Teams".to_string(),
        "zoom" => "Zoom".to_string(),
        "telegram" => "Telegram".to_string(),
        "whatsapp" => "WhatsApp".to_string(),
        _ => {
            let mut chars = raw.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => raw.to_string(),
            }
        }
    }
}

fn read_core_audio_mixer() -> AudioMixerSnapshot {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCapture, eMultimedia, eRender, AudioSessionStateExpired, IAudioSessionControl2,
        IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
        DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::core::Interface;

    unsafe {
        let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        let snap = (|| {
            let mut snap = AudioMixerSnapshot::default();
            let Ok(enumerator): windows::core::Result<IMMDeviceEnumerator> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return snap;
            };

            let default_id = enumerator
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .ok()
            .and_then(|d| d.GetId().ok())
            .map(|id| id.to_string().unwrap_or_default())
            .unwrap_or_default();

        if let Ok(col) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) {
            let count = col.GetCount().unwrap_or(0);
            for i in 0..count {
                if let Ok(dev) = col.Item(i) {
                    let eid = dev.GetId().map(|s| s.to_string().unwrap_or_default()).unwrap_or_default();
                    let friendly = read_audio_endpoint_friendly_name(&dev)
                        .unwrap_or_else(|| format!("Audio Output #{}", i + 1));
                    snap.outputs.push(AudioEndpointDto {
                        is_default: eid == default_id,
                        endpoint_id: eid.clone(),
                        name: friendly,
                    });
                }
            }
        }

        let default_cap_id = enumerator
            .GetDefaultAudioEndpoint(eCapture, eMultimedia)
            .ok()
            .and_then(|d| d.GetId().ok())
            .map(|id| id.to_string().unwrap_or_default())
            .unwrap_or_default();

        if let Ok(cap_col) = enumerator.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE) {
            let count = cap_col.GetCount().unwrap_or(0);
            for i in 0..count {
                if let Ok(dev) = cap_col.Item(i) {
                    let eid = dev.GetId().map(|s| s.to_string().unwrap_or_default()).unwrap_or_default();
                    let friendly = read_audio_endpoint_friendly_name(&dev)
                        .unwrap_or_else(|| format!("Audio Input #{}", i + 1));
                    snap.inputs.push(AudioEndpointDto {
                        is_default: eid == default_cap_id,
                        endpoint_id: eid,
                        name: friendly,
                    });
                }
            }
        }

        if let Ok(default_dev) = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia) {
            if let Ok(ep_vol) = default_dev.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                snap.master_volume = ep_vol.GetMasterVolumeLevelScalar().unwrap_or(1.0);
                snap.master_muted = ep_vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            }
            if let Ok(mgr) = default_dev.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) {
                if let Ok(sess_enum) = mgr.GetSessionEnumerator() {
                    let count = sess_enum.GetCount().unwrap_or(0);
                    for i in 0..count {
                        if let Ok(ctrl) = sess_enum.GetSession(i) {
                            let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else { continue; };
                            let Ok(vol) = ctrl.cast::<ISimpleAudioVolume>() else { continue; };
                            let pid = ctrl2.GetProcessId().unwrap_or(0);
                            if pid == 0 {
                                continue;
                            }
                            // Drop expired COM sessions while keeping active & recently paused audio apps
                            if ctrl.GetState().ok() == Some(AudioSessionStateExpired) {
                                continue;
                            }
                            let raw_name = process_name_for_pid(pid).unwrap_or_else(|| format!("PID {pid}"));
                            if raw_name.to_ascii_lowercase().contains("bridgerdroid") {
                                continue;
                            }
                            let app_name = friendly_audio_app_name(&raw_name);
                            let sid = ctrl2
                                .GetSessionInstanceIdentifier()
                                .map(|s| s.to_string().unwrap_or_default())
                                .unwrap_or_else(|_| pid.to_string());
                            snap.sessions.push(AudioSessionDto {
                                session_id: sid,
                                pid,
                                app_name,
                                volume: vol.GetMasterVolume().unwrap_or(1.0),
                                muted: vol.GetMute().map(|b| b.as_bool()).unwrap_or(false),
                            });
                        }
                    }
                }
            }
        }

            snap
        })();
        if hr.is_ok() {
            CoUninitialize();
        }
        snap
    }
}

fn write_core_audio_volume(
    target_id: &str,
    volume: Option<f32>,
    muted: Option<bool>,
) -> Result<(), String> {
    use windows::Win32::Foundation::BOOL;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
        ISimpleAudioVolume, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::core::Interface;

    unsafe {
        let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        let res = (|| -> Result<(), String> {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("MMDeviceEnumerator: {e}"))?;
            let dev = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .map_err(|e| format!("GetDefaultAudioEndpoint: {e}"))?;

            if target_id == "__master__" {
                let ep_vol = dev
                    .Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
                    .map_err(|e| format!("IAudioEndpointVolume: {e}"))?;
                if let Some(v) = volume {
                    let _ = ep_vol.SetMasterVolumeLevelScalar(v.clamp(0.0, 1.0), std::ptr::null());
                }
                if let Some(m) = muted {
                    let _ = ep_vol.SetMute(BOOL::from(m), std::ptr::null());
                }
            } else if let Ok(mgr) = dev.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) {
                if let Ok(sess_enum) = mgr.GetSessionEnumerator() {
                    let count = sess_enum.GetCount().unwrap_or(0);
                    for i in 0..count {
                        if let Ok(ctrl) = sess_enum.GetSession(i) {
                            let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else { continue; };
                            let sid = ctrl2
                                .GetSessionInstanceIdentifier()
                                .map(|s| s.to_string().unwrap_or_default())
                                .unwrap_or_default();
                            if sid == target_id {
                                if let Ok(vol) = ctrl.cast::<ISimpleAudioVolume>() {
                                    if let Some(v) = volume {
                                        let _ = vol.SetMasterVolume(v.clamp(0.0, 1.0), std::ptr::null());
                                    }
                                    if let Some(m) = muted {
                                        let _ = vol.SetMute(BOOL::from(m), std::ptr::null());
                                    }
                                }
                                break;
                            }
                        }
                    }
                }
            }
            Ok(())
        })();
        if hr.is_ok() {
            CoUninitialize();
        }
        res
    }
}

fn read_audio_endpoint_friendly_name(
    dev: &windows::Win32::Media::Audio::IMMDevice,
) -> Option<String> {
    use windows::core::GUID;
    use windows::Win32::System::Com::STGM_READ;
    use windows::Win32::System::Com::StructuredStorage::PropVariantClear;
    use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, PROPERTYKEY};

    // PKEY_Device_FriendlyName = {a45c254e-df1c-4efd-8020-67d146a850e0}, pid 14
    const PKEY_DEVICE_FRIENDLY_NAME: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0),
        pid: 14,
    };

    unsafe {
        let store: IPropertyStore = dev.OpenPropertyStore(STGM_READ).ok()?;
        let mut val = store.GetValue(&PKEY_DEVICE_FRIENDLY_NAME).ok()?;
        let text = val.to_string();
        let _ = PropVariantClear(&mut val);
        let trimmed = text.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    }
}

fn set_default_endpoint_via_policy_config(endpoint_id: &str) -> Result<(), String> {
    use std::ffi::c_void;
    use windows::core::{GUID, HRESULT, HSTRING, PCWSTR};
    use windows::Win32::Media::Audio::{eCommunications, eConsole, eMultimedia, ERole};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    const CLSID_POLICY_CONFIG_CLIENT: GUID =
        GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
    const IID_IPOLICY_CONFIG: GUID = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);

    #[repr(C)]
    struct PolicyConfigVtbl {
        query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
        _get_mix_format: usize,
        _get_device_format: usize,
        _reset_device_format: usize,
        _set_device_format: usize,
        _get_processing_period: usize,
        _set_processing_period: usize,
        _get_share_mode: usize,
        _set_share_mode: usize,
        _get_property_value: usize,
        _set_property_value: usize,
        set_default_endpoint: unsafe extern "system" fn(*mut c_void, PCWSTR, ERole) -> HRESULT,
        _set_endpoint_visibility: usize,
    }

    let ok = unsafe {
        let hr_co = CoInitializeEx(None, COINIT_MULTITHREADED);
        let mut raw_unk: *mut c_void = std::ptr::null_mut();
        let switched = match CoCreateInstance::<_, windows::core::IUnknown>(
            &CLSID_POLICY_CONFIG_CLIENT,
            None,
            CLSCTX_ALL,
        ) {
            Ok(unk) => {
                let unk_ptr = windows::core::Interface::as_raw(&unk);
                let unk_vtbl = *(unk_ptr as *const *const PolicyConfigVtbl);
                let qi = ((*unk_vtbl).query_interface)(unk_ptr, &IID_IPOLICY_CONFIG, &mut raw_unk);
                if qi.is_ok() && !raw_unk.is_null() {
                    let vtbl = *(raw_unk as *const *const PolicyConfigVtbl);
                    let id_w = HSTRING::from(endpoint_id);
                    let pcw = PCWSTR(id_w.as_ptr());
                    let r1 = ((*vtbl).set_default_endpoint)(raw_unk, pcw, eConsole);
                    let r2 = ((*vtbl).set_default_endpoint)(raw_unk, pcw, eMultimedia);
                    let r3 = ((*vtbl).set_default_endpoint)(raw_unk, pcw, eCommunications);
                    let _ = ((*vtbl).release)(raw_unk);
                    r1.is_ok() || r2.is_ok() || r3.is_ok()
                } else {
                    false
                }
            }
            Err(_) => false,
        };
        if hr_co.is_ok() {
            CoUninitialize();
        }
        switched
    };

    if ok {
        Ok(())
    } else {
        Command::new("explorer.exe")
            .arg("ms-settings:sound")
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("open sound settings: {e}"))?;
        Err("Opened Windows Sound settings because direct audio switch was denied.".to_string())
    }
}

fn process_name_for_pid(pid: u32) -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 260];
        let mut len = buf.len() as u32;
        let out = if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok() {
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            std::path::Path::new(&full)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
        } else {
            None
        };
        let _ = CloseHandle(h);
        out
    }
}

fn run_wasapi_loopback(
    target_sr: u32,
    stop: Arc<AtomicBool>,
    on_pcm: Arc<dyn Fn(Vec<u8>) + Send + Sync>,
) {
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
        WAVEFORMATEX,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    };

    unsafe {
        let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        (|| {
            let Ok(enumerator) =
                CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return;
            };
            let Ok(device) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) else {
                return;
            };
            let Ok(client) = device.Activate::<IAudioClient>(CLSCTX_ALL, None) else {
                return;
            };
            let Ok(mix_ptr) = client.GetMixFormat() else {
                return;
            };
            let mix: WAVEFORMATEX = *mix_ptr;
            let src_sr = mix.nSamplesPerSec.max(8000);
            let channels = mix.nChannels.max(1) as usize;
            let bits = mix.wBitsPerSample;
            let is_float = bits == 32;

            let init_ok = client
                .Initialize(
                    AUDCLNT_SHAREMODE_SHARED,
                    AUDCLNT_STREAMFLAGS_LOOPBACK,
                    400_000, // 40ms buffer
                    0,
                    mix_ptr,
                    None,
                )
                .is_ok();
            CoTaskMemFree(Some(mix_ptr as *const _));
            if !init_ok {
                return;
            }
            let Ok(cap) = client.GetService::<IAudioCaptureClient>() else {
                return;
            };
            if client.Start().is_err() {
                return;
            }

            let mut accum_pcm = Vec::<u8>::with_capacity(4096);
            let ratio = src_sr as f64 / target_sr.max(8000) as f64;
            let mut phase = 0.0f64;

            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(std::time::Duration::from_millis(12));
                loop {
                    let pkt_frames = match cap.GetNextPacketSize() {
                        Ok(n) => n,
                        Err(_) => {
                            let _ = client.Stop();
                            return;
                        }
                    };
                    if pkt_frames == 0 {
                        break;
                    }
                    let mut data_ptr = std::ptr::null_mut();
                    let mut num_frames = 0u32;
                    let mut flags = 0u32;
                    if cap
                        .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                        .is_err()
                    {
                        let _ = client.Stop();
                        return;
                    }
                    if num_frames > 0 && !data_ptr.is_null() && (flags & 2) == 0 {
                        let bytes_per_sample = (bits / 8) as usize;
                        let frame_stride = bytes_per_sample * channels;
                        let raw = std::slice::from_raw_parts(
                            data_ptr,
                            num_frames as usize * frame_stride,
                        );
                        let mut mono = Vec::with_capacity(num_frames as usize);
                        for f in 0..num_frames as usize {
                            let base = f * frame_stride;
                            let mut sum = 0.0f32;
                            for ch in 0..channels {
                                let off = base + ch * bytes_per_sample;
                                let val = if is_float && off + 4 <= raw.len() {
                                    f32::from_le_bytes([raw[off], raw[off + 1], raw[off + 2], raw[off + 3]])
                                } else if off + 2 <= raw.len() {
                                    i16::from_le_bytes([raw[off], raw[off + 1]]) as f32 / 32768.0
                                } else {
                                    0.0
                                };
                                sum += val;
                            }
                            mono.push(sum / channels as f32);
                        }
                        while (phase as usize) < mono.len() {
                            let s = (mono[phase as usize].clamp(-1.0, 1.0) * 32767.0) as i16;
                            accum_pcm.extend_from_slice(&s.to_le_bytes());
                            phase += ratio;
                        }
                        phase -= mono.len() as f64;
                        if accum_pcm.len() >= 1920 {
                            let chunk = std::mem::replace(&mut accum_pcm, Vec::with_capacity(4096));
                            on_pcm(chunk);
                        }
                    }
                    let _ = cap.ReleaseBuffer(num_frames);
                }
            }
            let _ = client.Stop();
        })();
        if hr.is_ok() {
            CoUninitialize();
        }
    }
}

fn find_vcam_dll_path() -> Option<std::path::PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let beside = dir.join("bridgerdroid_vcam.dll");
            if beside.exists() {
                return Some(beside);
            }
            let dev = dir.join("../../../windows-vcam/bridgerdroid_vcam.dll");
            if dev.exists() {
                return Some(dev);
            }
        }
    }
    // Never fall back to relative CWD path (prevents DLL hijacking from writable folders).
    None
}

fn is_win11_mf_vcam_available() -> bool {
    static CACHED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *CACHED.get_or_init(|| {
        use windows::core::{s, w};
        use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
        unsafe {
            let Ok(hmod) = LoadLibraryW(w!("mfsensorgroup.dll")) else {
                return false;
            };
            GetProcAddress(hmod, s!("MFCreateVirtualCamera")).is_some()
        }
    })
}

fn is_vcam_com_registered(win11_mf: bool) -> bool {
    use windows::core::w;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ,
    };
    unsafe {
        let mut hkey = HKEY::default();
        // FrameServer (Win11) and DirectShow VideoInputDeviceCategory (Win10) require HKLM registration.
        let clsid_path = if win11_mf {
            w!(r"SOFTWARE\Classes\CLSID\{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55}\InprocServer32")
        } else {
            w!(r"SOFTWARE\Classes\CLSID\{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D56}\InprocServer32")
        };
        let ok_clsid = RegOpenKeyExW(HKEY_LOCAL_MACHINE, clsid_path, 0, KEY_READ, &mut hkey).is_ok();
        if ok_clsid {
            let _ = RegCloseKey(hkey);
        }
        if win11_mf || !ok_clsid {
            return ok_clsid;
        }
        // On Windows 10, also verify DirectShow VideoInputDeviceCategory registration
        let mut cat_key = HKEY::default();
        let ok_cat = RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            w!(r"SOFTWARE\Classes\CLSID\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\Instance\BridgerDroid Camera"),
            0,
            KEY_READ,
            &mut cat_key,
        )
        .is_ok();
        if ok_cat {
            let _ = RegCloseKey(cat_key);
        }
        ok_cat
    }
}

fn load_library_w(dll: &std::path::Path) -> Result<usize, String> {
    use windows::core::HSTRING;
    use windows::Win32::System::LibraryLoader::LoadLibraryW;
    let wide = HSTRING::from(dll.to_string_lossy().to_string());
    let hmod = unsafe { LoadLibraryW(&wide) }
        .map_err(|e| format!("LoadLibraryW({}): {e}", dll.display()))?;
    Ok(hmod.0 as usize)
}

fn canonical_win_path(path: &std::path::Path) -> std::path::PathBuf {
    let abs = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let s = abs.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        std::path::PathBuf::from(stripped)
    } else {
        abs
    }
}

fn run_regsvr32_elevated(dll: &std::path::Path) -> Result<(), String> {
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED, WAIT_TIMEOUT};
    use windows::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SW_HIDE};

    let params = HSTRING::from(format!("/s \"{}\"", dll.display()));
    let mut sei = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        hwnd: unsafe { GetForegroundWindow() },
        lpVerb: w!("runas"),
        lpFile: w!("regsvr32.exe"),
        lpParameters: PCWSTR(params.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };

    unsafe {
        let com_hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let com_init = com_hr.is_ok();
        let exec_res = ShellExecuteExW(&mut sei);
        if let Err(e) = exec_res {
            if com_init {
                CoUninitialize();
            }
            if e.code() == ERROR_CANCELLED.to_hresult() {
                return Err("Windows UAC prompt was cancelled — accept the prompt to register BridgerDroid Camera.".to_string());
            }
            return Err(format!("Failed to trigger Windows UAC for regsvr32.exe: {e}"));
        }
        if sei.hProcess.is_invalid() {
            if com_init {
                CoUninitialize();
            }
            return Err("Elevated regsvr32.exe started without a waitable process handle.".to_string());
        }
        let wait_rc = WaitForSingleObject(sei.hProcess, 30_000);
        let mut exit_code = 1u32;
        let got_code = GetExitCodeProcess(sei.hProcess, &mut exit_code).is_ok();
        let _ = CloseHandle(sei.hProcess);
        if com_init {
            CoUninitialize();
        }
        if wait_rc == WAIT_TIMEOUT {
            return Err("Timed out waiting for elevated regsvr32.exe to finish.".to_string());
        }
        if !got_code || exit_code != 0 {
            return Err(format!(
                "regsvr32.exe failed with exit code 0x{exit_code:X} — ensure Visual C++ runtime & DLL permissions are intact."
            ));
        }
    }
    Ok(())
}

unsafe fn call_vcam_start(raw_hmod: usize) -> Result<i32, String> {
    use windows::core::s;
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::System::LibraryLoader::GetProcAddress;
    let hmod = HMODULE(raw_hmod as *mut core::ffi::c_void);
    let Some(proc_fn) = GetProcAddress(hmod, s!("BridgerVCamStart")) else {
        return Err("BridgerVCamStart export missing — rebuild bridgerdroid_vcam.dll".to_string());
    };
    let func: unsafe extern "system" fn() -> i32 = std::mem::transmute(proc_fn);
    Ok(func())
}

unsafe fn call_vcam_stop(raw_hmod: usize) {
    use windows::core::s;
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::System::LibraryLoader::GetProcAddress;
    let hmod = HMODULE(raw_hmod as *mut core::ffi::c_void);
    if let Some(proc_fn) = GetProcAddress(hmod, s!("BridgerVCamStop")) {
        let func: unsafe extern "system" fn() = std::mem::transmute(proc_fn);
        func();
    }
}

fn find_matching_running_process(names: &[String]) -> Option<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    let wanted: Vec<String> = names.iter().map(|n| n.trim().to_lowercase()).filter(|s| !s.is_empty()).collect();
    if wanted.is_empty() {
        return None;
    }
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut hit = None;
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let end = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let exe = String::from_utf16_lossy(&entry.szExeFile[..end]).to_lowercase();
                if wanted.iter().any(|w| exe == *w || exe.contains(w)) {
                    hit = Some(String::from_utf16_lossy(&entry.szExeFile[..end]));
                    break;
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
        hit
    }
}

fn run_winrt_ocr(path: &str) -> Result<String, String> {
    let path_owned = path.to_string();
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || {
        use windows::Graphics::Imaging::BitmapDecoder;
        use windows::Media::Ocr::OcrEngine;
        use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
        use windows::Win32::System::Com::{
            CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED,
        };
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let out = (|| -> Result<String, String> {
            let bytes = std::fs::read(&path_owned).map_err(|e| format!("read image for OCR: {e}"))?;
            let engine = OcrEngine::TryCreateFromUserProfileLanguages()
                .map_err(|e| format!("Windows OCR unavailable: {e}"))?;
            let stream = InMemoryRandomAccessStream::new().map_err(|e| format!("stream: {e}"))?;
            let writer = DataWriter::CreateDataWriter(&stream).map_err(|e| format!("writer: {e}"))?;
            writer.WriteBytes(&bytes).map_err(|e| format!("write bytes: {e}"))?;
            writer.StoreAsync().map_err(|e| format!("store: {e}"))?.get().map_err(|e| format!("store wait: {e}"))?;
            writer.FlushAsync().map_err(|e| format!("flush: {e}"))?.get().map_err(|e| format!("flush wait: {e}"))?;
            let _ = writer.DetachStream();
            stream.Seek(0).map_err(|e| format!("seek: {e}"))?;

            let decoder = BitmapDecoder::CreateAsync(&stream)
                .map_err(|e| format!("decoder: {e}"))?
                .get()
                .map_err(|e| format!("decoder wait: {e}"))?;
            let bitmap = decoder
                .GetSoftwareBitmapAsync()
                .map_err(|e| format!("bitmap: {e}"))?
                .get()
                .map_err(|e| format!("bitmap wait: {e}"))?;
            let res = engine
                .RecognizeAsync(&bitmap)
                .map_err(|e| format!("ocr: {e}"))?
                .get()
                .map_err(|e| format!("ocr wait: {e}"))?;
            let text = res.Text().map_err(|e| format!("ocr text: {e}"))?.to_string_lossy();
            Ok(text)
        })();
        if hr.is_ok() {
            unsafe { CoUninitialize() };
        }
        let _ = tx.send(out);
    });
    rx.recv_timeout(std::time::Duration::from_secs(10))
        .unwrap_or_else(|_| Err("Windows OCR timed out".to_string()))
}

fn open_or_create_vcam_shm() -> Option<usize> {
    use windows::core::w;
    use windows::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows::Win32::System::Memory::{
        CreateFileMappingW, MapViewOfFile, FILE_MAP_ALL_ACCESS, PAGE_READWRITE,
    };
    unsafe {
        let hmap = CreateFileMappingW(
            INVALID_HANDLE_VALUE,
            None,
            PAGE_READWRITE,
            0,
            VCAM_SHM_BYTES as u32,
            w!("Global\\BridgerDroid_VCam"),
        )
        .or_else(|_| {
            CreateFileMappingW(
                INVALID_HANDLE_VALUE,
                None,
                PAGE_READWRITE,
                0,
                VCAM_SHM_BYTES as u32,
                w!("Local\\BridgerDroid_VCam"),
            )
        })
        .ok()?;
        let view = MapViewOfFile(hmap, FILE_MAP_ALL_ACCESS, 0, 0, VCAM_SHM_BYTES);
        if view.Value.is_null() {
            None
        } else {
            Some(view.Value as usize)
        }
    }
}

fn perform_ole_drag_file(local_path: &str) -> Result<(), String> {
    // Stage path in Windows clipboard as Win32 CF_HDROP.
    // Once SetClipboardData succeeds, the system owns the HGLOBAL — NEVER call GlobalFree after success.
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GHND, GLOBAL_ALLOC_FLAGS,
    };
    use windows::Win32::UI::Shell::DROPFILES;

    const CF_HDROP: u32 = 15;

    let mut wide: Vec<u16> = local_path.encode_utf16().collect();
    wide.push(0); // null terminator for path
    wide.push(0); // double null terminator for DROPFILES list

    let header_size = size_of::<DROPFILES>();
    let total_size = header_size + wide.len() * 2;

    unsafe {
        let hglobal: HGLOBAL = GlobalAlloc(GLOBAL_ALLOC_FLAGS(GHND.0), total_size)
            .map_err(|e| format!("GlobalAlloc: {e}"))?;
        let ptr = GlobalLock(hglobal) as *mut u8;
        if ptr.is_null() {
            let _ = GlobalFree(hglobal);
            return Err("GlobalLock failed".to_string());
        }
        let df = DROPFILES {
            pFiles: header_size as u32,
            pt: Default::default(),
            fNC: false.into(),
            fWide: true.into(),
        };
        std::ptr::copy_nonoverlapping(&df as *const DROPFILES as *const u8, ptr, header_size);
        std::ptr::copy_nonoverlapping(
            wide.as_ptr() as *const u8,
            ptr.add(header_size),
            wide.len() * 2,
        );
        let _ = GlobalUnlock(hglobal);

        if let Err(e) = OpenClipboard(HWND::default()) {
            let _ = GlobalFree(hglobal);
            return Err(format!("OpenClipboard failed: {e}"));
        }
        if let Err(e) = EmptyClipboard() {
            let _ = CloseClipboard();
            let _ = GlobalFree(hglobal);
            return Err(format!("EmptyClipboard failed: {e}"));
        }
        if let Err(e) = SetClipboardData(CF_HDROP, HANDLE(hglobal.0)) {
            let _ = CloseClipboard();
            let _ = GlobalFree(hglobal);
            return Err(format!("SetClipboardData(CF_HDROP) failed: {e}"));
        }
        let _ = CloseClipboard();
    }
    Ok(())
}

fn perform_shell_drag_drop(hwnd_raw: isize, local_path: &str) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::System::Ole::{
        OleInitialize, OleUninitialize, DROPEFFECT_COPY, DROPEFFECT_LINK,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows::Win32::UI::Shell::{
        BHID_DataObject, IShellItem, SHCreateItemFromParsingName, SHDoDragDrop,
    };

    unsafe {
        if GetAsyncKeyState(VK_LBUTTON.0 as i32) >= 0 {
            return Err("Left mouse button is not held — drag cancelled before starting".to_string());
        }
        let init_hr = OleInitialize(None);
        let res = (|| -> Result<(), String> {
            let wide = HSTRING::from(local_path);
            let item: IShellItem = SHCreateItemFromParsingName(&wide, None)
                .map_err(|e| format!("SHCreateItemFromParsingName: {e}"))?;
            let data_obj: IDataObject = item
                .BindToHandler(None, &BHID_DataObject)
                .map_err(|e| format!("BindToHandler BHID_DataObject: {e}"))?;
            let hwnd = if hwnd_raw != 0 {
                HWND(hwnd_raw as *mut core::ffi::c_void)
            } else {
                HWND::default()
            };
            let allowed = DROPEFFECT_COPY | DROPEFFECT_LINK;
            SHDoDragDrop(hwnd, &data_obj, None, allowed)
                .map_err(|e| format!("SHDoDragDrop: {e}"))?;
            Ok(())
        })();
        if init_hr.is_ok() {
            OleUninitialize();
        }
        res
    }
}
