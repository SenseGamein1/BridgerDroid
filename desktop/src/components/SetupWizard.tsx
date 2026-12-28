import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CheckCircle2, QrCode, Shield, Sparkles, X } from "lucide-react";
import type { AppSettings, PairingPayloadInfo } from "../types";

const MODULE_OPTIONS = [
  ["clipboard", "Clipboard & OTP", "Zero-button copy sync & Ctrl+Shift+V OTP auto-type"],
  ["notifications", "Notifications", "Single-alert Android/System/Termux popups"],
  ["calls_sms", "Calls & SMS", "Call banners, SMS replies & Find My Phone"],
  ["gallery", "Native Gallery", "Lossless MediaStore photos, OCR & scrubbers"],
  ["sharedrop", "Files & ShareDrop", "LAN QR portal, Folder Watcher & APK sideloader"],
  ["pc_dock", "PC Dock & Audio", "Macro decks, Core Audio mixer & Desk Stand"],
  ["peripherals", "Mirror & Cam", "H.264 mirroring, Virtual Cam/Mic & Multi Control"],
] as const;

export function SetupWizard({
  settings,
  connected,
  onSaveSettings,
  onClose,
  notify,
}: {
  settings: AppSettings;
  connected: boolean;
  onSaveSettings: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
  notify: (kind: "info" | "warn" | "err", text: string) => void;
}) {
  const [step, setStep] = useState(0);
  const [pairing, setPairing] = useState<PairingPayloadInfo | null>(null);
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [boostMsg, setBoostMsg] = useState<string | null>(null);

  const toggleMod = (key: string) => {
    const next = { ...settings.modules, [key]: !(settings.modules[key] ?? true) };
    onSaveSettings({ modules: next });
  };

  const finish = () => {
    onSaveSettings({ onboarding_done: true });
    onClose();
  };

  return (
    <div className="m3-palette-backdrop" style={{ alignItems: "center", paddingTop: 0 }}>
      <div className="m3-card" style={{ width: "min(580px, 94vw)", maxHeight: "88vh", overflowY: "auto", gap: 16 }}>
        <div className="m3-card-head">
          <div>
            <h2 className="m3-title">
              <Sparkles size={18} /> Welcome to BridgerDroid
            </h2>
            <span className="m3-muted" style={{ fontSize: 12 }}>
              Step {step + 1} of 3 · Guided 30-second setup
            </span>
          </div>
          <button className="m3-win-btn" onClick={finish} title="Skip setup">
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 99,
                background: i <= step ? "var(--md-primary)" : "var(--md-surface-highest)",
              }}
            />
          ))}
        </div>

        {step === 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontWeight: 600 }}>1. Pair your Android phone via QR or USB</div>
            <span className="m3-muted" style={{ fontSize: 12.5 }}>
              Scan the QR code in the BridgerDroid Android app, or simply plug in a USB cable with USB Debugging turned on.
            </span>
            {connected ? (
              <div className="m3-banner">
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <CheckCircle2 size={16} /> Phone connected and verified!
                </span>
              </div>
            ) : pairing ? (
              <div className="m3-qr-layout">
                <div className="m3-qr-frame" dangerouslySetInnerHTML={{ __html: pairing.qr_svg }} />
                <div>
                  <div className="m3-muted">6-digit PIN</div>
                  <div className="m3-pin-pill">{pairing.pin}</div>
                  <div className="m3-muted m3-mono">{pairing.ips.join(", ")}:{pairing.port}</div>
                </div>
              </div>
            ) : (
              <button
                className="m3-btn"
                onClick={() =>
                  invoke<PairingPayloadInfo>("generate_pairing_qr")
                    .then(setPairing)
                    .catch((e) => notify("err", String(e)))
                }
              >
                <QrCode size={15} /> Generate Pairing QR &amp; PIN
              </button>
            )}
          </div>
        )}

        {step === 1 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontWeight: 600 }}>2. Pick the modules you want on your sidebar</div>
            <span className="m3-muted" style={{ fontSize: 12.5 }}>
              Unchecked modules stay hidden from your Navigation Rail so BridgerDroid stays clean and minimal. You can change this anytime.
            </span>
            {MODULE_OPTIONS.map(([key, label, desc]) => (
              <div key={key} className="m3-row" style={{ padding: "6px 10px", borderRadius: 12, background: "var(--md-surface-high)" }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{label}</div>
                  <div className="m3-muted" style={{ fontSize: 11.5 }}>{desc}</div>
                </div>
                <button
                  className={`m3-switch ${(settings.modules[key] ?? true) ? "on" : ""}`}
                  onClick={() => toggleMod(key)}
                />
              </div>
            ))}
          </div>
        )}

        {step === 2 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontWeight: 600 }}>3. 1-Click Permission Boost &amp; Live Latency Check</div>
            <span className="m3-muted" style={{ fontSize: 12.5 }}>
              Over USB, boost your phone for zero-button background clipboard sync and Doze immunity — then verify live ping RTT.
            </span>
            <div className="m3-chips" style={{ flexWrap: "wrap" }}>
              <button
                className="m3-btn"
                onClick={() =>
                  invoke<string[]>("boost_android_permissions", { serial: null })
                    .then((res) => setBoostMsg(res.join(" · ")))
                    .catch((e) => setBoostMsg(`Skipped: ${e}`))
                }
              >
                <Shield size={14} /> Run ADB Permission Booster
              </button>
              <button
                className="m3-btn tonal"
                onClick={() =>
                  invoke<number>("test_connection_ping")
                    .then((ms) => setPingResult(`Live link RTT: ${ms} ms`))
                    .catch((e) => setPingResult(`Not connected yet: ${e}`))
                }
              >
                Run Latency Ping
              </button>
            </div>
            {boostMsg && <div className="m3-muted m3-mono" style={{ fontSize: 11.5 }}>{boostMsg}</div>}
            {pingResult && <div className="m3-banner">{pingResult}</div>}
          </div>
        )}

        <div className="m3-card-head">
          <button className="m3-btn text" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
            Back
          </button>
          <div className="m3-chips">
            <button className="m3-btn outlined" onClick={finish}>Skip</button>
            {step < 2 ? (
              <button className="m3-btn" onClick={() => setStep((s) => s + 1)}>Next</button>
            ) : (
              <button className="m3-btn" onClick={finish}>Finish Setup</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
