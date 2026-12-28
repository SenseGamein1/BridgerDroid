import { escapeHtml } from "./security";

const SHARED_CSS = `
:root{color-scheme:dark;--bg:#090b10;--rail:#0f121a;--sf:#141822;--sf2:#1b202e;--sf3:#242a3b;--bd:#2a3144;--bd2:#363f57;--tx:#f1f3f9;--mu:#94a0b8;--ac:#7c8cff;--ac2:#a78bfa;--ac-bg:#21274a;--ac-tx:#eef0ff;--me:#232c59;--me-bd:#3c4a92;--ok:#34d399;--ok-bg:#0c2b21;--warn:#fbbf24;--err:#f87171;--sh:0 1px 0 rgba(255,255,255,.04) inset}
[data-theme="light"]{color-scheme:light;--bg:#f3f5fb;--rail:#eceff8;--sf:#ffffff;--sf2:#f0f2f9;--sf3:#e3e7f3;--bd:#d4daea;--bd2:#bdc6dc;--tx:#111625;--mu:#566078;--ac:#4f5de8;--ac2:#7c3aed;--ac-bg:#e6e9ff;--ac-tx:#1e235c;--me:#e6eaff;--me-bd:#b8c2fb;--ok:#059669;--ok-bg:#dcfce7;--warn:#b45309;--err:#dc2626;--sh:none}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--tx);font-family:system-ui,-apple-system,"Segoe UI",Roboto,Inter,sans-serif;font-size:14.5px;line-height:1.5;-webkit-font-smoothing:antialiased}
a{color:var(--ac);text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:1120px;margin:0 auto;padding:14px 18px 48px}
.wrap.chat-wrap{max-width:1180px;padding-bottom:14px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;background:var(--rail);border:1px solid var(--bd);border-radius:18px;margin-bottom:16px}
.brand{display:flex;align-items:center;gap:10px;font-weight:750;font-size:17px;letter-spacing:-.015em;color:var(--tx);text-decoration:none}
.brand small{font-size:11px;font-weight:600;color:var(--mu);background:var(--sf2);border:1px solid var(--bd);padding:2px 8px;border-radius:999px}
nav{display:flex;gap:5px;flex-wrap:wrap;align-items:center}
.nav-a{padding:7px 14px;border-radius:999px;color:var(--mu);font-weight:600;font-size:13px;border:1px solid transparent;transition:background .12s,color .12s}
.nav-a.active{background:var(--ac-bg);color:var(--ac);border-color:rgba(124,140,255,.28)}
.nav-a:hover{background:var(--sf2);color:var(--tx);text-decoration:none}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--sf2);border:1px solid var(--bd);font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--mu)}
.pill.ok{background:var(--ok-bg);color:var(--ok);border-color:rgba(52,211,153,.24)}
.pill.ac{background:var(--ac-bg);color:var(--ac);border-color:rgba(124,140,255,.26)}
.dot{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block}
.card{background:var(--sf);border:1px solid var(--bd);border-radius:22px;padding:20px;margin-bottom:14px;box-shadow:var(--sh)}
.hero{position:relative;overflow:hidden;padding:30px 28px;background:linear-gradient(155deg,var(--sf) 0%,var(--rail) 100%)}
.hero::before{content:"";position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,var(--ac),var(--ac2),var(--ok))}
.hero h1{margin:10px 0 10px;font-size:clamp(26px,4vw,38px);line-height:1.12;letter-spacing:-.03em}
.hero-lead{color:var(--mu);font-size:15.5px;max-width:680px;margin:0 0 22px}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.grid2{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(310px,1fr))}
.grid3{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
.fb-layout{display:grid;gap:14px;grid-template-columns:minmax(0,1.55fr) minmax(260px,1fr);align-items:start}
@media(max-width:860px){.fb-layout{grid-template-columns:1fr}}
.kpi{background:var(--sf);border:1px solid var(--bd);border-radius:18px;padding:16px}
.kpi .lbl{font-size:11px;font-weight:700;color:var(--mu);text-transform:uppercase;letter-spacing:.06em}
.kpi .val{font-size:28px;font-weight:750;font-variant-numeric:tabular-nums;margin-top:4px;letter-spacing:-.02em}
.feat{background:var(--sf);border:1px solid var(--bd);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:6px}
.feat strong{font-size:14px}.feat span{font-size:12.5px;color:var(--mu)}
.feat-ic{width:34px;height:34px;border-radius:10px;background:var(--ac-bg);color:var(--ac);display:inline-flex;align-items:center;justify-content:center;font-size:15px;font-weight:700;margin-bottom:2px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:10px 18px;border-radius:999px;border:1px solid transparent;background:var(--ac);color:#fff;font-weight:650;font-size:13.5px;cursor:pointer;white-space:nowrap;transition:filter .12s,transform .08s}
.btn:hover{filter:brightness(1.08);text-decoration:none}.btn:active{transform:scale(.98)}
.btn:disabled{opacity:.55;cursor:not-allowed}
.btn.out{background:var(--sf2);border-color:var(--bd2);color:var(--tx)}
.btn.tonal{background:var(--ac-bg);color:var(--ac);border-color:rgba(124,140,255,.26)}
.btn.sm{padding:6px 12px;font-size:12px}
.btn.xs{padding:3px 9px;font-size:11px}
input,textarea,select{width:100%;padding:10px 13px;border-radius:12px;border:1px solid var(--bd);background:var(--sf2);color:var(--tx);font:inherit;outline:none;transition:border-color .12s}
input:focus,textarea:focus,select:focus{border-color:var(--ac)}
textarea{resize:vertical;min-height:96px}
label{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600;color:var(--mu);margin:10px 0 5px}
.chips{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.chip{padding:6px 13px;border-radius:999px;border:1px solid var(--bd);background:var(--sf2);color:var(--mu);font-size:12px;font-weight:600;cursor:pointer;transition:all .12s}
.chip:hover{color:var(--tx);border-color:var(--bd2)}
.chip.active{background:var(--ac-bg);color:var(--ac);border-color:var(--ac)}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid rgba(128,128,128,.12)}.row:last-child{border-bottom:0}
.hp{position:absolute;left:-9999px;opacity:0;width:1px;height:1px}
.sw{position:relative;width:44px;height:24px;border-radius:999px;background:var(--sf3);border:1.5px solid var(--mu);cursor:pointer;flex-shrink:0}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:17px;height:17px;border-radius:50%;background:var(--mu);transition:transform .14s}
.sw.on{background:var(--ac);border-color:var(--ac)}.sw.on::after{transform:translateX(20px);background:#fff}
.mu{color:var(--mu)}.num{font-variant-numeric:tabular-nums}.banner{padding:11px 15px;border-radius:14px;background:var(--ok-bg);color:var(--ok);margin-bottom:12px;font-size:13px;font-weight:500}.banner.err{background:#3b1414;color:#fca5a5}
table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{padding:8px 6px;border-bottom:1px solid var(--bd);text-align:left;vertical-align:top}
.chart-svg{width:100%;height:150px;display:block}
footer{margin-top:26px;padding-top:14px;border-top:1px solid var(--bd);font-size:12px;color:var(--mu);display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}

/* === REAL MODERN CHAT APP SHELL === */
.chat-shell{display:grid;grid-template-columns:236px minmax(0,1fr);background:var(--sf);border:1px solid var(--bd);border-radius:22px;overflow:hidden;height:calc(100vh - 148px);min-height:540px}
.chat-side{background:var(--rail);border-right:1px solid var(--bd);display:flex;flex-direction:column;padding:12px;gap:6px;overflow-y:auto}
.side-lbl{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--mu);padding:6px 10px 2px}
.room-btn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:9px 11px;border-radius:12px;border:1px solid transparent;background:transparent;color:var(--mu);cursor:pointer;text-align:left;font:inherit;transition:all .12s}
.room-btn strong{font-size:13.5px;color:var(--tx)}
.room-btn span{font-size:11.5px;color:var(--mu);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.room-btn:hover{background:var(--sf2)}
.room-btn.active{background:var(--ac-bg);border-color:rgba(124,140,255,.28)}
.room-btn.active strong{color:var(--ac)}
.side-id{margin-top:auto;padding:10px;border-radius:14px;background:var(--sf);border:1px solid var(--bd);display:flex;flex-direction:column;gap:6px}
.chat-main{display:flex;flex-direction:column;min-width:0;min-height:0}
.chat-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid var(--bd);background:var(--sf)}
.chat-pin{display:none;align-items:center;gap:8px;padding:7px 16px;background:var(--ac-bg);border-bottom:1px solid var(--bd);font-size:12px;color:var(--ac-tx)}
.chat-feed{flex:1;overflow-y:auto;padding:16px 18px;display:flex;flex-direction:column;gap:6px;scroll-behavior:smooth}
.msg-row{display:flex;align-items:flex-end;gap:10px;max-width:86%}
.msg-row.grouped{margin-top:-2px}
.msg-row.me{align-self:flex-end;flex-direction:row-reverse}
.av{width:34px;height:34px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:750;color:#fff;user-select:none}
.av.spacer{visibility:hidden}
.bubble-wrap{display:flex;flex-direction:column;min-width:0;max-width:100%}
.msg-row.me .bubble-wrap{align-items:flex-end}
.msg-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;margin:0 4px 3px}
.msg-meta strong{font-size:12.5px;color:var(--tx)}
.bubble{background:var(--sf2);border:1px solid var(--bd);border-radius:16px 16px 16px 5px;padding:9px 13px;position:relative;min-width:72px}
.msg-row.me .bubble{background:var(--me);border-color:var(--me-bd);border-radius:16px 16px 5px 16px}
.msg-row.creator .bubble{border-left:3px solid var(--ok)}
.msg-row.pinned .bubble{border-left:3px solid var(--ac)}
.bubble-body{white-space:pre-wrap;word-break:break-word;font-size:13.8px;line-height:1.45}
.quote-box{border-left:2.5px solid var(--ac);background:rgba(124,140,255,.09);padding:5px 9px;border-radius:8px;margin-bottom:6px;font-size:11.5px;color:var(--mu);max-width:440px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.deck-box{margin-top:8px;padding:9px 12px;border-radius:12px;background:var(--sf3);border:1px solid var(--bd);display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px}
.b-acts{display:flex;gap:5px;margin:4px 4px 0;opacity:.85}
.b-act{padding:2px 8px;border-radius:999px;border:1px solid var(--bd);background:var(--sf2);color:var(--mu);font-size:11px;font-weight:600;cursor:pointer}
.b-act:hover{color:var(--tx);border-color:var(--ac)}
.composer{border-top:1px solid var(--bd);background:var(--rail);padding:10px 14px;display:flex;flex-direction:column;gap:7px}
.comp-row{display:flex;align-items:flex-end;gap:8px}
.comp-row textarea{min-height:42px;max-height:140px;padding:10px 13px;border-radius:16px;background:var(--sf2);resize:none;line-height:1.4}
.comp-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--mu)}
.id-bar{display:none;gap:8px;padding:8px 10px;border-radius:12px;background:var(--sf);border:1px solid var(--bd)}
.id-bar.open{display:grid;grid-template-columns:1fr 1fr auto;align-items:end}
@media(max-width:780px){
  .wrap.chat-wrap{padding:10px 10px 10px}
  .chat-shell{grid-template-columns:1fr;height:calc(100vh - 118px)}
  .chat-side{flex-direction:row;border-right:0;border-bottom:1px solid var(--bd);padding:8px;overflow-x:auto;overflow-y:hidden;gap:6px}
  .side-lbl,.side-id,.room-btn span{display:none}
  .room-btn{width:auto;white-space:nowrap;padding:6px 12px}
  .msg-row{max-width:94%}
  .id-bar.open{grid-template-columns:1fr}
}
`;

