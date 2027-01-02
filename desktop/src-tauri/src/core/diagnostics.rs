use chrono::Utc;
use serde::Serialize;
use std::collections::VecDeque;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use super::config::app_data_dir;

const MAX_LOG_ENTRIES: usize = 400;
/// Self-bounding disk log cap: 2 files × 2.5 MiB = 5 MiB max forever.
const MAX_DISK_LOG_BYTES: u64 = 2_500_000;

#[derive(Debug, Clone, Serialize)]
pub struct LogEntry {
    pub id: u64,
    pub timestamp: String,
    pub level: String,
    pub component: String,
    pub message: String,
}

struct Redactors {
    ip: regex::Regex,
    ipv6: regex::Regex,
    mac: regex::Regex,
    win_user: regex::Regex,
    unix_user: regex::Regex,
    phone: regex::Regex,
    otp: regex::Regex,
    token_q: regex::Regex,
    serial: regex::Regex,
}

fn redactors() -> &'static Redactors {
    static CELL: OnceLock<Redactors> = OnceLock::new();
    CELL.get_or_init(|| Redactors {
        ip: regex::Regex::new(r"\b\d{1,3}(?:\.\d{1,3}){3}\b").expect("ip regex"),
        ipv6: regex::Regex::new(r"(?i)\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}\b").expect("ipv6 regex"),
        mac: regex::Regex::new(r"(?i)\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b").expect("mac regex"),
        win_user: regex::Regex::new(r"(?i)([A-Z]:\\Users\\)[^\\/\r\n:]+").expect("win user regex"),
        unix_user: regex::Regex::new(r"(/(?:Users|home)/)[^/\s]+").expect("unix user regex"),
        phone: regex::Regex::new(r"(^|[^\d])\+\d{1,3}[\s-]?\d{6,12}\b").expect("phone regex"),
        otp: regex::Regex::new(r"(?i)\b(otp|code|pin)\s*[:=#(\[]?\s*\d{4,8}\b\)?").expect("otp regex"),
        token_q: regex::Regex::new(r"(?i)([?&](?:t|token|key|secret|apikey)=)[^&\s]+").expect("token query regex"),
        serial: regex::Regex::new(r"\b[A-Z0-9]{10,16}\b").expect("serial regex"),
    })
}

/// Shared PII redactor for rotating disk logs, tracing, UI snapshots, self-test reports, and BridgerBase feedback.
pub fn redact_pii(raw: &str) -> String {
    let r = redactors();
    let s = r.ip.replace_all(raw, "[redacted-ip]");
    let s = r.mac.replace_all(&s, "[redacted-mac]");
    let s = r.ipv6.replace_all(&s, "[redacted-ipv6]");
    let s = r.win_user.replace_all(&s, "${1}[user]");
    let s = r.unix_user.replace_all(&s, "${1}[user]");
    let s = r.phone.replace_all(&s, "${1}[redacted-phone]");
    let s = r.otp.replace_all(&s, "$1:[redacted]");
    let s = r.token_q.replace_all(&s, "${1}[redacted]");
    let s = r.serial.replace_all(&s, |caps: &regex::Captures| {
        let token = &caps[0];
        // Only redact tokens containing BOTH letters and digits (e.g. Android ADB serials),
        // preserving plain words and pure timestamps/numbers.
        if token.chars().any(|c| c.is_ascii_alphabetic())
            && token.chars().any(|c| c.is_ascii_digit())
        {
            "[redacted-serial]".to_string()
        } else {
            token.to_string()
        }
    });
    s.into_owned()
}

fn append_rotating_line(log_path: &Path, line: &str) {
    if let Ok(meta) = fs::metadata(log_path) {
        if meta.len() >= MAX_DISK_LOG_BYTES {
            let rotated = log_path.with_extension("log.1");
            let _ = fs::remove_file(&rotated);
            let _ = fs::rename(log_path, &rotated);
        }
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_path) {
        let _ = writeln!(f, "{line}");
    }
}

pub struct DiagnosticsStore {
    inner: Mutex<DiagnosticsInner>,
    disk_log_path: PathBuf,
}

struct DiagnosticsInner {
    next_id: u64,
    logs: VecDeque<LogEntry>,
}

impl DiagnosticsStore {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(DiagnosticsInner {
                next_id: 1,
                logs: VecDeque::with_capacity(MAX_LOG_ENTRIES),
            }),
            disk_log_path: app_data_dir().join("bridgerdroid.log"),
        }
    }

    pub fn push(&self, level: &str, component: &str, message: impl Into<String>) {
        let raw_msg = message.into();
        let redacted = redact_pii(&raw_msg);
        match level {
            "ERROR" => tracing::error!(component = component, "{redacted}"),
            "WARN" => tracing::warn!(component = component, "{redacted}"),
            _ => tracing::info!(component = component, "{redacted}"),
        }
        let ts = Utc::now().format("%H:%M:%S%.3f").to_string();
        let disk_line = format!(
            "[{} {}] [{}] [{}] {}",
            Utc::now().format("%Y-%m-%d"),
            ts,
            level,
            component,
            redacted
        );

        // Guard disk rotation + write inside the same mutex to prevent concurrent rename/append races.
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        append_rotating_line(&self.disk_log_path, &disk_line);
        let id = guard.next_id;
        guard.next_id += 1;
        if guard.logs.len() >= MAX_LOG_ENTRIES {
            guard.logs.pop_front();
        }
        guard.logs.push_back(LogEntry {
            id,
            timestamp: ts,
            level: level.to_string(),
            component: component.to_string(),
            message: redacted,
        });
    }

    pub fn info(&self, component: &str, message: impl Into<String>) {
        self.push("INFO", component, message);
    }

    pub fn warn(&self, component: &str, message: impl Into<String>) {
        self.push("WARN", component, message);
    }

    pub fn error(&self, component: &str, message: impl Into<String>) {
        self.push("ERROR", component, message);
    }

    pub fn snapshot(&self) -> Vec<LogEntry> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.logs.iter().cloned().collect()
    }

    pub fn clear(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.logs.clear();
    }
}

impl Default for DiagnosticsStore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_pii_cleanly() {
        let raw = r"Peer 192.168.1.42 mac AA:BB:CC:DD:EE:FF path C:\Users\Admin\file.png serial R9ZR90Q3WPD otp: 482910 PIN (123456) url http://host/?t=secret123 phone +919876543210";
        let clean = redact_pii(raw);
        assert!(!clean.contains("192.168.1.42"));
        assert!(!clean.contains("AA:BB:CC:DD:EE:FF"));
        assert!(!clean.contains("Admin"));
        assert!(!clean.contains("R9ZR90Q3WPD"));
        assert!(!clean.contains("482910"));
        assert!(!clean.contains("123456"));
        assert!(!clean.contains("secret123"));
        assert!(!clean.contains("9876543210"));
        assert!(clean.contains("[redacted-ip]"));
        assert!(clean.contains("[redacted-serial]"));
    }
}
