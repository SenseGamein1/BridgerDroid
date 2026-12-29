const BRIDGE = "http://127.0.0.1:53320";
const SHAREDROP = "http://127.0.0.1:53318/";
const statusEl = document.getElementById("status");
const pillEl = document.getElementById("bridgePill");
const pillTxt = document.getElementById("bridgeTxt");

function setStatus(msg, ok = false) {
  statusEl.textContent = msg;
  statusEl.className = ok ? "status ok" : "status";
}

async function postBridge(kind, payload, title = "") {
  try {
    const res = await fetch(BRIDGE + "/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, payload, title }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

(async () => {
  try {
    const res = await fetch(BRIDGE + "/health");
    if (res.ok) {
      pillEl.classList.add("ok");
      pillTxt.textContent = "Desktop Live";
    } else {
      pillTxt.textContent = "Clipboard Fallback";
    }
  } catch {
    pillTxt.textContent = "Clipboard Fallback";
  }
})();

document.getElementById("sendTab").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || "";
  if (!url) return;
  const sent = await postBridge("url", url, tab?.title || "");
  if (sent) {
    setStatus("Opened on phone via BridgerDroid Desktop.", true);
  } else {
    await navigator.clipboard.writeText(url);
    setStatus("Copied tab URL (auto-synced when Desktop runs).", true);
  }
});

document.getElementById("sendNote").addEventListener("click", async () => {
  const el = document.getElementById("noteInput");
  const text = (el.value || "").trim();
  if (!text) return;
  const sent = await postBridge("text", text, "Quick Note");
  if (!sent) {
    await navigator.clipboard.writeText(text);
  }
  el.value = "";
  setStatus(sent ? "Sent straight to phone clipboard." : "Copied to clipboard for sync.", true);
});

document.getElementById("openPortal").addEventListener("click", () => {
  chrome.tabs.create({ url: SHAREDROP });
});
