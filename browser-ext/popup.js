document.getElementById("copyTab").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || "";
  if (!url) return;
  await navigator.clipboard.writeText(url);
  document.getElementById("status").textContent = "Copied tab URL (auto-synced by BirdgerDroid Desktop): " + url;
});

document.getElementById("openPortal").addEventListener("click", () => {
  chrome.tabs.create({ url: "http://127.0.0.1:53318/" });
});
