use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use super::{
    AudioEndpointDto, AudioMixerSnapshot, AudioSessionDto, FirewallStatus, MediaSnapshot,
    PlatformBackend, RichToastPayload, ToastActionCallback,
};

pub struct LinuxBackend {
    prev_cpu: Mutex<Option<(u64, u64)>>,
    phone_audio_child: Mutex<Option<(u32, Child)>>,
    mic_audio_child: Mutex<Option<(u32, Child)>>,
}

impl LinuxBackend {
    pub fn new() -> Self {
        Self {
            prev_cpu: Mutex::new(None),
            phone_audio_child: Mutex::new(None),
            mic_audio_child: Mutex::new(None),
        }
    }
}

fn cmd_exists(bin: &str) -> bool {
    Command::new(