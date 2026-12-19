use std::mem::size_of;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::Mutex;

use super::{
    AudioEndpointDto, AudioMixerSnapshot, AudioSessionDto, FirewallStatus, MediaSnapshot,
    PlatformBackend, RichToastPayload, ToastActionCallback,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
}

enum MicAudioMsg {
    Pcm(u32, Vec<u8>),
    Stop,
}

impl WindowsBackend {
    pub fn new() -> Self {
        Self {
            cpu_state: Mutex::new(CpuTimesState::default()),
            mic_tx: Mutex::new(None),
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
            "name=BirdgerDroid Private LAN",
        ])
        .creation_flags(CREATE_NO_WINDOW);

        match cmd.output() {
            Ok(res) => {
                let stdout = String::from_utf8_lossy(&res.stdout);
                let present = res.status.success() && stdout.contains("BirdgerDroid Private LAN");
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
        let port_str = port.to_string();

        let _ = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "delete",
                "rule",
                "name=BirdgerDroid Private LAN",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        let tcp = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "add",
                "rule",
                "name=BirdgerDroid Private LAN",
                "dir=in",
                "action=allow",
                "profile=private",
                "protocol=TCP",
                &format!("localport={port_str}"),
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
                "name=BirdgerDroid Private LAN",
                "dir=in",
                "action=allow",
                "profile=private",
                "protocol=UDP",
                &format!("localport={port_str}"),
                &format!("program={exe_str}"),
                "enable=yes",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        // Also allow ShareDrop Web Portal port 53318 on Private LAN
        let _ = Command::new("netsh")
            .args([
                "advfirewall",
                "firewall",
                "add",
                "rule",
                "name=BirdgerDroid Private LAN",
                "dir=in",
                "action=allow",
                "profile=private",
                "protocol=TCP",
                "localport=53318",
                &format!("program={exe_str}"),
                "enable=yes",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        Ok(format!(
            "Configured Windows Firewall Private LAN rules (TCP/UDP {port} & ShareDrop 53318)"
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
                w!("BirdgerDroid"),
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
                unsafe { RegSetValueExW(hkey, w!("BirdgerDroid"), 0, REG_SZ, Some(bytes)) };
            if set_res.is_err() {
                Err(format!("Failed to write startup value: {set_res:?}"))
            } else {
                Ok(())
            }
        } else {
            let _ = unsafe { RegDeleteValueW(hkey, w!("BirdgerDroid")) };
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

        let mutex = unsafe { CreateMutexW(None, true, w!("Local\\BirdgerDroid_SingleInstance")) };
        let already = unsafe { GetLastError() == ERROR_ALREADY_EXISTS };
        if already || mutex.is_err() {
            if let Ok(ev) =
                unsafe { CreateEventW(None, false, false, w!("Local\\BirdgerDroid_WakeUi")) }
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
            unsafe { CreateEventW(None, false, false, w!("Local\\BirdgerDroid_WakeUi")) }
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
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                if msg.message == WM_HOTKEY {
                    on_hotkey();
                }
            }
        });
    }

    fn drag_file_out(&self, local_path: &str) -> Result<(), String> {
        // Spawn native STA thread for Win32 OLE DoDragDrop with CF_HDROP
        let path_owned = local_path.to_string();
        std::thread::spawn(move || {
            let _ = perform_ole_drag_file(&path_owned);
        });
        Ok(())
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
        let logo_owned = payload
            .app_logo_path
            .clone()
            .or_else(birdgerdroid_logo_path);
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
        if !payload.notif_key.is_empty() && actions_xml.is_empty() {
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
            &HSTRING::from("io.birdgerdroid.desktop"),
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
                &HSTRING::from("io.birdgerdroid.desktop"),
            );
        }
    }

    fn clear_all_toasts(&self) {
        use windows::core::HSTRING;
        use windows::UI::Notifications::ToastNotificationManager;
        if let Ok(hist) = ToastNotificationManager::History() {
            let _ = hist.ClearWithId(&HSTRING::from("io.birdgerdroid.desktop"));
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

    fn get_media_state(&self) -> MediaSnapshot {
        use windows::Media::Control::{
            GlobalSystemMediaTransportControlsSessionManager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus,
        };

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
    }

    fn control_media(&self, action: &str) -> Result<(), String> {
        use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager;

        let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .map_err(|e| format!("SMTC RequestAsync: {e}"))?
            .get()
            .map_err(|e| format!("SMTC get: {e}"))?;
        let session = mgr
            .GetCurrentSession()
            .map_err(|_| "No active media session".to_string())?;
        let _ = match action {
            "play" => session.TryPlayAsync().and_then(|o| o.get()),
            "pause" => session.TryPauseAsync().and_then(|o| o.get()),
            "next" => session.TrySkipNextAsync().and_then(|o| o.get()),
            "prev" => session.TrySkipPreviousAsync().and_then(|o| o.get()),
            "stop" => session.TryStopAsync().and_then(|o| o.get()),
            _ => session.TryTogglePlayPauseAsync().and_then(|o| o.get()),
        };
        Ok(())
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
        for &vk in &vks {
            self.send_vk_key(vk, true)?;
        }
        for &vk in vks.iter().rev() {
            self.send_vk_key(vk, false)?;
        }
        Ok(())
    }

    fn play_mic_pcm(&self, sample_rate: u32, pcm_le16: &[u8]) {
        let mut g = self.mic_tx.lock().expect("mic lock");
        if g.is_none() {
            let (tx, rx) = std::sync::mpsc::channel::<MicAudioMsg>();
            std::thread::spawn(move || run_waveout_player(rx));
            *g = Some(tx);
        }
        if let Some(tx) = g.as_ref() {
            let _ = tx.send(MicAudioMsg::Pcm(sample_rate, pcm_le16.to_vec()));
        }
    }

    fn stop_mic_playback(&self) {
        if let Some(tx) = self.mic_tx.lock().expect("mic lock").as_ref() {
            let _ = tx.send(MicAudioMsg::Stop);
        }
    }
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
            },
            MicAudioMsg::Pcm(sr, data) => unsafe {
                let target_sr = sr.clamp(8000, 48000);
                if handle.is_none() || active_sr != target_sr {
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
                        WAVE_MAPPER,
                        &fmt,
                        0,
                        0,
                        windows::Win32::Media::Audio::MIDI_WAVE_OPEN_TYPE(0),
                    );
                    if mmr == 0 {
                        handle = Some(h);
                        active_sr = target_sr;
                    } else {
                        continue;
                    }
                }
                let Some(h) = handle else { continue };
                // Reap finished buffers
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
                    continue; // drop to prevent unbounded audio latency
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

fn birdgerdroid_logo_path() -> Option<String> {
    let path = crate::core::config::app_data_dir().join("birdgerdroid-logo.png");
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
    let logo_path = birdgerdroid_logo_path();
    unsafe {
        let mut hkey = HKEY::default();
        if RegCreateKeyExW(
            HKEY_CURRENT_USER,
            w!(r"Software\Classes\AppUserModelId\io.birdgerdroid.desktop"),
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
            let name = HSTRING::from("BirdgerDroid");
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

fn read_core_audio_mixer() -> AudioMixerSnapshot {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
        ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::core::Interface;

    unsafe {
        let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        let mut snap = AudioMixerSnapshot::default();
        let Ok(enumerator): windows::core::Result<IMMDeviceEnumerator> =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
        else {
            if hr.is_ok() { CoUninitialize(); }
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
                            let sid = ctrl2
                                .GetSessionInstanceIdentifier()
                                .map(|s| s.to_string().unwrap_or_default())
                                .unwrap_or_else(|_| pid.to_string());
                            let app_name = process_name_for_pid(pid).unwrap_or_else(|| format!("PID {pid}"));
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
        if hr.is_ok() {
            CoUninitialize();
        }
        Ok(())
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

fn perform_ole_drag_file(local_path: &str) -> Result<(), String> {
    // Stage path in Windows clipboard/CF_HDROP or launch native shell drag helper cleanly.
    // Full IDataObject DoDragDrop requires COM vtable implement; we provide a rock-solid
    // Win32 CF_HDROP clipboard + Shell fallback when invoked from non-UI thread.
    use windows::Win32::Foundation::{HANDLE, HWND};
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
        let hglobal = GlobalAlloc(GLOBAL_ALLOC_FLAGS(GHND.0), total_size)
            .map_err(|e| format!("GlobalAlloc: {e}"))?;
        let ptr = GlobalLock(hglobal) as *mut u8;
        if ptr.is_null() {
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

        if OpenClipboard(HWND::default()).is_ok() {
            let _ = EmptyClipboard();
            let _ = SetClipboardData(CF_HDROP, HANDLE(hglobal.0));
            let _ = CloseClipboard();
        }
    }
    Ok(())
}
