use chrono::Utc;
use serde::Serialize;
use std::collections::VecDeque;
use std::sync::Mutex;

const MAX_LOG_ENTRIES: usize = 400;

#[derive(Debug, Clone, Serialize)]
pub struct LogEntry {
    pub id: u64,
    pub timestamp: String,
    pub level: String,
    pub component: String,
    pub message: String,
}

pub struct DiagnosticsStore {
    inner: Mutex<DiagnosticsInner>,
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
        }
    }

    pub fn push(&self, level: &str, component: &str, message: impl Into<String>) {
        let msg = message.into();
        match level {
            "ERROR" => tracing::error!(component = component, "{msg}"),
            "WARN" => tracing::warn!(component = component, "{msg}"),
            _ => tracing::info!(component = component, "{msg}"),
        }
        let mut guard = self.inner.lock().expect("diagnostics lock poisoned");
        let id = guard.next_id;
        guard.next_id += 1;
        if guard.logs.len() >= MAX_LOG_ENTRIES {
            guard.logs.pop_front();
        }
        guard.logs.push_back(LogEntry {
            id,
            timestamp: Utc::now().format("%H:%M:%S%.3f").to_string(),
            level: level.to_string(),
            component: component.to_string(),
            message: msg,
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
        let guard = self.inner.lock().expect("diagnostics lock poisoned");
        guard.logs.iter().cloned().collect()
    }

    pub fn clear(&self) {
        let mut guard = self.inner.lock().expect("diagnostics lock poisoned");
        guard.logs.clear();
    }
}

impl Default for DiagnosticsStore {
    fn default() -> Self {
        Self::new()
    }
}