const FAVICON_DATA_URI = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' fill='none'%3E%3Crect width='100' height='100' rx='24' fill='%23111322'/%3E%3Cpath d='M 21 76 A 29 32 0 0 1 79 76' stroke='%23818CF8' stroke-width='13' stroke-linecap='round'/%3E%3Cpath d='M 21 48 A 21 21 0 1 1 36 67' stroke='%23111322' stroke-width='20' stroke-linecap='round'/%3E%3Cpath d='M 21 48 A 21 21 0 1 1 36 67' stroke='%23FFFFFF' stroke-width='13' stroke-linecap='round'/%3E%3C/svg%3E`;

export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="24" fill="#111322"/><path d="M 21 76 A 29 32 0 0 1 79 76" stroke="#818CF8" stroke-width="13" stroke-linecap="round"/><path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#111322" stroke-width="20" stroke-linecap="round"/><path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#FFFFFF" stroke-width="13" stroke-linecap="round"/></svg>`;

const LOGO_SVG = `<img src="/favicon.svg" width="28" height="28" alt="BridgerDroid logo" style="display:block;border-radius:8px"/>`;

function pageShell(
  active: string,
  title: string,
  bodyHtml: string,
  scriptJs: string,
  siteName = "BridgerBase",
  nonce = "",
  wrapClass = "wrap"
): string {
  const navItem = (href: string, key: string, label: string) =>
    `<a class="nav-a${active === key ? " active" : ""}" href="${href}">${escapeHtml(label)}</a>`;
  const nonceAttr = nonce ? ` nonce="${escapeHtml(nonce)}"` : "";
  const footerHtml =
    active === "chat"
      ? ""
      : `<footer><span>BridgerDroid · Built by Shreyansh Mishra · MIT Open Source</span><span><a href="https://github.com/SenseGamein1/BridgerDroid" target="_blank" rel="noopener noreferrer">GitHub</a> · <a href="https://github.com/SenseGamein1/BridgerDroid/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">Privacy</a> · <a href="https://github.com/SenseGamein1/BridgerDroid/releases/latest" target="_blank" rel="noopener noreferrer">Releases</a> · <a href="/admin">Admin</a></span></footer>`;
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — ${escapeHtml(siteName)}</title><meta name="theme-color" content="#0A0C12"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}"><style>${SHARED_CSS}</style></head><body><div class="${wrapClass}">
<header>
  <a class="brand" href="/">${LOGO_SVG}<span>${escapeHtml(siteName)}</span><small>Official Hub</small></a>
  <nav>
    ${navItem("/", "home", "Home")}
    ${navItem("/chat", "chat", "Chat")}
    ${navItem("/feedback", "feedback", "Feedback & Roadmap")}
    <button class="chip" id="themeBtn" type="button" title="Toggle Dark/Light">Theme</button>
  </nav>
