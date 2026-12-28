import { escapeHtml } from "./security";

const SHARED_CSS = `
:root{color-scheme:dark;--bg:#0c0d10;--sf:#14161b;--sf2:#1c1f26;--sf3:#242833;--bd:#2c313f;--tx:#eef0f6;--mu:#9ba3b5;--ac:#7c8cff;--ac-bg:#222847;--ok:#34d399;--ok-bg:#0d2a20;--warn:#fbbf24;--err:#f87171}
[data-theme="light"]{color-scheme:light;--bg:#f5f6fa;--sf:#fff;--sf2:#eceef5;--sf3:#e1e5ef;--bd:#d3d8e5;--tx:#141824;--mu:#5b6478;--ac:#4f5de8;--ac-bg:#e5e8ff;--ok:#059669;--ok-bg:#dcfce7;--warn:#b45309;--err:#dc2626}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--tx);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:14.5px;line-height:1.45}
a{color:var(--ac);text-decoration:none}a:hover{text-decoration:underline}
.wrap{max-width:1040px;margin:0 auto;padding:16px 18px 64px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 0 18px;border-bottom:1px solid var(--bd);margin-bottom:18px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:18px;color:var(--tx);text-decoration:none}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;background:var(--sf2);border:1px solid var(--bd);font-size:12px;font-variant-numeric:tabular-nums;color:var(--mu)}
.pill.ok{background:var(--ok-bg);color:var(--ok);border-color:transparent}.pill.ac{background:var(--ac-bg);color:var(--ac);border-color:transparent}
nav{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.nav-a{padding:7px 14px;border-radius:999px;color:var(--mu);font-weight:600;font-size:13px;border:1px solid transparent}
.nav-a.active,.nav-a:hover{background:var(--ac-bg);color:var(--ac);text-decoration:none}
.card{background:var(--sf);border:1px solid var(--bd);border-radius:20px;padding:18px;margin-bottom:14px}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
.grid2{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(310px,1fr))}
.kpi{background:var(--sf2);border:1px solid var(--bd);border-radius:16px;padding:14px}
.kpi .lbl{font-size:11.5px;color:var(--mu);text-transform:uppercase;letter-spacing:.04em}
.kpi .val{font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:4px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 16px;border-radius:999px;border:1px solid transparent;background:var(--ac);color:#fff;font-weight:600;font-size:13px;cursor:pointer;white-space:nowrap}
.btn:hover{filter:brightness(1.08);text-decoration:none}.btn.out{background:transparent;border-color:var(--bd);color:var(--tx)}.btn.tonal{background:var(--ac-bg);color:var(--ac)}.btn.err{background:#7f1d1d;color:#fecaca}.btn.sm{padding:5px 11px;font-size:12px}
input,textarea,select{width:100%;padding:9px 12px;border-radius:12px;border:1px solid var(--bd);background:var(--sf2);color:var(--tx);font:inherit}
textarea{resize:vertical;min-height:84px}label{display:block;font-size:12px;color:var(--mu);margin:8px 0 4px}
.chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.chip{padding:6px 12px;border-radius:999px;border:1px solid var(--bd);background:var(--sf2);color:var(--mu);font-size:12px;font-weight:600;cursor:pointer}
.chip.active{background:var(--ac-bg);color:var(--ac);border-color:var(--ac)}
.msg{background:var(--sf2);border:1px solid var(--bd);border-radius:16px;padding:12px 14px;margin-bottom:8px}
.msg.pinned{border-left:3px solid var(--ac)}.msg.creator{border-left:3px solid var(--ok)}
.msg-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;margin-bottom:4px}
.msg-body{white-space:pre-wrap;word-break:break-word;font-size:13.5px}
.deck-box{margin-top:8px;padding:10px 12px;border-radius:12px;background:var(--sf3);border:1px solid var(--bd);display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid rgba(128,128,128,.12)}.row:last-child{border-bottom:0}
.hp{position:absolute;left:-9999px;opacity:0;width:1px;height:1px}
.sw{position:relative;width:44px;height:24px;border-radius:999px;background:var(--sf3);border:1.5px solid var(--mu);cursor:pointer;flex-shrink:0}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:17px;height:17px;border-radius:50%;background:var(--mu);transition:transform .14s}
.sw.on{background:var(--ac);border-color:var(--ac)}.sw.on::after{transform:translateX(20px);background:#fff}
.mu{color:var(--mu)}.num{font-variant-numeric:tabular-nums}.banner{padding:10px 14px;border-radius:14px;background:var(--ok-bg);color:var(--ok);margin-bottom:12px;font-size:13px}.banner.err{background:#3b1414;color:#fca5a5}
table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{padding:8px 6px;border-bottom:1px solid var(--bd);text-align:left;vertical-align:top}
.chart-svg{width:100%;height:150px;display:block}
footer{margin-top:28px;padding-top:14px;border-top:1px solid var(--bd);font-size:12px;color:var(--mu);display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
`;

