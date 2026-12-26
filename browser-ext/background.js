const BRIDGE_ENDPOINT = "http://127.0.0.1:53320/send";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "bridgerdroid-send-link",
      title: "Send link to phone (BridgerDroid)",
      contexts: ["link", "page"]
    });
    chrome.contextMenus.create({
      id: "bridgerdroid-send-image",
      title: "Send image URL to phone (BridgerDroid)",
      contexts: ["image"]
    });
    chrome.contextMenus.create({
      id: "bridgerdroid-send-text",
      title: "Send selection to phone (BridgerDroid)",
      contexts: ["selection"]
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const kind = info.selectionText ? "text" : info.mediaType === "image" ? "image" : "url";
  const payload = info.selectionText || (info.mediaType === "image" ? info.srcUrl : "") || info.linkUrl || tab?.url || "";
  if (!payload) return;
  await chrome.storage.local.set({ lastSent: payload, lastSentAt: new Date().toLocaleTimeString() });
  try {
    await fetch(BRIDGE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, payload, title: tab?.title || "" })
    });
  } catch {
    // Desktop may not be running — value stays cached in extension popup
  }
});