</header>
${bodyHtml}
${footerHtml}
</div>
<script${nonceAttr}>
(function(){
  const saved = localStorage.getItem('bridgerbase_theme') || localStorage.getItem('bb_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  document.getElementById('themeBtn')?.addEventListener('click', ()=>{
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('bridgerbase_theme', next);
  });
  const day = new Date().toISOString().slice(0,10);
  const k = 'bb_v_' + ${JSON.stringify(active)};
  const uniq = sessionStorage.getItem(k) !== day ? 1 : 0;
  sessionStorage.setItem(k, day);
  fetch('/v1/visit', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({page:${JSON.stringify(active)},unique:uniq})}).catch(()=>{});
})();
async function solvePow(challenge){
  const enc = new TextEncoder();
  for(let i=0;i<50000;i++){
    const s = String(i);
    const b = await crypto.subtle.digest('SHA-256', enc.encode(challenge + ':' + s));
    const v = new Uint8Array(b);
    if(v[0]===0 && (v[1]>>4)===0) return s;
  }
  return '0';
}
function getToken(){
  let t = localStorage.getItem('bb_tok');
  if(!t){ const a = new Uint8Array(16); crypto.getRandomValues(a); t = [...a].map(x=>x.toString(16).padStart(2,'0')).join(''); localStorage.setItem('bb_tok', t); }
  return t;
}
function el(tag, cls, txt){ const e = document.createElement(tag); if(cls) e.className = cls; if(txt !== undefined) e.textContent = txt; return e; }
${scriptJs}
</script></body></html>`;
}

export function renderHomePage(
  siteName: string,
  latestVer: string,
  exeUrl: string,
  apkUrl: string,
  repo: string,
  nonce = "",
  totalDownloads = 0,
  stars = 0,
  origin = "https://bridgerbase.sensegamein.workers.dev"
): string {
  const ver = escapeHtml(`v${latestVer}`);
  const safeExe = escapeHtml(exeUrl);
  const safeApk = escapeHtml(apkUrl);
  const safeRepo = escapeHtml(repo);
  const safeOrigin = escapeHtml(origin);
  const safeSite = escapeHtml(siteName);
  const nonceAttr = nonce ? ` nonce="${escapeHtml(nonce)}"` : "";
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BridgerDroid — Zero-Bloat Windows 11 ↔ Android Continuity</title>
  <meta name="description" content="Open-source, 100% local-first Windows 11 to Android continuity suite. 26.7 MB idle RAM, zero-button clipboard, native Gallery, AMOLED Desk Stand, PC Dock, Virtual Cam &amp; Mic." />
  <meta name="theme-color" content="#0B0D14" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
  <meta property="og:title" content="BridgerDroid — Windows 11 ↔ Android, without the bloat." />
  <meta property="og:description" content="Open-source ~27 MB RAM replacement for Microsoft Phone Link. USB + Ethernet, zero-button clipboard, native Gallery, AMOLED Desk Stand &amp; ShareDrop." />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${safeOrigin}" />
  <style${nonceAttr}>
    :root{--bg:#0A0C12;--surface:#12151F;--surface-2:#171B28;--surface-hover:#1D2233;--border:rgba(255,255,255,.08);--border-strong:rgba(129,140,248,.35);--text:#F3F5FA;--muted:#9AA3B8;--accent:#818CF8;--accent-strong:#6366F1;--accent-soft:rgba(129,140,248,.14);--green:#34D399;--green-soft:rgba(52,211,153,.14);--radius-lg:22px;--radius-md:16px;--radius-pill:999px}
    [data-theme="light"]{--bg:#F5F7FC;--surface:#FFFFFF;--surface-2:#EEF1F9;--surface-hover:#E6EBF7;--border:rgba(15,23,42,.09);--border-strong:rgba(99,102,241,.38);--text:#0F172A;--muted:#4B5568;--accent:#4F46E5;--accent-strong:#4338CA;--accent-soft:rgba(79,70,229,.1);--green:#059669;--green-soft:rgba(5,150,105,.12)}
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:"Inter","Segoe UI Variable",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);line-height:1.55;-webkit-font-smoothing:antialiased}
    .wrap{max-width:1080px;margin:0 auto;padding:20px 20px 56px}
    .nav{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);margin-bottom:24px;position:sticky;top:12px;z-index:40}
    .brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--text);font-weight:700;font-size:1rem;letter-spacing:-.01em}
    .brand-tag{font-size:.72rem;font-weight:600;color:var(--muted);background:var(--surface-2);border:1px solid var(--border);padding:3px 9px;border-radius:var(--radius-pill)}
    .nav-links{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .nav-link,.theme-btn{text-decoration:none;color:var(--muted);font-size:.86rem;font-weight:600;padding:7px 14px;border-radius:var(--radius-pill);border:1px solid transparent;background:transparent;cursor:pointer;transition:background 150ms ease,color 150ms ease,border-color 150ms ease}
    .nav-link:hover,.theme-btn:hover{background:var(--surface-2);color:var(--text)}
    .nav-link.active{background:var(--accent-soft);color:var(--accent);border-color:var(--border-strong)}
    .theme-btn{border-color:var(--border);background:var(--surface-2);color:var(--text)}
    .hero{position:relative;overflow:hidden;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);padding:40px 36px 36px;margin-bottom:20px}
    .hero::before{content:"";position:absolute;inset:0 0 auto 0;height:3px;background:linear-gradient(90deg,#6366F1,#818CF8,#34D399)}
    .pills{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px}
    .pill{display:inline-flex;align-items:center;gap:6px;font-size:.78rem;font-weight:600;padding:5px 12px;border-radius:var(--radius-pill);border:1px solid var(--border);background:var(--surface-2);color:var(--muted)}
    .pill.live{background:var(--green-soft);color:var(--green);border-color:rgba(52,211,153,.28)}
    .pill.accent{background:var(--accent-soft);color:var(--accent);border-color:var(--border-strong)}
    .dot{width:7px;height:7px;border-radius:50%;background:currentColor}
    h1{font-size:clamp(2rem,4.4vw,3.1rem);font-weight:800;letter-spacing:-.03em;line-height:1.1;margin-bottom:14px;max-width:18ch}
    .hero-sub{font-size:1.03rem;color:var(--muted);max-width:64ch;margin-bottom:26px}
    .cta-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
    .btn{display:inline-flex;align-items:center;gap:8px;text-decoration:none;font-weight:600;font-size:.9rem;padding:11px 20px;border-radius:var(--radius-pill);border:1px solid var(--border);background:var(--surface-2);color:var(--text);transition:transform 120ms ease,background 150ms ease,border-color 150ms ease}
    .btn:hover{background:var(--surface-hover);border-color:var(--border-strong);transform:translateY(-1px)}
    .btn.primary{background:var(--accent);color:#0B0D14;border-color:transparent;font-weight:700}
    .btn.primary:hover{background:#939DFB;color:#0B0D14}
    .btn.secondary{background:var(--accent-soft);color:var(--accent);border-color:var(--border-strong)}
    .sha-note{margin-top:14px;font-size:.78rem;color:var(--muted)}
    .sha-note a{color:var(--accent);text-decoration:none}.sha-note a:hover{text-decoration:underline}
    .kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:20px}
    .kpi{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);padding:18px 20px}
    .kpi-label{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:6px}
    .kpi-val{font-size:1.75rem;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.15}
    .kpi-val a{color:var(--accent);text-decoration:none;font-size:1.35rem}.kpi-val a:hover{text-decoration:underline}
    .kpi-sub{font-size:.78rem;color:var(--muted);margin-top:4px}
    .sec-head{display:flex;align-items:baseline;justify-content:space-between;margin:28px 2px 12px}
    .sec-head h2{font-size:1.15rem;font-weight:700;letter-spacing:-.015em}
    .sec-head span{font-size:.82rem;color:var(--muted)}
    .feat-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:20px}
    .card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);padding:20px;transition:border-color 150ms ease}
    .card:hover{border-color:var(--border-strong)}
    .icon-box{width:36px;height:36px;border-radius:10px;background:var(--accent-soft);color:var(--accent);display:inline-flex;align-items:center;justify-content:center;margin-bottom:12px}
    .card h3{font-size:.98rem;font-weight:700;margin-bottom:6px}
    .card p{font-size:.86rem;color:var(--muted)}
    .steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:20px}
    .step-num{display:inline-flex;width:24px;height:24px;border-radius:50%;background:var(--accent-soft);color:var(--accent);font-size:.78rem;font-weight:800;align-items:center;justify-content:center;margin-right:8px}
    .split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:28px}
    .split .card{display:flex;flex-direction:column;justify-content:space-between;gap:16px;padding:24px}
    .footer{border-top:1px solid var(--border);padding-top:18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;font-size:.82rem;color:var(--muted)}
    .footer-links{display:flex;gap:16px}
    .footer-links a{color:var(--muted);text-decoration:none;font-weight:500}.footer-links a:hover{color:var(--accent)}
    @media(max-width:900px){.kpi-grid,.feat-grid,.steps{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:640px){.hero{padding:26px 20px}.feat-grid,.steps,.split{grid-template-columns:1fr}.brand-tag{display:none}}
  </style>
</head>
<body>
  <div class="wrap">
    <header class="nav">
      <a class="brand" href="/">
        <img src="/favicon.svg" width="28" height="28" alt="BridgerDroid logo" style="border-radius:8px" />
        <span>${safeSite}</span>
        <span class="brand-tag">Official Hub</span>
      </a>
      <nav class="nav-links" aria-label="Primary">
        <a class="nav-link active" href="/">Home</a>
        <a class="nav-link" href="/chat">Chat</a>
        <a class="nav-link" href="/feedback">Feedback &amp; Roadmap</a>
        <button class="theme-btn" id="themeToggle" type="button" aria-label="Toggle theme">Theme</button>
      </nav>
    </header>
    <main>
      <section class="hero">
        <div class="pills">
          <span class="pill live"><span class="dot"></span>Latest · ${ver}</span>
          <span class="pill accent">MIT Open Source · 100% Local</span>
          <span class="pill">Zero IP Tracking</span>
        </div>
        <h1>Windows 11 ↔ Android, without the bloat.</h1>
        <p class="hero-sub">The fast, local-first open-source successor to Microsoft Phone Link — built in Rust, Tauri v2, and Kotlin Material 3. Download verified builds, share <code>.bdeck</code> presets, or report bugs straight to the creator.</p>
        <div class="cta-row">
          <a class="btn primary" href="${safeExe}" rel="noopener noreferrer">Download Windows (.exe)</a>
          <a class="btn secondary" href="${safeApk}" rel="noopener noreferrer">Download Android (.apk)</a>
          <a class="btn" href="/chat">Open Community Chat →</a>
          <a class="btn" href="https://github.com/${safeRepo}/blob/main/obtainium.json" target="_blank" rel="noopener noreferrer">Obtainium</a>
          <a class="btn" href="https://github.com/${safeRepo}" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
        <p class="sha-note">Windows 11 + Android 8.0–16 · TLS 1.3 pinned pairing · Verify checksums in <a href="https://github.com/${safeRepo}/releases/latest" target="_blank" rel="noopener noreferrer">SHA256SUMS.txt</a></p>
      </section>
      <section class="kpi-grid" aria-label="Live project stats">
        <div class="kpi"><div class="kpi-label">Real Downloads</div><div class="kpi-val" id="statDl">${totalDownloads}</div><div class="kpi-sub">Verified .exe + .apk binaries</div></div>
        <div class="kpi"><div class="kpi-label">GitHub Stars</div><div class="kpi-val" id="statStars">${stars}</div><div class="kpi-sub">MIT open-source repo</div></div>
        <div class="kpi"><div class="kpi-label">Idle Tray Footprint</div><div class="kpi-val">26.7 MB</div><div class="kpi-sub">7.9 MB priv · 0 idle WebView2</div></div>
        <div class="kpi"><div class="kpi-label">Community Hub</div><div class="kpi-val"><a href="/chat">Join Chat →</a></div><div class="kpi-sub">4 live rooms · zero accounts</div></div>
      </section>
      <div class="sec-head"><h2>Everything Phone Link forgot — in a fraction of the RAM</h2><span>Modular &amp; lazy-loaded</span></div>
      <section class="feat-grid">
        <article class="card"><div class="icon-box" aria-hidden="true">⇄</div><h3>USB (&lt;8 ms) + Ethernet LAN</h3><p>Mutual TLS 1.3 with pinned ECDSA P-256 and 3-lane QoS priority. Works on Ethernet-only PCs with zero Wi-Fi card required.</p></article>
        <article class="card"><div class="icon-box" aria-hidden="true">⌘</div><h3>Zero-Button Auto Clipboard &amp; OTP</h3><p>Two-way Phone ↔ PC text &amp; image sync, Paste Stack, and local OTP detection with 1-key Ctrl+Shift+V auto-type.</p></article>
        <article class="card"><div class="icon-box" aria-hidden="true">🛡</div><h3>Ultra-Private Notifications</h3><p>Mirrors all apps (incl. System &amp; Termux) with strict single-alert dedupe, stealth logo-off mode, and OBS/Zoom Auto-Shield.</p></article>
        <article class="card"><div class="icon-box" aria-hidden="true">◫</div><h3>AMOLED Desk Stand &amp; PC Dock</h3><p>Immersive landscape clock, live CPU/RAM sparklines, physical per-app Windows volume faders, and shareable .bdeck layouts.</p></article>
        <article class="card"><div class="icon-box" aria-hidden="true">◎</div><h3>Virtual Cam, RNNoise Mic &amp; Mirroring</h3><p>1×–5× zoom Windows Virtual Camera, denoised Phone Mic, 1-tap Wireless Headset Mode, and WebCodecs Screen Mirroring w/ PiP.</p></article>
        <article class="card"><div class="icon-box" aria-hidden="true">↗</div><h3>Native Gallery &amp; Web ShareDrop</h3><p>Browse 6,000+ MediaStore photos with Windows OCR &amp; drag-out, plus a zero-install QR LAN portal for iPhone, iPad &amp; Mac.</p></article>
      </section>
      <div class="sec-head"><h2>Up and running in 30 seconds</h2><span>No cloud account required</span></div>
      <section class="steps">
        <div class="card"><h3><span class="step-num">1</span>Install Both Apps</h3><p>Run the Windows installer (auto-sets Private LAN firewall rules) and install the signed Android APK.</p></div>
        <div class="card"><h3><span class="step-num">2</span>Scan QR or Plug USB</h3><p>Pair in 5 seconds via a 6-digit single-use PIN over your router or plug in USB for instant ADB tunneling.</p></div>
        <div class="card"><h3><span class="step-num">3</span>Toggle What You Need</h3><p>Enable only the modules you want — disabled features stay completely unloaded from RAM.</p></div>
      </section>
      <section class="split">
        <div class="card"><div><h3>Community Chat Rooms</h3><p>Pick a nickname and jump straight into <strong>#general</strong>, <strong>#help-and-setup</strong>, <strong>#deck-sharing</strong>, or <strong>#feature-ideas</strong> — with replies, avatars &amp; 1-click <code>.bdeck</code> cards.</p></div><div><a class="btn secondary" href="/chat">Enter Chat →</a></div></div>
        <div class="card"><div><h3>Bugs, Crashes &amp; Public Roadmap</h3><p>Hit an issue on your phone or want a feature? Paste a redacted crash log or suggestion — instant push alert goes straight to the maintainer with zero tracking cookies.</p></div><div><a class="btn" href="/feedback">Submit Report →</a></div></div>
      </section>
    </main>
    <footer class="footer">
      <span>BridgerDroid · Built by Shreyansh Mishra · MIT Open Source</span>
      <div class="footer-links">
        <a href="https://github.com/${safeRepo}" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="https://github.com/${safeRepo}/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">Privacy</a>
        <a href="https://github.com/${safeRepo}/releases/latest" target="_blank" rel="noopener noreferrer">Releases</a>
        <a href="/admin">Admin</a>
      </div>
    </footer>
  </div>
  <script${nonceAttr}>
    (function(){
      var key = "bridgerbase_theme";
      var root = document.documentElement;
      var saved = localStorage.getItem(key) || localStorage.getItem("bb_theme");
      if (saved === "light" || saved === "dark") root.setAttribute("data-theme", saved);
      var btn = document.getElementById("themeToggle");
      if (btn) {
        btn.addEventListener("click", function(){
          var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
          root.setAttribute("data-theme", next);
          localStorage.setItem(key, next);
        });
      }
      var day = new Date().toISOString().slice(0,10);
      var k = "bb_v_home";
      var uniq = sessionStorage.getItem(k) !== day ? 1 : 0;
      sessionStorage.setItem(k, day);
      fetch("/v1/visit", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({page:"home",unique:uniq})}).catch(function(){});
    })();
  </script>
</body>
</html>`;
}