const LOGO_SVG = `<svg width="28" height="28" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="24" fill="#121420"/><path d="M 21 76 A 29 32 0 0 1 79 76" stroke="#727CF5" stroke-width="13" stroke-linecap="round"/><path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#121420" stroke-width="20" stroke-linecap="round"/><path d="M 21 48 A 21 21 0 1 1 36 67" stroke="#FFFFFF" stroke-width="13" stroke-linecap="round"/></svg>`;

function pageShell(active: string, title: string, bodyHtml: string, scriptJs: string, siteName = "BridgerBase", nonce = ""): string {
  const navItem = (href: string, key: string, label: string) =>
    `<a class="nav-a${active === key ? " active" : ""}" href="${href}">${escapeHtml(label)}</a>`;
  const nonceAttr = nonce ? ` nonce="${escapeHtml(nonce)}"` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — ${escapeHtml(siteName)}</title><style>${SHARED_CSS}</style></head><body><div class="wrap">
<header>
  <a class="brand" href="/">${LOGO_SVG}<span>${escapeHtml(siteName)}</span></a>
  <nav>
    ${navItem("/", "home", "Home")}
    ${navItem("/chat", "chat", "Chat")}
    ${navItem("/feedback", "feedback", "Feedback & Roadmap")}
    <button class="chip" id="themeBtn" type="button" title="Toggle Dark/Light">Theme</button>
  </nav>
</header>
${bodyHtml}
<footer><span>BridgerDroid — zero-bloat Windows 11 ↔ Android continuity</span><span><a href="https://github.com/SenseGamein1/BridgerDroid" target="_blank" rel="noopener noreferrer">GitHub</a> · <a href="https://github.com/SenseGamein1/BridgerDroid/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">Privacy</a> · <a href="/admin">Owner</a></span></footer>
</div>
<script${nonceAttr}>
(function(){
  const saved = localStorage.getItem('bb_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  document.getElementById('themeBtn')?.addEventListener('click', ()=>{
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('bb_theme', next);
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

export function renderHomePage(siteName: string, latestVer: string, exeUrl: string, apkUrl: string, repo: string, nonce = ""): string {
  const body = `
<div class="card">
  <div class="chips" style="margin-bottom:10px">
    <span class="pill ok">Latest Release · v${escapeHtml(latestVer)}</span>
    <span class="pill ac">Zero Cloud · Zero IP Tracking</span>
  </div>
  <h1 style="margin:6px 0 8px;font-size:30px;letter-spacing:-0.02em">Welcome to ${escapeHtml(siteName)}</h1>
  <p class="mu" style="margin:0 0 18px;max-width:650px">The official zero-bloat community hub for <strong>BridgerDroid</strong> — Windows 11 ↔ Android continuity with 26.7 MB idle RAM, 3-Lane QoS, immersive Desk Stand, Lossless Gallery, Virtual Cam/Mic, and ShareDrop.</p>
  <div class="chips">
    <a class="btn" href="${escapeHtml(exeUrl)}" target="_blank" rel="noopener">Download Windows (.exe)</a>
    <a class="btn tonal" href="${escapeHtml(apkUrl)}" target="_blank" rel="noopener">Download Android (.apk)</a>
    <a class="btn out" href="https://github.com/${escapeHtml(repo)}/blob/main/obtainium.json" target="_blank" rel="noopener">Obtainium</a>
    <a class="btn out" href="https://github.com/${escapeHtml(repo)}" target="_blank" rel="noopener">GitHub Repo</a>
    <a class="btn out" href="https://github.com/${escapeHtml(repo)}/blob/main/PRIVACY.md" target="_blank" rel="noopener">Privacy Policy</a>
  </div>
</div>
<div class="grid">
  <div class="kpi"><div class="lbl">Community Chat</div><div class="val" style="font-size:18px;margin-top:8px"><a href="/chat">Open Rooms →</a></div><div class="mu" style="font-size:12px;margin-top:4px">#general · #help-and-setup · #deck-sharing</div></div>
  <div class="kpi"><div class="lbl">Bugs & Crash Reports</div><div class="val" style="font-size:18px;margin-top:8px"><a href="/feedback">Submit Report →</a></div><div class="mu" style="font-size:12px;margin-top:4px">Instant private alert to maintainer</div></div>
  <div class="kpi"><div class="lbl">Real Downloads</div><div class="val num" id="statDl">—</div><div class="mu" style="font-size:12px;margin-top:4px">Verified .exe + .apk releases</div></div>
  <div class="kpi"><div class="lbl">GitHub Stars</div><div class="val num" id="statStars">—</div><div class="mu" style="font-size:12px;margin-top:4px">MIT Open Source</div></div>
</div>`;
  const js = `fetch('/v1/public-stats').then(r=>r.json()).then(d=>{
    if(d.total_downloads!=null) document.getElementById('statDl').textContent = String(d.total_downloads);
    if(d.stars!=null) document.getElementById('statStars').textContent = String(d.stars);
  }).catch(()=>{});`;
  return pageShell("home", "Home", body, js, siteName, nonce);
}

export function renderChatPage(siteName: string, nonce = ""): string {
  const body = `
<div class="card">
  <div class="row" style="padding:0;border:0;flex-wrap:wrap">
    <div><h2 style="margin:0">Community Chat</h2><span class="mu" style="font-size:12.5px">Zero account required — pick a nickname and chat. Share .bdeck JSON presets in #deck-sharing!</span></div>
    <span class="pill ok" id="pollPill">Live · 5s</span>
  </div>
  <div class="chips" style="margin-top:12px" id="roomBar">
    <button class="chip active" data-room="general">#general</button>
    <button class="chip" data-room="help-and-setup">#help-and-setup</button>
    <button class="chip" data-room="deck-sharing">#deck-sharing</button>
    <button class="chip" data-room="feature-ideas">#feature-ideas</button>
  </div>
</div>
<div class="card" id="feed" style="min-height:260px;max-height:52vh;overflow-y:auto"></div>
<div class="card">
  <div id="replyBar" class="chips" style="display:none;margin-bottom:8px"></div>
  <div id="chatErr" class="banner err" style="display:none"></div>
  <div class="grid2" style="margin-bottom:8px">
    <div><label>Nickname (max 24)</label><input id="nick" maxlength="24" placeholder="Alex"></div>
    <div><label>Device Tag (optional)</label><input id="dtag" maxlength="32" placeholder="Galaxy S23 · Win11"></div>
  </div>
  <input class="hp" id="hpSite" tabindex="-1" autocomplete="off" placeholder="Leave blank">
  <label>Message (max 500 chars)</label>
  <textarea id="msgText" maxlength="500" placeholder="Ask for help, share tips, or paste a .bdeck preset JSON..."></textarea>
  <div class="chips" style="margin-top:10px;justify-content:space-between">
    <span class="mu" style="font-size:11.5px">Anti-spam PoW active · Max 1 msg / 5s</span>
    <button class="btn" id="sendBtn" type="button">Send Message</button>
  </div>
</div>`;
  const js = `
let room = 'general', sinceId = 0, replyTo = null, timer = null;
const feed = document.getElementById('feed');
const nickEl = document.getElementById('nick'), dtagEl = document.getElementById('dtag');
nickEl.value = localStorage.getItem('bb_nick') || '';
dtagEl.value = localStorage.getItem('bb_dtag') || '';

function showErr(t){ const b = document.getElementById('chatErr'); b.textContent = t; b.style.display = t ? 'block' : 'none'; }

function renderMessage(m){
  const box = el('div', 'msg' + (m.is_pinned ? ' pinned' : '') + (m.is_creator ? ' creator' : ''));
  box.dataset.id = String(m.id);
  const head = el('div', 'msg-head');
  head.appendChild(el('strong', '', m.nickname));
  if(m.is_creator) head.appendChild(el('span', 'pill ok', 'Creator'));
  if(m.is_pinned) head.appendChild(el('span', 'pill ac', 'Pinned'));
  if(m.device_tag) head.appendChild(el('span', 'pill', m.device_tag));
  head.appendChild(el('span', 'mu num', new Date(m.created_at*1000).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})));
  box.appendChild(head);
  if(m.reply_to_id) box.appendChild(el('div', 'mu', 'Replying to #' + m.reply_to_id));
  const body = el('div', 'msg-body', m.body);
  box.appendChild(body);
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
        box.appendChild(card);
      }
    } catch(_){}
  }
  const acts = el('div', 'chips'); acts.style.marginTop = '8px';
  const up = el('button', 'chip', '▲ ' + (m.upvotes || 0));
  up.type = 'button';
  up.onclick = async ()=>{
    const r = await fetch('/v1/chat/upvote', {method:'POST',headers:{'Content-Type':'application/json','X-Session-Token':getToken()},body:JSON.stringify({id:m.id})});
    if(r.ok){ const d = await r.json(); up.textContent = '▲ ' + d.upvotes; }
  };
  const rp = el('button', 'chip', 'Reply');
  rp.type = 'button';
  rp.onclick = ()=>{
    replyTo = m.id;
    const rb = document.getElementById('replyBar');
    rb.replaceChildren(el('span', 'pill ac', 'Replying to ' + m.nickname + ' (#' + m.id + ')'));
    const cx = el('button', 'chip', 'Cancel'); cx.onclick = ()=>{ replyTo = null; rb.style.display = 'none'; };
    rb.appendChild(cx); rb.style.display = 'flex';
  };
  acts.appendChild(up); acts.appendChild(rp);
  box.appendChild(acts);
  return box;
}

async function poll(reset){
  if(reset){ sinceId = 0; feed.replaceChildren(); }
  try {
    const r = await fetch('/v1/chat?room=' + encodeURIComponent(room) + '&since_id=' + sinceId);
    if(!r.ok) return;
    const d = await r.json();
    if(reset && d.messages.length === 0){ feed.appendChild(el('div', 'mu', 'No messages in #' + room + ' yet — say hello!')); return; }
    for(const m of d.messages){
      if(m.id > sinceId) sinceId = m.id;
      feed.appendChild(renderMessage(m));
    }
    if(d.messages.length > 0 && reset) feed.scrollTop = feed.scrollHeight;
  } catch(_){}
}

document.querySelectorAll('#roomBar .chip').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('#roomBar .chip').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    room = btn.dataset.room;
    poll(true);
  });
});

document.getElementById('sendBtn').addEventListener('click', async ()=>{
  showErr('');
  const nick = nickEl.value.trim(), msg = document.getElementById('msgText').value.trim();
  if(!nick){ showErr('Enter a nickname first.'); return; }
  if(!msg){ showErr('Message cannot be empty.'); return; }
  localStorage.setItem('bb_nick', nick);
  localStorage.setItem('bb_dtag', dtagEl.value.trim());
  const btn = document.getElementById('sendBtn'); btn.disabled = true; btn.textContent = 'Sending...';
  try {
    const ch = String(Math.floor(Date.now()/10000));
    const nonce = await solvePow(ch);
    const r = await fetch('/v1/chat', {
      method:'POST',
      headers:{'Content-Type':'application/json','X-Session-Token':getToken()},
      body: JSON.stringify({room, nickname:nick, device_tag:dtagEl.value.trim(), body:msg, reply_to_id:replyTo, hp:document.getElementById('hpSite').value, pow_c:ch, pow_n:nonce})
    });
    const d = await r.json();
    if(!r.ok){ showErr(d.error || 'Failed to send'); }
    else { document.getElementById('msgText').value = ''; replyTo = null; document.getElementById('replyBar').style.display = 'none'; await poll(false); }
  } catch(_){ showErr('Network error — please retry.'); }
  btn.disabled = false; btn.textContent = 'Send Message';
});

function startTimer(){ if(timer) clearInterval(timer); timer = setInterval(()=>{ if(!document.hidden) poll(false); }, 5000); }
document.addEventListener('visibilitychange', ()=>{ document.getElementById('pollPill').textContent = document.hidden ? 'Paused' : 'Live · 5s'; });
poll(true); startTimer();
`;
  return pageShell("chat", "Community Chat", body, js, siteName, nonce);
}

export function renderFeedbackPage(siteName: string, nonce = ""): string {
  const body = `
<div class="card">
  <h2 style="margin:0 0 4px">Feedback, Bugs & Crash Reports</h2>
  <p class="mu" style="margin:0 0 12px;font-size:13px">Crash & bug reports alert the maintainer privately — never paste passwords, phone numbers, or real chats.</p>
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
  <label>Message (max 4,000 chars)</label>
  <textarea id="fbMsg" maxlength="4000" placeholder="Describe what happened or what you'd love to see..."></textarea>
  <div class="grid2">
    <div><label>Phone Model & Android Version (optional)</label><input id="fbPhone" maxlength="80" placeholder="Galaxy F42 5G · Android 13"></div>
    <div><label>Windows Version (optional)</label><input id="fbWin" maxlength="60" placeholder="Windows 11 24H2"></div>
  </div>
  <label>Optional Reply Contact (Reddit / GitHub / email)</label>
  <input id="fbContact" maxlength="120" placeholder="Optional">
  <label>Paste Redacted Crash Log / Self-Test Report (optional)</label>
  <textarea id="fbCrash" maxlength="6000" placeholder="From More -> Copy Report or Health -> Copy Redacted Report"></textarea>
  <div class="chips" style="margin-top:12px;justify-content:flex-end">
    <button class="btn" id="fbSend" type="button">Submit Feedback</button>
  </div>
</div>
<div class="card">
  <h3 style="margin:0 0 10px">Approved Community Roadmap</h3>
  <div id="roadmap" class="mu">Loading approved items...</div>
</div>`;
  const js = `
let cat = 'crash';
const qs = new URLSearchParams(location.search);
if(qs.get('category')) cat = qs.get('category');
if(qs.get('crash')) document.getElementById('fbCrash').value = qs.get('crash').slice(0,6000);
document.querySelectorAll('#catBar .chip').forEach(b=>{
  b.classList.toggle('active', b.dataset.cat === cat);
  b.addEventListener('click', ()=>{ document.querySelectorAll('#catBar .chip').forEach(x=>x.classList.remove('active')); b.classList.add('active'); cat = b.dataset.cat; });
});
document.getElementById('fbSend').addEventListener('click', async ()=>{
  const ok = document.getElementById('fbOk'), er = document.getElementById('fbErr');
  ok.style.display = 'none'; er.style.display = 'none';
  const message = document.getElementById('fbMsg').value.trim();
  if(!message){ er.textContent = 'Please describe your feedback.'; er.style.display = 'block'; return; }
  const btn = document.getElementById('fbSend'); btn.disabled = true; btn.textContent = 'Submitting...';
  try {
    const ch = String(Math.floor(Date.now()/10000)), nonce = await solvePow(ch);
    const r = await fetch('/v1/feedback', {
      method:'POST',
      headers:{'Content-Type':'application/json','X-Session-Token':getToken()},
      body: JSON.stringify({category:cat,message,device_model:document.getElementById('fbPhone').value.trim(),windows_ver:document.getElementById('fbWin').value.trim(),contact:document.getElementById('fbContact').value.trim(),crash_log:document.getElementById('fbCrash').value.trim(),source:'web',hp:document.getElementById('hpFb').value,pow_c:ch,pow_n:nonce})
    });
    const d = await r.json();
    if(!r.ok){ er.textContent = d.error || 'Submission failed'; er.style.display = 'block'; }
    else { ok.textContent = 'Thank you! Saved #' + d.id + ' securely.'; ok.style.display = 'block'; document.getElementById('fbMsg').value = ''; document.getElementById('fbCrash').value = ''; }
  } catch(_){ er.textContent = 'Network error — please retry.'; er.style.display = 'block'; }
  btn.disabled = false; btn.textContent = 'Submit Feedback';
});
fetch('/v1/roadmap').then(r=>r.json()).then(d=>{
  const box = document.getElementById('roadmap'); box.replaceChildren();
  if(!d.items || d.items.length===0){ box.appendChild(el('div','mu','No approved roadmap items yet.')); return; }
  for(const it of d.items){
    const row = el('div','msg');
    const hd = el('div','msg-head');
    hd.appendChild(el('span','pill ac',it.category));
    hd.appendChild(el('span','pill ok',it.status));
    row.appendChild(hd);
    row.appendChild(el('div','msg-body',it.message));
    box.appendChild(row);
  }
}).catch(()=>{});
`;
  return pageShell("feedback", "Feedback & Roadmap", body, js, siteName, nonce);
}

export function renderAdminPage(siteName: string, nonce = ""): string {
  const body = `
<div class="card" id="loginCard">
  <h2 style="margin:0 0 6px">Owner Admin Login</h2>
  <p class="mu" style="margin:0 0 12px;font-size:12.5px">Protected by constant-time secret verification, HMAC-SHA256 HttpOnly cookie, and 5-attempt/15m brute-force lockout.</p>
  <div id="loginErr" class="banner err" style="display:none"></div>
  <label>ADMIN_SECRET</label>
  <input id="admPass" type="password" autocomplete="current-password" placeholder="Enter admin secret">
  <div style="margin-top:10px"><button class="btn" id="loginBtn" type="button">Sign In</button></div>
</div>
<div id="dashWrap" style="display:none">
  <div class="row" style="border:0;padding:0 0 10px">
    <h2 style="margin:0">${escapeHtml(siteName)} Analytics & Moderation</h2>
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
      <h3 style="margin:0">Unified Feedback & Crash Inbox</h3>
      <div class="chips"><button class="btn out sm" id="expJsonBtn" type="button">Export JSON</button><button class="btn out sm" id="expCsvBtn" type="button">Export CSV</button></div>
    </div>
    <div id="inbox"></div>
  </div>
  <div class="card">
    <h3 style="margin:0 0 8px">Chat Moderation & Verified Creator Reply</h3>
    <div class="grid2" style="margin-bottom:8px">
      <select id="modRoom"><option value="general">#general</option><option value="help-and-setup">#help-and-setup</option><option value="deck-sharing">#deck-sharing</option><option value="feature-ideas">#feature-ideas</option></select>
      <input id="creatorText" maxlength="500" placeholder="Post reply with verified Creator badge...">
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

  const dc = document.getElementById('dauChart'); dc.replaceChildren(sparkSvg(d.dau_series||[], '#7c8cff'));
  const sc = document.getElementById('siteChart'); sc.replaceChildren(sparkSvg(d.site_series||[], '#34d399'));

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
  for(const f of (d.feedback||[])){
    const box = el('div','msg');
    const hd = el('div','msg-head');
    hd.appendChild(el('span','pill ac',f.category));
    hd.appendChild(el('span','pill ok',f.status));
    hd.appendChild(el('span','pill',f.source));
    if(f.device_model) hd.appendChild(el('span','pill',f.device_model));
    hd.appendChild(el('span','mu num','#'+f.id));
    box.appendChild(hd);
    box.appendChild(el('div','msg-body',f.message));
    if(f.crash_log){ const pre=el('pre','mu',f.crash_log.slice(0,1200)); pre.style.whiteSpace='pre-wrap'; pre.style.fontSize='11px'; box.appendChild(pre); }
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
    const box = el('div','msg'+(m.is_creator?' creator':''));
    const hd = el('div','msg-head');
    hd.appendChild(el('strong','',m.nickname));
    if(m.is_creator) hd.appendChild(el('span','pill ok','Creator'));
    hd.appendChild(el('span','mu','#'+m.id));
    box.appendChild(hd);
    box.appendChild(el('div','msg-body',m.body));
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
  const csv=['id,category,status,source,device_model,message'].concat(rows.map(r=>[r.id,r.category,r.status,r.source,r.device_model,r.message].map(esc).join(','))).join('\\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'})); a.download='bridgerbase-feedback.csv'; a.click();
});
loadDash();
`;
  return pageShell("admin", "Owner Admin", body, js, siteName, nonce);
}
