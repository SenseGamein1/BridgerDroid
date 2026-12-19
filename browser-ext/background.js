chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "birdgerdroid-send-link",
    title: "Send link to phone (BirdgerDroid)",
    contexts: ["link", "page"]
  });
  chrome.contextMenus.create({
    id: "birdgerdroid-send-text",
    title: "Send selection to phone (BirdgerDroid)",
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const payload = info.selectionText || info.linkUrl || tab?.url || "";
  if (!payload) return;
  await chrome.storage.local.set({ lastSent: payload, lastSentAt: new Date().toLocaleTimeString() });
});