export function renderChatPage(siteName: string, nonce = ""): string {
  const body = `
<div class="chat-shell">
  <aside class="chat-side">
    <div class="side-lbl">Rooms</div>
    <div id="roomBar" style="display:flex;flex-direction:inherit;gap:4px">
      <button class="room-btn active" data-room="general" data-desc="Say hi, share setups & Windows/Android tips"><strong>#general</strong><span>Say hi &amp; share setups</span></button>
      <button class="room-btn" data-room="help-and-setup" data-desc="USB ADB, firewall, clipboard, One UI battery & audio help"><strong>#help-and-setup</strong><span>Setup &amp; troubleshooting</span></button>
      <button class="room-btn" data-room="deck-sharing" data-desc="Share custom .bdeck JSON presets with 1-click Copy cards"><strong>#deck-sharing</strong><span>Share .bdeck presets</span></button>
      <button class="room-btn" data-room="feature-ideas" data-desc="Brainstorm features & upvote community favorites"><strong>#feature-ideas</strong><span>Suggest &amp; upvote ideas</span></button>
    </div>
    <div class="side-id">
      <div class="side-lbl" style="padding:0">Chatting as</div>
      <div id="sideWho" style="font-weight:700;font-size:13px">Guest</div>
      <div id="sideDev" class="mu" style="font-size:11.5px">No device tag</div>
      <button class="btn out xs" id="editIdBtn" type="button">Edit Nickname</button>
    </div>
  </aside>

  <section class="chat-main">
    <div class="chat-head">
      <div style="min-width:0">
        <div style="font-weight:750;font-size:15.5px" id="roomTitle">#general</div>
        <div class="mu" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" id="roomDesc">Say hi, share setups &amp; Windows/Android tips</div>
      </div>
      <div class="chips" style="flex-shrink:0">
        <button class="chip" id="mobIdBtn" type="button" style="display:none">ID</button>
        <span class="pill ok" id="pollPill"><span class="dot"></span>Live · 5s</span>
      </div>
    </div>
    <div class="chat-pin" id="pinBanner"></div>
    <div class="chat-feed" id="feed"></div>

    <div class="composer">
      <div id="replyBar" class="chips" style="display:none"></div>
      <div id="chatErr" class="banner err" style="display:none;margin:0;padding:8px 12px;font-size:12px"></div>
      <div class="id-bar" id="idBar">
        <div><label style="margin:0 0 4px">Nickname (max 36)</label><input id="nick" maxlength="36" placeholder="Your nickname"></div>
        <div><label style="margin:0 0 4px">Device Tag (max 48)</label><input id="dtag" maxlength="48" placeholder="Galaxy S23 · Win11"></div>
        <button class="btn sm tonal" id="saveIdBtn" type="button">Save</button>
      </div>
      <input class="hp" id="hpSite" tabindex="-1" autocomplete="off" placeholder="Leave blank">
      <div class="comp-row">
        <textarea id="msgText" maxlength="2000" rows="1" placeholder="Message #general... (Enter to send, Shift+Enter for new line)"></textarea>
        <button class="btn" id="sendBtn" type="button" style="height:42px;padding:0 20px">Send</button>
      </div>
      <div class="comp-foot">
        <span>Anti-spam PoW active · Max 1 msg / 5s · No account required</span>
        <span class="num" id="chatCount">0 / 2000</span>
      </div>
    </div>
  </section>
</div>`;
  const js = `
let room = 'general', sinceId = 0, replyTo = null, replyPreview = '', timer = null;
const byId = new Map();
const feed = document.getElementById('feed');
const msgEl = document.getElementById('msgText');
const nickEl = document.getElementById('nick'), dtagEl = document.getElementById('dtag');
const idBar = document.getElementById('idBar');
const AV_COLORS = ['#5b6ef5','#10b981','#f59e0b','#ec4899','#8b5cf6','#06b6d4','#ef4444','#14b8a6'];

function avColor(name){ let h=0; for(let i=0;i<name.length;i++) h=(h*31+name.charCodeAt(i))>>>0; return AV_COLORS[h % AV_COLORS.length]; }
function initials(name){ const p=String(name||'?').trim().split(/\\s+/); return ((p[0]?.[0]||'')+(p[1]?.[0]||'')).toUpperCase() || '?'; }
function syncIdUi(){
  const n = localStorage.getItem('bb_nick') || '';
  const d = localStorage.getItem('bb_dtag') || '';
  nickEl.value = n; dtagEl.value = d;
  document.getElementById('sideWho').textContent = n || 'Pick nickname';
  document.getElementById('sideDev').textContent = d || 'Optional device tag';
  if(!n) idBar.classList.add('open');
}
syncIdUi();
if(window.innerWidth <= 780) document.getElementById('mobIdBtn').style.display = 'inline-flex';
document.getElementById('editIdBtn').onclick = ()=>idBar.classList.toggle('open');
document.getElementById('mobIdBtn').onclick = ()=>idBar.classList.toggle('open');
document.getElementById('saveIdBtn').onclick = ()=>{
  const n = nickEl.value.trim(); if(!n){ showErr('Enter a nickname first.'); return; }
  localStorage.setItem('bb_nick', n.slice(0,36));
  localStorage.setItem('bb_dtag', dtagEl.value.trim().slice(0,48));
  idBar.classList.remove('open'); syncIdUi(); showErr('');
};
function showErr(t){ const b = document.getElementById('chatErr'); b.textContent = t; b.style.display = t ? 'block' : 'none'; }
function updateCount(){ document.getElementById('chatCount').textContent = msgEl.value.length + ' / 2000'; }
msgEl.addEventListener('input', ()=>{
  updateCount();
  msgEl.style.height = '42px';
  msgEl.style.height = Math.min(140, msgEl.scrollHeight) + 'px';
});
msgEl.addEventListener('keydown', (e)=>{
  if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); document.getElementById('sendBtn').click(); }
});

let lastSender = null, lastTs = 0;
function renderMessage(m){
  byId.set(m.id, m);
  const myNick = (localStorage.getItem('bb_nick') || '').trim().toLowerCase();
  const isMe = !m.is_creator && myNick && String(m.nickname||'').trim().toLowerCase() === myNick;
  const grouped = lastSender === (m.nickname + '|' + (m.is_creator?1:0)) && (m.created_at - lastTs) < 300 && !m.reply_to_id && !m.is_pinned;
  lastSender = m.nickname + '|' + (m.is_creator?1:0);
  lastTs = m.created_at;

  const row = el('div', 'msg-row' + (isMe ? ' me' : '') + (grouped ? ' grouped' : '') + (m.is_pinned ? ' pinned' : '') + (m.is_creator ? ' creator' : ''));
  row.dataset.id = String(m.id);

  const av = el('div', 'av' + (grouped ? ' spacer' : ''), initials(m.nickname));
  av.style.background = m.is_creator ? '#059669' : avColor(m.nickname||'User');
  row.appendChild(av);

  const wrap = el('div', 'bubble-wrap');
  if(!grouped){
    const meta = el('div', 'msg-meta');
    meta.appendChild(el('strong', '', m.nickname));
    if(m.is_creator) meta.appendChild(el('span', 'pill ok', 'Creator'));
    if(m.is_pinned) meta.appendChild(el('span', 'pill ac', 'Pinned'));
    if(m.device_tag) meta.appendChild(el('span', 'pill', m.device_tag));
    meta.appendChild(el('span', 'mu num', new Date(m.created_at*1000).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})));
    wrap.appendChild(meta);
  }

  const bubble = el('div', 'bubble');
  if(m.reply_to_id){
    const parent = byId.get(m.reply_to_id);
    const qText = parent ? (parent.nickname + ': ' + parent.body.slice(0,90)) : ('Replying to #' + m.reply_to_id);
    bubble.appendChild(el('div', 'quote-box', qText));
  }
  bubble.appendChild(el('div', 'bubble-body', m.body));

  if(room === 'deck-sharing' && m.body.trim().startsWith('{') && m.body.includes('"pages"')){
    try {
      const parsed = JSON.parse(m.body);
      if(Array.isArray(parsed.pages)){
        const card = el('div', 'deck-box');
        card.appendChild(el('span', '', 'Community .bdeck · ' + parsed.pages.length + ' page(s)'));
        const cp = el('button', 'btn sm tonal', 'Copy .bdeck');
        cp.type = 'button';
        cp.onclick = ()=>{ navigator.clipboard?.writeText(m.body); cp.textContent = 'Copied!'; };
        card.appendChild(cp);
        bubble.appendChild(card);
      }
    } catch(_){}
  }
  wrap.appendChild(bubble);

  const acts = el('div', 'b-acts');
  const up = el('button', 'b-act num', '▲ ' + (m.upvotes || 0));
  up.type = 'button';
  up.onclick = async ()=>{
    const r = await fetch('/v1/chat/upvote', {method:'POST',headers:{'Content-Type':'application/json','X-Session-Token':getToken()},body:JSON.stringify({id:m.id})});
    if(r.ok){ const d = await r.json(); up.textContent = '▲ ' + d.upvotes; }
  };
  const rp = el('button', 'b-act', 'Reply');
  rp.type = 'button';
  rp.onclick = ()=>{
    replyTo = m.id;
    replyPreview = m.nickname + ': ' + m.body.slice(0,70);
    const rb = document.getElementById('replyBar');
    rb.replaceChildren(el('span', 'pill ac', 'Replying to ' + replyPreview));
    const cx = el('button', 'chip', 'Cancel'); cx.type='button'; cx.onclick = ()=>{ replyTo = null; rb.style.display = 'none'; };
    rb.appendChild(cx); rb.style.display = 'flex';
    msgEl.focus();
  };
  acts.appendChild(up); acts.appendChild(rp);
  wrap.appendChild(acts);
  row.appendChild(wrap);
  return row;
}

async function poll(reset){
  if(reset){ sinceId = 0; byId.clear(); lastSender = null; lastTs = 0; feed.replaceChildren(); }
  try {
    const r = await fetch('/v1/chat?room=' + encodeURIComponent(room) + '&since_id=' + sinceId);
    if(!r.ok) return;
    const d = await r.json();
    const nearBottom = (feed.scrollHeight - feed.scrollTop - feed.clientHeight) < 120;
    if(reset && d.messages.length === 0){
      const empty = el('div', 'mu'); empty.style.margin='auto'; empty.style.textAlign='center';
      empty.appendChild(el('strong','','Welcome to #' + room));
      empty.appendChild(el('div','','No messages yet — break the ice!'));
      feed.appendChild(empty);
      document.getElementById('pinBanner').style.display = 'none';
      return;
    }
    if(reset){
      const pinned = d.messages.find(x=>x.is_pinned);
      const pb = document.getElementById('pinBanner');
      if(pinned){ pb.replaceChildren(el('strong','','Pinned: '), el('span','',pinned.body.slice(0,140))); pb.style.display='flex'; }
      else pb.style.display='none';
    }
    for(const m of d.messages){
      if(m.id > sinceId) sinceId = m.id;
      if(feed.querySelector('[data-id="'+m.id+'"]')) continue;
      if(reset && feed.firstElementChild?.classList.contains('mu')) feed.replaceChildren();
      feed.appendChild(renderMessage(m));
    }
    if(d.messages.length > 0 && (reset || nearBottom)) feed.scrollTop = feed.scrollHeight;
  } catch(_){}
}

document.querySelectorAll('#roomBar .room-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('#roomBar .room-btn').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    room = btn.dataset.room;
    document.getElementById('roomTitle').textContent = '#' + room;
    document.getElementById('roomDesc').textContent = btn.dataset.desc || '';
    msgEl.placeholder = 'Message #' + room + '... (Enter to send, Shift+Enter for new line)';
    poll(true);
  });
});

document.getElementById('sendBtn').addEventListener('click', async ()=>{
  showErr('');
  const nick = (nickEl.value || localStorage.getItem('bb_nick') || '').trim();
  const msg = msgEl.value.trim();
  if(!nick){ idBar.classList.add('open'); nickEl.focus(); showErr('Pick a nickname first to start chatting.'); return; }
  if(!msg){ return; }
  localStorage.setItem('bb_nick', nick.slice(0,36));
  localStorage.setItem('bb_dtag', dtagEl.value.trim().slice(0,48));
  syncIdUi();
  idBar.classList.remove('open');
  const btn = document.getElementById('sendBtn'); btn.disabled = true; btn.textContent = '...';
  try {
    const ch = String(Math.floor(Date.now()/10000));
    const nonce = await solvePow(ch);
    const r = await fetch('/v1/chat', {
      method:'POST',
      headers:{'Content-Type':'application/json','X-Session-Token':getToken()},
      body: JSON.stringify({room, nickname:nick.slice(0,36), device_tag:dtagEl.value.trim().slice(0,48), body:msg, reply_to_id:replyTo, hp:document.getElementById('hpSite').value, pow_c:ch, pow_n:nonce})
    });
    const d = await r.json();
    if(!r.ok){ showErr(d.error || 'Failed to send'); }
    else {
      msgEl.value = ''; msgEl.style.height='42px'; updateCount();
      replyTo = null; document.getElementById('replyBar').style.display = 'none';
      if(feed.firstElementChild?.classList.contains('mu')) feed.replaceChildren();
      await poll(false); feed.scrollTop = feed.scrollHeight;
    }
  } catch(_){ showErr('Network error — please retry.'); }
  btn.disabled = false; btn.textContent = 'Send';
});

function startTimer(){ if(timer) clearInterval(timer); timer = setInterval(()=>{ if(!document.hidden) poll(false); }, 5000); }
document.addEventListener('visibilitychange', ()=>{ document.getElementById('pollPill').lastChild.textContent = document.hidden ? 'Paused' : 'Live · 5s'; });
poll(true); startTimer();
`;
  return pageShell("chat", "Community Chat", body, js, siteName, nonce, "wrap chat-wrap");
}

