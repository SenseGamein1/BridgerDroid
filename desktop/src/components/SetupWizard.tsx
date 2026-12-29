import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CheckCircle2, ChevronDown, ChevronUp, QrCode, Shield, Sparkles, Usb, Wifi, X } from "lucide-react";
import { M3Switch } from "./BridgerPrimitives";
import type { AppSettings, PairingPayloadInfo } from "../types";

const MODULE_OPTIONS = [
  ["clipboard", "Clipboard & OTP", "Zero-button copy sync & Ctrl+Shift+V OTP auto-type"],
  ["notifications", "Notifications", "Single-alert Android/System/Termux popups"],
  ["calls_sms", "Calls & SMS", "Call banners, SMS replies & Find My Phone"],
  ["gallery", "Native Gallery", "Lossless MediaStore photos, OCR & scrubbers"],
  ["sharedrop", "Files & ShareDrop", "Instant file transfers, LAN QR portal & APK sideloader"],
  ["pc_dock", "PC Dock & Audio", "Macro decks, Core Audio mixer & Desk Stand"],
  ["peripherals", "Mirror & Cam", "H.264 mirroring, Virtual Cam/Mic & Multi Control"],
] as const;

function UsbDebuggingVisualGuide() {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: 12,
        borderRadius: 12,
        background: "var(--md-surface-high)",
        border: "1px solid var(--outline-subtle)",
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 600 }}>
        Optional · 15-Second Visual Guide to Turn On USB Debugging
      </div>
      <svg viewBox="0 0 520 128" width="100%" style={{ display: "block", borderRadius: 10 }} aria-label="Android USB Debugging steps diagram">
        <rect width="520" height="128" rx="10" fill="#0D0E13" />
        {/* Step 1 */}
        <rect x="12" y="14" width="154" height="100" rx="10" fill="#171922" stroke="rgba(255,255,255,0.1)" />
        <text x="24" y="34" fill="#818CF8" fontSize="10.5" fontWeight="700" fontFamily="sans-serif">1. ABOUT PHONE</text>
        <text x="24" y="54" fill="#FAFAFA" fontSize="11.5" fontWeight="600" fontFamily="sans-serif">Settings → About phone</text>
        <text x="24" y="72" fill="#A1A1AA" fontSize="10.5" fontFamily="sans-serif">→ Software information</text>
        <rect x="24" y="82" width="130" height="22" rx="6" fill="rgba(129,140,248,0.18)" stroke="rgba(129,140,248,0.45)" />
        <text x="34" y="97" fill="#E0E7FF" fontSize="10.5" fontWeight="600" fontFamily="sans-serif">Tap Build number 7×</text>

        {/* Arrow 1 */}
        <path d="M170 64 L181 64" stroke="#71717A" strokeWidth="2" strokeLinecap="round" />

        {/* Step 2 */}
        <rect x="184" y="14" width="154" height="100" rx="10" fill="#171922" stroke="rgba(255,255,255,0.1)" />
        <text x="196" y="34" fill="#818CF8" fontSize="10.5" fontWeight="700" fontFamily="sans-serif">2. DEVELOPER OPTIONS</text>
        <text x="196" y="54" fill="#FAFAFA" fontSize="11.5" fontWeight="600" fontFamily="sans-serif">Go back to Settings</text>
        <text x="196" y="72" fill="#A1A1AA" fontSize="10.5" fontFamily="sans-serif">Scroll to bottom →</text>
        <rect x="196" y="82" width="130" height="22" rx="6" fill="#222531" stroke="rgba(255,255,255,0.14)" />
        <text x="206" y="97" fill="#FAFAFA" fontSize="10.5" fontWeight="600" fontFamily="sans-serif">Developer options</text>

        {/* Arrow 2 */}
        <path d="M342 64 L353 64" stroke="#71717A" strokeWidth="2" strokeLinecap="round" />

        {/* Step 3 */}
        <rect x="356" y="14" width="152" height="100" rx="10" fill="#171922" stroke="rgba(52,211,153,0.35)" />
        <text x="368" y="34" fill="#34D399" fontSize="10.5" fontWeight="700" fontFamily="sans-serif">3. ENABLE TOGGLE</text>
        <text x="368" y="56" fill="#FAFAFA" fontSize="11.5" fontWeight="600" fontFamily="sans-serif">USB debugging</text>
        <rect x="462" y="43" width="34" height="18" rx="9" fill="#34D399" />
        <circle cx="487" cy="52" r="6.5" fill="#09090B" />
        <text x="368" y="80" fill="#A1A1AA" fontSize="10" fontFamily="sans-serif">Plug cable → tap &quot;Allow&quot;</text>
        <text x="368" y="95" fill="#A1A1AA" fontSize="10" fontFamily="sans-serif">on your phone prompt.</text>
      </svg>
      <div className="m3-muted" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
        <strong>On strict office / guest Wi-Fi with client isolation?</strong> Use either the USB cable above or enable{" "}
        <strong>Tailscale / WireGuard Remote Mode</strong> in Settings.
      </div>
    </div>
  );
}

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
  const [showUsbGuide, setShowUsbGuide] = useState(false);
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
      <div className="m3-card" style={{ width: "min(610px, 94vw)", maxHeight: "88vh", overflowY: "auto", gap: 16 }}>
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
            <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>
              <Wifi size={16} /> 1. Pair over Wi-Fi QR (Zero USB Debugging needed)
            </div>
            <span className="m3-muted" style={{ fontSize: 12.5 }}>
              Just open the BridgerDroid Android app on the same Wi-Fi and scan the QR code below. USB cable + USB Debugging is completely optional (only needed for sub-5 ms wired speed or 1-click clipboard boost).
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
                  <div className="m3-muted m3-mono" style={{ fontSize: 11.5 }}>
                    {pairing.ips.slice(0, 2).join(", ")}:{pairing.port}
                  </div>
                </div>
              </div>
            ) : (
              <div className="m3-chips" style={{ flexWrap: "wrap" }}>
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
              </div>
            )}

            <button
              className="m3-btn outlined"
              style={{ justifyContent: "space-between", width: "100%" }}
              onClick={() => setShowUsbGuide((v) => !v)}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Usb size={14} /> Want wired sub-5 ms USB mode? Show where USB Debugging lives
              </span>
              {showUsbGuide ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
            {showUsbGuide && <UsbDebuggingVisualGuide />}
          </div>
        )}

        {step === 1 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontWeight: 600 }}>2. Pick the modules you want on your sidebar</div>
            <span className="m3-muted" style={{ fontSize: 12.5 }}>
              Unchecked modules stay hidden from your Navigation Rail so BridgerDroid stays clean and minimal. You can change this anytime.
            </span>
            {MODULE_OPTIONS.map(([key, label, desc]) => (
              <div key={key} className="m3-row" style={{ padding: "8px 12px", borderRadius: 12, background: "var(--md-surface-high)" }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{label}</div>
                  <div className="m3-muted" style={{ fontSize: 11.5 }}>{desc}</div>
                </div>
                <M3Switch
                  checked={settings.modules[key] ?? true}
                  label={label}
                  onChange={() => toggleMod(key)}
                />
              </div>
            ))}
          </div>
        )}

        {step === 2 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontWeight: 600 }}>3. Optional USB Permission Boost &amp; Latency Test</div>
            <span className="m3-muted" style={{ fontSize: 12.5 }}>
              If your phone is plugged in via USB with Debugging ON, click once to unlock zero-button background clipboard sync and Doze immunity — or skip straight into BridgerDroid.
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