export function renderFeedbackPage(siteName: string, nonce = ""): string {
  const body = `
<div class="fb-layout">
  <div class="card">
    <div class="chips" style="margin-bottom:6px"><span class="pill ac">Direct Maintainer Inbox</span><span class="pill ok">Up to 12,000 chars + 20,000 log</span></div>
    <h2 style="margin:6px 0 4px">Feedback, Bugs &amp; Crash Reports</h2>
    <p class="mu" style="margin:0 0 12px;font-size:13px">Describe issues thoroughly — never paste passwords, phone numbers, or real chats.</p>
    <div id="fbOk" class="banner" style="display:none"></div>
    <div id="fbErr" class="banner err" style="display:none"></div>
    <label>Category</label>
    <div class="chips" id="catBar">
      <button type="button" class="chip active" data-cat="crash">Crash Report</button>
      <button type="button" class="chip" data-cat="bug">Bug</button>
      <button type="button" class="chip" data-cat="feature">Feature Request</button>
      <button type="button" class="chip" data-cat="help">Question / Help</button>
      <button type="button" class="chip" data-cat="praise">Praise</button>
    </div>
    <input class="hp" id="hpFb" tabindex="-1" autocomplete="off">
    <label><span>Description</span><span class="num mu" id="msgCount">0 / 12000</span></label>
    <textarea id="fbMsg" maxlength="12000" style="min-height:160px" placeholder="Steps to reproduce, what you expected, screenshots/links, or detailed feature ideas..."></textarea>
    <div class="grid2">
      <div><label>Phone Model &amp; Android Version (optional)</label><input id="fbPhone" maxlength="100" placeholder="Galaxy F42 5G · Android 13"></div>
      <div><label>Windows Version (optional)</label><input id="fbWin" maxlength="80" placeholder="Windows 11 24H2"></div>
    </div>
    <label>Optional Reply Contact (Reddit / GitHub / email)</label>
    <input id="fbContact" maxlength="200" placeholder="Optional — kept strictly private">
    <label><span>Redacted Crash Log / Self-Test Report (optional)</span><span class="num mu" id="logCount">0 / 20000</span></label>
    <textarea id="fbCrash" maxlength="20000" style="min-height:120px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px" placeholder="From Android More -> Copy Report or Desktop Health -> Copy Redacted Report"></textarea>
    <div class="chips" style="margin-top:14px;justify-content:flex-end">
      <button class="btn" id="fbSend" type="button">Submit Report</button>
    </div>
  </div>
  <div style="display:flex;flex-direction:column;gap:14px">
    <div class="card" style="margin:0">
      <h3 style="margin:0 0 8px">Privacy Checklist</h3>
      <div class="mu" style="font-size:12.5px;display:flex;flex-direction:column;gap:6px">
        <div>✓ Zero IP logging or tracking cookies</div>
        <div>✓ Contact info stays private in owner inbox</div>
        <div>✓ In-app reports auto-redact local IPs &amp; MACs</div>
        <div>✓ Only maintainer-approved items appear publicly below</div>
      </div>
    </div>
    <div class="card" style="margin:0">
      <h3 style="margin:0 0 10px">Approved Community Roadmap</h3>
      <div id="roadmap" class="mu" style="font-size:13px">Loading approved items...</div>
    </div>
  </div>
</div>`;
  const js = `
let cat = 'crash';
const qs = new URLSearchParams(location.search);
if(qs.get('category')) cat = qs.get('category');
if(qs.get('crash')) document.getElementById('fbCrash').value = qs.get('crash').slice(0,20000);
const fm = document.getElementById('fbMsg'), fc = document.getElementById('fbCrash');
const updC = ()=>{ document.getElementById('msgCount').textContent = fm.value.length+' / 12000'; document.getElementById('logCount').textContent = fc.value.length+' / 20000'; };
fm.addEventListener('input', updC); fc.addEventListener('input', updC); updC();
document.querySelectorAll('#catBar .chip').forEach(b=>{
  b.classList.toggle('active', b.dataset.cat === cat);
  b.addEventListener('click', ()=>{ document.querySelectorAll('#catBar .chip').forEach(x=>x.classList.remove('active')); b.classList.add('active'); cat = b.dataset.cat; });
});
document.getElementById('fbSend').addEventListener('click', async ()=>{
  const ok = document.getElementById('fbOk'), er = document.getElementById('fbErr');
  ok.style.display = 'none'; er.style.display = 'none';
  const message = fm.value.trim();
  if(!message){ er.textContent = 'Please describe your feedback.'; er.style.display = 'block'; return; }
  const btn = document.getElementById('fbSend'); btn.disabled = true; btn.textContent = 'Submitting...';
  try {
    const ch = String(Math.floor(Date.now()/10000)), nonce = await solvePow(ch);
    const r = await fetch('/v1/feedback', {
      method:'POST',
      headers:{'Content-Type':'application/json','X-Session-Token':getToken()},
      body: JSON.stringify({category:cat,message,device_model:document.getElementById('fbPhone').value.trim(),windows_ver:document.getElementById('fbWin').value.trim(),contact:document.getElementById('fbContact').value.trim(),crash_log:fc.value.trim(),source:'web',hp:document.getElementById('hpFb').value,pow_c:ch,pow_n:nonce})
    });
    const d = await r.json();
    if(!r.ok){ er.textContent = d.error || 'Submission failed'; er.style.display = 'block'; }
    else { ok.textContent = 'Thank you! Saved report #' + d.id + ' securely.'; ok.style.display = 'block'; fm.value = ''; fc.value = ''; updC(); }
  } catch(_){ er.textContent = 'Network error — please retry.'; er.style.display = 'block'; }
  btn.disabled = false; btn.textContent = 'Submit Report';
});
fetch('/v1/roadmap').then(r=>r.json()).then(d=>{
  const box = document.getElementById('roadmap'); box.replaceChildren();
  if(!d.items || d.items.length===0){ box.appendChild(el('div','mu','No approved roadmap items yet — suggest one!')); return; }
  for(const it of d.items){
    const row = el('div','bubble'); row.style.marginBottom='8px'; row.style.borderRadius='14px';
    const hd = el('div','msg-meta'); hd.style.margin='0 0 4px';
    hd.appendChild(el('span','pill ac',it.category));
    hd.appendChild(el('span','pill ok',it.status));
    row.appendChild(hd);
    row.appendChild(el('div','bubble-body',it.message));
    box.appendChild(row);
  }
}).catch(()=>{});
`;
  return pageShell("feedback", "Feedback & Roadmap", body, js, siteName, nonce, "wrap");
}

export function renderAdminPage(siteName: string, nonce = ""): string {
  const body = `
<div class="card" id="loginCard" style="max-width:460px;margin:28px auto">
  <h2 style="margin:0 0 6px">Owner Admin Login</h2>
  <p class="mu" style="margin:0 0 12px;font-size:12.5px">Constant-time secret verification, HMAC-SHA256 HttpOnly cookie, and 5-attempt / 15m brute-force lockout.</p>
  <div id="loginErr" class="banner err" style="display:none"></div>
  <label>ADMIN_SECRET</label>
  <input id="admPass" type="password" autocomplete="current-password" placeholder="Enter admin secret">
  <div style="margin-top:12px"><button class="btn" id="loginBtn" type="button" style="width:100%">Sign In</button></div>
</div>
<div id="dashWrap" style="display:none">
  <div class="row" style="border:0;padding:0 0 10px">
    <h2 style="margin:0">${escapeHtml(siteName)} Analytics &amp; Moderation</h2>
    <button class="btn out sm" id="logoutBtn" type="button">Sign Out</button>
  </div>
  <div class="grid" id="kpiGrid"></div>
  <div class="grid2" style="margin-top:14px">
    <div class="card"><h3 style="margin:0 0 8px">30-Day App DAU Trend</h3><div id="dauChart"></div></div>
    <div class="card"><h3 style="margin:0 0 8px">30-Day Website Visitors</h3><div id="siteChart"></div></div>
  </div>
  <div class="grid2">
    <div class="card"><h3 style="margin:0 0 8px">Version Adoption (7d)</h3><div id="verBars"></div></div>
    <div class="card"><h3 style="margin:0 0 8px">Real Downloads per Release</h3><div id="perVerBox"></div></div>
  </div>
  <div class="card"><h3 style="margin:0 0 8px">Live Owner Alert Toggles (Zero Redeploys)</h3><div id="alertControls"></div></div>
  <div class="card">
    <div class="row" style="border:0;padding:0 0 10px">
      <h3 style="margin:0">Unified Feedback &amp; Crash Inbox</h3>
      <div class="chips"><button class="btn out sm" id="expJsonBtn" type="button">Export JSON</button><button class="btn out sm" id="expCsvBtn" type="button">Export CSV</button></div>
    </div>
    <div id="inbox"></div>
  </div>
  <div class="card">
    <h3 style="margin:0 0 8px">Chat Moderation &amp; Verified Creator Reply</h3>
    <div class="grid2" style="margin-bottom:8px">
      <select id="modRoom"><option value="general">#general</option><option value="help-and-setup">#help-and-setup</option><option value="deck-sharing">#deck-sharing</option><option value="feature-ideas">#feature-ideas</option></select>
      <input id="creatorText" maxlength="2000" placeholder="Post reply with verified Creator badge (max 2,000 chars)...">
    </div>
    <button class="btn sm tonal" id="creatorSend" type="button">Post as Creator</button>
    <div id="modList" style="margin-top:12px"></div>
  </div>
</div>`;
  const js = `
let lastData = null;
function sparkSvg(points, color){
  if(!points || points.length===0) return el('div','mu','No data yet.');
  const max = Math.max(1, ...points.map(p=>p.v));
  const w=360, h=120, pad=10;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 '+w+' '+h); svg.setAttribute('class','chart-svg');
  const d = points.map((p,i)=>{
    const x = pad + (points.length===1 ? w/2 : i*(w-pad*2)/(points.length-1));
    const y = h - pad - (p.v/max)*(h-pad*2);
    return (i===0?'M':'L')+x.toFixed(1)+','+y.toFixed(1);
  }).join(' ');
  const path = document.createElementNS(ns,'path');
  path.setAttribute('d',d); path.setAttribute('fill','none'); path.setAttribute('stroke',color); path.setAttribute('stroke-width','2.6');
  svg.appendChild(path);
  return svg;
}
function makeSwitch(label, val, onToggle){
  const r = el('div','row');
  r.appendChild(el('span','',label));
  const b = el('button','sw'+(val?' on':'')); b.type='button';
  b.onclick = ()=>onToggle(!val);
  r.appendChild(b); return r;
}
async function loadDash(){
  const r = await fetch('/api/admin/overview');
  if(r.status===401){ document.getElementById('loginCard').style.display='block'; document.getElementById('dashWrap').style.display='none'; return; }
  const d = await r.json(); lastData = d;
  document.getElementById('loginCard').style.display='none';
  document.getElementById('dashWrap').style.display='block';

  const kg = document.getElementById('kpiGrid'); kg.replaceChildren();
  const snap = d.latest_snapshot || {};
  [
    ['Real Downloads (.exe / .apk)', (snap.exe_downloads||0)+' / '+(snap.apk_downloads||0)],
    ["Today's App DAU", String(d.dau_today||0)],
    ['7-Day Avg DAU', String(d.dau_7d_avg||0)],
    ['Site Visitors (Today / 7d)', (d.site_today||0)+' / '+(d.site_7d||0)],
    ['New Installs (Today)', String(d.new_today||0)],
    ['GitHub Stars', String(snap.stars||0)]
  ].forEach(([l,v])=>{ const k=el('div','kpi'); k.appendChild(el('div','lbl',l)); k.appendChild(el('div','val',v)); kg.appendChild(k); });

  document.getElementById('dauChart').replaceChildren(sparkSvg(d.dau_series||[], '#7c8cff'));
  document.getElementById('siteChart').replaceChildren(sparkSvg(d.site_series||[], '#34d399'));

  const vb = document.getElementById('verBars'); vb.replaceChildren();
  const vList = d.version_adoption || [];
  if(vList.length===0){ vb.appendChild(el('div','mu','No daily check-ins yet.')); }
  else {
    const vTot = Math.max(1, vList.reduce((a,x)=>a+(x.count||0),0));
    vList.forEach(x=>{
      const pct = Math.round(((x.count||0)*100)/vTot);
      const wrap = el('div',''); wrap.style.marginBottom='8px';
      const top = el('div','row'); top.style.padding='0'; top.style.border='0';
      top.appendChild(el('span','num','v'+x.version)); top.appendChild(el('span','mu num',pct+'% ('+x.count+')'));
      const bar = el('div',''); bar.style.height='7px'; bar.style.borderRadius='99px'; bar.style.background='var(--sf3)'; bar.style.marginTop='4px';
      const fill = el('div',''); fill.style.height='100%'; fill.style.width=pct+'%'; fill.style.borderRadius='99px'; fill.style.background='var(--ac)';
      bar.appendChild(fill); wrap.appendChild(top); wrap.appendChild(bar); vb.appendChild(wrap);
    });
  }

  const pv = document.getElementById('perVerBox'); pv.replaceChildren();
  try {
    const pvObj = JSON.parse(snap.per_version_json || '{}');
    const tags = Object.keys(pvObj).slice(0, 8);
    if(tags.length===0){ pv.appendChild(el('div','mu','Run metrics-snapshot workflow to populate.')); }
    else {
      const tbl = el('table','');
      const hd = el('tr',''); ['Release','.exe','.apk','.zip'].forEach(t=>hd.appendChild(el('th','',t))); tbl.appendChild(hd);
      tags.forEach(tag=>{
        const row = pvObj[tag] || {};
        const tr = el('tr','');
        [tag, String(row.exe||0), String(row.apk||0), String(row.zip||0)].forEach(val=>{ const td=el('td','num',val); tr.appendChild(td); });
        tbl.appendChild(tr);
      });
      pv.appendChild(tbl);
    }
  } catch(_){ pv.appendChild(el('div','mu','Snapshot pending.')); }

  const ac = document.getElementById('alertControls'); ac.replaceChildren();
  const s = d.alert_settings || {};
  const upd = async (patch)=>{
    await fetch('/api/admin/alerts', {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)});
    loadDash();
  };
  ac.appendChild(makeSwitch('Master: All Owner Alerts', !!s.master_enabled, v=>upd({master_enabled:v?1:0})));
  ac.appendChild(makeSwitch('WhatsApp (CallMeBot)', !!s.wa_enabled, v=>upd({wa_enabled:v?1:0})));
  ac.appendChild(makeSwitch('ntfy.sh Native Push', !!s.ntfy_enabled, v=>upd({ntfy_enabled:v?1:0})));
  ac.appendChild(makeSwitch('Telegram / Discord (if configured)', !!s.extra_enabled, v=>upd({extra_enabled:v?1:0})));
  ac.appendChild(makeSwitch('Alert on Crash Reports (urgent)', !!s.alert_crash, v=>upd({alert_crash:v?1:0})));
  ac.appendChild(makeSwitch('Alert on Feedback & Queries', !!s.alert_feedback, v=>upd({alert_feedback:v?1:0})));
  ac.appendChild(makeSwitch('Alert on Community Chat (cooldown digest)', !!s.alert_chat, v=>upd({alert_chat:v?1:0})));
  const qRow = el('div','chips'); qRow.style.marginTop='10px';
  qRow.appendChild(el('span','mu','Quiet hours (IST, non-crash): '+String(s.quiet_start_ist??23)+':00 – '+String(s.quiet_end_ist??8)+':00 · Chat cooldown: '+String(s.chat_cooldown_min??10)+'m'));
  ac.appendChild(qRow);
  const testRow = el('div','chips'); testRow.style.marginTop='10px';
  const testBtn = el('button','btn sm','Send Live Test Alert'); testBtn.type='button';
  const testOut = el('span','mu','');
  testBtn.onclick = async ()=>{
    testOut.textContent = 'Sending...';
    const tr = await fetch('/api/admin/alerts/test', {method:'POST'});
    const td = await tr.json();
    testOut.textContent = 'Sent: ' + (td.sent?.join(', ')||'none') + (td.errors?.length ? ' | Err: '+td.errors.join('; ') : '');
  };
  testRow.appendChild(testBtn); testRow.appendChild(testOut);
  ac.appendChild(testRow);

  const ib = document.getElementById('inbox'); ib.replaceChildren();
  if(!(d.feedback||[]).length) ib.appendChild(el('div','mu','Inbox is spotless!'));
  for(const f of (d.feedback||[])){
    const box = el('div','bubble'); box.style.marginBottom='10px'; box.style.borderRadius='16px';
    const hd = el('div','msg-meta'); hd.style.margin='0 0 6px';
    hd.appendChild(el('span','pill ac',f.category));
    hd.appendChild(el('span','pill ok',f.status));
    hd.appendChild(el('span','pill',f.source));
    if(f.device_model) hd.appendChild(el('span','pill',f.device_model));
    if(f.contact) hd.appendChild(el('span','pill',f.contact));
    hd.appendChild(el('span','mu num','#'+f.id));
    box.appendChild(hd);
    box.appendChild(el('div','bubble-body',f.message));
    if(f.crash_log){ const pre=el('pre','mu',f.crash_log.slice(0,2500)); pre.style.whiteSpace='pre-wrap'; pre.style.fontSize='11px'; box.appendChild(pre); }
    const acts = el('div','chips'); acts.style.marginTop='8px';
    ['new','replied','fixed'].forEach(st=>{
      const bt=el('button','chip'+(f.status===st?' active':''),st);
      bt.onclick = async ()=>{ await fetch('/api/admin/feedback/'+f.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:st})}); loadDash(); };
      acts.appendChild(bt);
    });
    const pub = el('button','chip'+(f.public_roadmap?' active':''),f.public_roadmap?'On Roadmap':'Publish Roadmap');
    pub.onclick = async ()=>{ await fetch('/api/admin/feedback/'+f.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({public_roadmap:f.public_roadmap?0:1})}); loadDash(); };
    acts.appendChild(pub);
    box.appendChild(acts);
    ib.appendChild(box);
  }
  loadModChat();
}
async function loadModChat(){
  const room = document.getElementById('modRoom').value;
  const r = await fetch('/api/admin/chat?room='+encodeURIComponent(room));
  if(!r.ok) return;
  const d = await r.json();
  const ml = document.getElementById('modList'); ml.replaceChildren();
  for(const m of (d.messages||[])){
    const box = el('div','bubble'); box.style.marginBottom='8px'; box.style.borderRadius='14px';
    if(m.is_creator) box.style.borderLeft='3px solid var(--ok)';
    const hd = el('div','msg-meta'); hd.style.margin='0 0 4px';
    hd.appendChild(el('strong','',m.nickname));
    if(m.is_creator) hd.appendChild(el('span','pill ok','Creator'));
    hd.appendChild(el('span','mu','#'+m.id));
    box.appendChild(hd);
    box.appendChild(el('div','bubble-body',m.body));
    const acts = el('div','chips'); acts.style.marginTop='6px';
    const pin = el('button','chip',m.is_pinned?'Unpin':'Pin');
    pin.onclick = async ()=>{ await fetch('/api/admin/chat/'+m.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({is_pinned:m.is_pinned?0:1})}); loadModChat(); };
    const del = el('button','chip','Delete');
    del.onclick = async ()=>{ await fetch('/api/admin/chat/'+m.id,{method:'DELETE'}); loadModChat(); };
    const ban = el('button','chip','Mute User');
    ban.onclick = async ()=>{ await fetch('/api/admin/ban',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session_token_hash:m.session_token_hash,reason:'Moderation'})}); loadModChat(); };
    acts.appendChild(pin); acts.appendChild(del); acts.appendChild(ban);
    box.appendChild(acts); ml.appendChild(box);
  }
}
document.getElementById('loginBtn').addEventListener('click', async ()=>{
  const er = document.getElementById('loginErr'); er.style.display='none';
  const r = await fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:document.getElementById('admPass').value})});
  const d = await r.json();
  if(!r.ok){ er.textContent = d.error||'Invalid secret'; er.style.display='block'; } else { document.getElementById('admPass').value=''; loadDash(); }
});
document.getElementById('logoutBtn').addEventListener('click', async ()=>{ await fetch('/api/admin/logout',{method:'POST'}); loadDash(); });
document.getElementById('modRoom').addEventListener('change', loadModChat);
document.getElementById('creatorSend').addEventListener('click', async ()=>{
  const txt = document.getElementById('creatorText').value.trim(); if(!txt) return;
  await fetch('/api/admin/chat/reply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({room:document.getElementById('modRoom').value,body:txt})});
  document.getElementById('creatorText').value=''; loadModChat();
});
document.getElementById('expJsonBtn').addEventListener('click', ()=>{
  if(!lastData) return;
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(lastData.feedback||[],null,2)],{type:'application/json'})); a.download='bridgerbase-feedback.json'; a.click();
});
document.getElementById('expCsvBtn').addEventListener('click', ()=>{
  const rows=lastData?.feedback||[];
  const esc=(s)=>'"'+String(s??'').replaceAll('"','""')+'"';
  const csv=['id,category,status,source,device_model,contact,message'].concat(rows.map(r=>[r.id,r.category,r.status,r.source,r.device_model,r.contact,r.message].map(esc).join(','))).join('\\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'})); a.download='bridgerbase-feedback.csv'; a.click();
});
loadDash();
`;
  return pageShell("admin", "Owner Admin", body, js, siteName, nonce, "wrap");
}
