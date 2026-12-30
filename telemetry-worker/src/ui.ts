import { escapeHtml } from "./security";

const SHARED_CSS = `
:root{color-scheme:dark;--bg:#09090B;--rail:#0E0E11;--sf:#111114;--sf2:#18181B;--sf3:#222226;--bd:rgba(255,255,255,.08);--bd2:rgba(255,255,255,.16);--tx:#FAFAFA;--mu:#A1A1AA;--ac:#818CF8;--ac2:#818CF8;--ac-bg:rgba(129,140,248,.12);--ac-tx:#E0E7FF;--me:#18181F;--me-bd:rgba(129,140,248,.34);--ok:#34D399;--ok-bg:rgba(52,211,153,.12);--warn:#fbbf24;--err:#f87171;--sh:none}
[data-theme="light"]{color-scheme:light;--bg:#FFFFFF;--rail:#FAFAFA;--sf:#FFFFFF;--sf2:#F4F4F5;--sf3:#E4E4E7;--bd:rgba(9,9,11,.09);--bd2:rgba(9,9,11,.18);--tx:#09090B;--mu:#52525B;--ac:#4F46E5;--ac2:#4F46E5;--ac-bg:rgba(79,70,229,.09);--ac-tx:#1E1B4B;--me:#EEF2FF;--me-bd:rgba(79,70,229,.28);--ok:#059669;--ok-bg:rgba(5,150,105,.1);--warn:#b45309;--err:#dc2626;--sh:none}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--tx);font-family:"Inter","Segoe UI Variable",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14.5px;line-height:1.55;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
a{color:var(--ac);text-decoration:none}a:hover{text-decoration:underline}
a,button{-webkit-tap-highlight-color:transparent}
header.bb-topbar{display:block;position:sticky;top:0;z-index:50;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:0;border-bottom:1px solid var(--bd);border-radius:0;padding:0;margin:0 0 18px;width:100%}
body.page-chat header.bb-topbar{margin-bottom:12px}
.bb-topbar-inner{width:100%;max-width:1100px;margin:0 auto;padding:0 20px;height:60px;display:flex;align-items:center;justify-content:space-between;gap:14px}
.bb-ico-btn{width:34px;height:34px;border-radius:8px;border:1px solid var(--bd);background:transparent;color:var(--mu);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;transition:color .14s,background .14s,border-color .14s;flex-shrink:0}
.bb-ico-btn:hover{color:var(--tx);background:var(--sf2);border-color:var(--bd2)}
.wrap{max-width:1100px;margin:0 auto;padding:0 20px 48px}
.wrap.chat-wrap{max-width:1140px;padding:0 20px 14px}
html,body{max-width:100%;overflow-x:hidden}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;background:var(--bg);border:1px solid var(--bd);border-radius:12px;margin-bottom:16px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:15.5px;letter-spacing:-.02em;color:var(--tx);text-decoration:none;min-width:0}
.brand small{font-size:11px;font-weight:600;color:var(--mu);background:var(--sf2);border:1px solid var(--bd);padding:2px 8px;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
nav{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
.nav-a{padding:6px 12px;border-radius:8px;color:var(--mu);font-weight:500;font-size:13px;border:1px solid transparent;transition:background .12s,color .12s}
.nav-a.active{background:var(--sf2);color:var(--tx);border-color:var(--bd2)}
.nav-a:hover{background:var(--sf2);color:var(--tx);text-decoration:none}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;background:var(--sf2);border:1px solid var(--bd);font-size:11.5px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--mu);white-space:nowrap}
.pill.ok{background:var(--ok-bg);color:var(--ok);border-color:rgba(52,211,153,.24)}
.pill.ac{background:var(--ac-bg);color:var(--ac);border-color:rgba(129,140,248,.26)}
.dot{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block;flex-shrink:0}
.card{background:var(--sf);border:1px solid var(--bd);border-radius:14px;padding:20px;margin-bottom:14px;min-width:0}
.hero{position:relative;overflow:hidden;padding:30px 28px;background:var(--sf);border:1px solid var(--bd)}
.hero h1{margin:10px 0 10px;font-size:clamp(26px,4vw,38px);line-height:1.12;letter-spacing:-.035em}
.hero-lead{color:var(--mu);font-size:15.5px;max-width:680px;margin:0 0 22px}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))}
.grid2{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}
.grid3{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
.fb-layout{display:grid;gap:14px;grid-template-columns:minmax(0,1.55fr) minmax(260px,1fr);align-items:start}
@media(max-width:860px){.fb-layout{grid-template-columns:1fr}}
.kpi{background:var(--sf);border:1px solid var(--bd);border-radius:12px;padding:16px}
.kpi .lbl{font-size:11px;font-weight:600;color:var(--mu);text-transform:uppercase;letter-spacing:.06em;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.kpi .val{font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:4px;letter-spacing:-.025em;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.feat{background:var(--sf);border:1px solid var(--bd);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:6px}
.feat strong{font-size:14px}.feat span{font-size:12.5px;color:var(--mu)}
.feat-ic{width:32px;height:32px;border-radius:8px;background:var(--sf2);border:1px solid var(--bd);color:var(--tx);display:inline-flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;margin-bottom:2px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:9px 17px;border-radius:9px;border:1px solid transparent;background:var(--tx);color:var(--bg);font-weight:600;font-size:13px;cursor:pointer;white-space:nowrap;transition:opacity .12s,transform .08s}
.btn:hover{opacity:.9;text-decoration:none}.btn:active{transform:scale(.98)}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn.out{background:var(--sf);border-color:var(--bd2);color:var(--tx)}
.btn.tonal{background:var(--sf2);color:var(--tx);border-color:var(--bd2)}
.btn.sm{padding:6px 12px;font-size:12px}
.btn.xs{padding:3px 9px;font-size:11px}
input,textarea,select{width:100%;padding:10px 12px;border-radius:9px;border:1px solid var(--bd);background:var(--sf2);color:var(--tx);font:inherit;outline:none;transition:border-color .12s}
input:focus,textarea:focus,select:focus{border-color:var(--bd2)}
textarea{resize:vertical;min-height:96px}
label{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600;color:var(--mu);margin:10px 0 5px}
.chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.chip{padding:5px 12px;border-radius:8px;border:1px solid var(--bd);background:var(--sf2);color:var(--mu);font-size:12px;font-weight:500;cursor:pointer;transition:all .12s}
.chip:hover{color:var(--tx);border-color:var(--bd2)}
.chip.active{background:var(--tx);color:var(--bg);border-color:var(--tx)}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--bd)}.row:last-child{border-bottom:0}
.hp{position:absolute;left:-9999px;opacity:0;width:1px;height:1px}
.sw{position:relative;width:42px;height:23px;border-radius:999px;background:var(--sf3);border:1.5px solid var(--bd2);cursor:pointer;flex-shrink:0}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--mu);transition:transform .14s}
.sw.on{background:var(--ok);border-color:var(--ok)}.sw.on::after{transform:translateX(19px);background:#09090B}
.mu{color:var(--mu)}.num{font-variant-numeric:tabular-nums}.banner{padding:11px 14px;border-radius:10px;background:var(--ok-bg);color:var(--ok);margin-bottom:12px;font-size:13px;font-weight:500;border:1px solid rgba(52,211,153,.24)}.banner.err{background:#271111;color:#fca5a5;border-color:rgba(248,113,113,.3)}
[data-theme="light"] .banner.err{background:#FEF2F2;color:#B91C1C;border-color:rgba(220,38,38,.25)}
.tbl-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{padding:8px 6px;border-bottom:1px solid var(--bd);text-align:left;vertical-align:top}
.chart-svg{width:100%;height:150px;display:block}
footer{margin-top:26px;padding-top:14px;border-top:1px solid var(--bd);font-size:12px;color:var(--mu);display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}

/* === OBSIDIAN EDITORIAL CHAT SHELL === */
.chat-shell{display:grid;grid-template-columns:248px minmax(0,1fr);background:var(--sf);border:1px solid var(--bd);border-radius:16px;overflow:hidden;height:calc(100dvh - 96px);min-height:480px;box-shadow:0 16px 48px rgba(0,0,0,.22);position:relative}
.chat-side{background:var(--rail);border-right:1px solid var(--bd);display:flex;flex-direction:column;padding:14px;gap:6px;overflow-y:auto;min-width:0}
.room-bar{display:flex;flex-direction:column;gap:4px;min-width:0}
.side-lbl{font-size:10.5px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;color:var(--mu);padding:6px 10px 4px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.room-btn{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:9px 12px;border-radius:10px;border:1px solid transparent;background:transparent;color:var(--mu);cursor:pointer;text-align:left;font:inherit;flex-shrink:0;transition:background .14s,border-color .14s,color .14s}
.room-btn strong{font-size:13.2px;color:var(--tx);font-weight:650}
.room-btn span{font-size:11.5px;color:var(--mu);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.room-btn:hover{background:var(--sf2)}
.room-btn.active{background:var(--ac-bg);border-color:rgba(129,140,248,.28)}
.room-btn.active::before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:0 3px 3px 0;background:var(--ac)}
.room-btn.active strong{color:var(--tx)}
.side-id{margin-top:auto;padding:12px;border-radius:12px;background:var(--sf);border:1px solid var(--bd);display:flex;flex-direction:column;gap:6px}
.chat-main{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;position:relative}
.chat-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 18px;border-bottom:1px solid var(--bd);background:color-mix(in srgb,var(--sf) 92%,var(--rail));flex-shrink:0}
.chat-head-info{min-width:0;flex:1}
.mob-id-btn{display:none;align-items:center;gap:5px;max-width:128px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.chat-pin{display:none;align-items:center;gap:8px;padding:8px 16px;background:var(--ac-bg);border-bottom:1px solid rgba(129,140,248,.22);font-size:12px;color:var(--tx);flex-shrink:0;overflow:hidden}
.chat-pin span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.chat-feed{flex:1;overflow-y:auto;overflow-x:hidden;padding:18px 20px;display:flex;flex-direction:column;gap:8px;scroll-behavior:smooth;-webkit-overflow-scrolling:touch}
.msg-row{display:flex;align-items:flex-end;gap:10px;max-width:82%;min-width:0}
.msg-row.grouped{margin-top:-3px}
.msg-row.me{align-self:flex-end;flex-direction:row-reverse}
.av{width:34px;height:34px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff;user-select:none;box-shadow:0 2px 8px rgba(0,0,0,.22)}
.av.spacer{visibility:hidden}
.bubble-wrap{display:flex;flex-direction:column;min-width:0;max-width:100%}
.msg-row.me .bubble-wrap{align-items:flex-end}
.msg-meta{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:11.5px;margin:0 4px 3px}
.msg-meta strong{font-size:12.6px;color:var(--tx)}
.bubble{background:var(--sf2);border:1px solid var(--bd);border-radius:14px 14px 14px 4px;padding:10px 14px;position:relative;min-width:64px;max-width:100%}
.msg-row.me .bubble{background:var(--me);border-color:var(--me-bd);border-radius:14px 14px 4px 14px}
.msg-row.creator .bubble{border-left:3px solid var(--ok)}
.msg-row.pinned .bubble{border-left:3px solid var(--ac)}
.bubble-body{white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;font-size:13.8px;line-height:1.48}
.quote-box{border-left:2px solid var(--bd2);background:var(--sf3);padding:6px 10px;border-radius:7px;margin-bottom:7px;font-size:11.5px;color:var(--mu);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.deck-box{margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--sf3);border:1px solid var(--bd);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12px}
.b-acts{display:flex;gap:5px;margin:4px 4px 0;opacity:.76;transition:opacity .12s}
.msg-row:hover .b-acts{opacity:1}
.b-act{padding:3px 10px;min-height:26px;border-radius:7px;border:1px solid var(--bd);background:var(--sf);color:var(--mu);font-size:11.2px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center}
.b-act:hover{color:var(--tx);border-color:var(--bd2);background:var(--sf2)}
.reply-bar{display:none;align-items:center;justify-content:space-between;gap:8px;max-width:100%}
.reply-bar .pill{overflow:hidden;text-overflow:ellipsis;max-width:calc(100% - 74px);display:inline-block}
.composer{border-top:1px solid var(--bd);background:var(--rail);padding:11px 15px;display:flex;flex-direction:column;gap:7px;flex-shrink:0}
.comp-row{display:flex;align-items:flex-end;gap:8px}
.comp-row textarea{min-height:42px;max-height:130px;padding:10px 13px;border-radius:11px;background:var(--sf2);border:1px solid var(--bd);resize:none;line-height:1.4;font-size:14px;flex:1;min-width:0}
.comp-row textarea:focus{border-color:rgba(129,140,248,.55);box-shadow:0 0 0 3px rgba(129,140,248,.12)}
.comp-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--mu)}
.comp-hint-short{display:none}
.id-bar{display:none;gap:8px;padding:11px 12px;border-radius:12px;background:var(--sf);border:1px solid var(--bd2)}
.id-bar.open{display:grid;grid-template-columns:1fr 1fr auto;align-items:end}
.id-bar-acts{display:flex;gap:6px;align-items:center}
.id-cancel{display:none}

/* === ADMIN OWNER CONSOLE === */
.adm-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.adm-tabs{display:inline-flex;gap:4px;padding:4px;background:var(--sf);border:1px solid var(--bd);border-radius:12px;margin-bottom:16px;overflow-x:auto;max-width:100%}
.adm-tab{padding:7px 14px;border-radius:8px;border:0;background:transparent;color:var(--mu);font:inherit;font-size:12.8px;font-weight:600;cursor:pointer;white-space:nowrap;transition:background .12s,color .12s}
.adm-tab:hover{color:var(--tx);background:var(--sf2)}
.adm-tab.active{background:var(--ac-bg);color:var(--ac);box-shadow:inset 0 0 0 1px rgba(129,140,248,.28)}
.adm-panel{display:none}.adm-panel.active{display:block}
.adm-lock-ico{width:46px;height:46px;border-radius:13px;background:var(--ac-bg);border:1px solid rgba(129,140,248,.3);color:var(--ac);display:inline-flex;align-items:center;justify-content:center;margin-bottom:12px}
.chart-box{position:relative}
.chart-meta{display:flex;justify-content:space-between;font-size:11px;color:var(--mu);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;margin-bottom:4px}
@media(max-width:780px){
  body.page-chat header.bb-topbar{margin-bottom:0}
  .wrap.chat-wrap{padding:0}
  .chat-shell{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr);border-radius:0;border-left:0;border-right:0;border-top:0;box-shadow:none;height:calc(100dvh - 122px - env(safe-area-inset-bottom,0px));min-height:360px}
  .chat-side{flex-direction:row;align-items:center;border-right:0;border-bottom:1px solid var(--bd);padding:8px 10px;overflow-x:auto;overflow-y:hidden;gap:6px;-webkit-overflow-scrolling:touch;scrollbar-width:none;flex-shrink:0}
  .chat-side::-webkit-scrollbar{display:none}
  .room-bar{flex-direction:row;align-items:center;gap:6px;flex-wrap:nowrap}
  .side-lbl,.side-id,.room-btn span{display:none}
  .room-btn{width:auto;white-space:nowrap;padding:6px 13px;border-radius:999px;border-color:var(--bd);background:var(--sf)}
  .room-btn strong{font-size:12.6px}
  .room-btn.active::before{display:none}
  .room-btn.active{background:var(--ac-bg);border-color:rgba(129,140,248,.42)}
  .mob-id-btn{display:inline-flex}
  .chat-head{padding:10px 12px}
  .chat-feed{padding:12px 10px;gap:7px}
  .msg-row{max-width:92%;gap:7px}
  .av{width:28px;height:28px;font-size:10.5px}
  .bubble{padding:8px 11px;border-radius:13px 13px 13px 4px}
  .msg-row.me .bubble{border-radius:13px 13px 4px 13px}
  .bubble-body{font-size:13.5px}
  .b-acts{opacity:.9}
  .b-act{min-height:28px;padding:4px 10px}
  .id-bar.open{position:absolute;top:52px;left:10px;right:10px;z-index:20;grid-template-columns:1fr 1fr;gap:8px;background:var(--sf);border:1px solid var(--bd2);box-shadow:0 18px 40px rgba(0,0,0,.58)}
  .id-bar-acts{grid-column:1 / -1;justify-content:flex-end}
  .id-cancel{display:inline-flex}
}
.bb-mob-dock{display:none}
@media(max-width:680px){
  body.has-dock{padding-bottom:calc(68px + env(safe-area-inset-bottom,0px))}
  body.page-chat{padding-bottom:calc(62px + env(safe-area-inset-bottom,0px))}
  input,textarea,select{font-size:16px}
  .wrap{padding:0 12px 28px}
  .card{padding:15px}
  .bb-topbar-inner{padding:0 12px;height:54px;gap:8px}
  .brand{font-size:14.5px;gap:8px}
  .brand small{display:none}
  header.bb-topbar nav .nav-a{display:none}
  .composer{padding:8px 10px;gap:5px}
  .comp-row textarea{min-height:40px;max-height:110px;padding:9px 12px;font-size:16px}
  .comp-hint-full{display:none}
  .comp-hint-short{display:inline}
  .chat-shell{height:calc(100dvh - 54px - 62px - env(safe-area-inset-bottom,0px));min-height:320px}
  .bb-mob-dock{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;left:0;right:0;bottom:0;z-index:60;background:color-mix(in srgb,var(--sf) 94%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-top:1px solid var(--bd2);padding:5px 8px calc(5px + env(safe-area-inset-bottom,0px))}
  .bb-m-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-decoration:none;color:var(--mu);font-size:.68rem;font-weight:600;padding:6px 4px;border-radius:10px}
  .bb-m-tab.active{color:var(--tx);background:var(--sf2)}
}
@media(max-width:480px){
  #roomDesc{display:none}
  .poll-ext{display:none}
  #ownerPill{display:none!important}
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
  const bodyCls = active === "chat" ? "has-dock page-chat" : "has-dock";
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${escapeHtml(title)} — ${escapeHtml(siteName)}</title><meta name="theme-color" content="#09090B"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}"><style>${SHARED_CSS}</style></head><body class="${bodyCls}">
<header class="bb-topbar"><div class="bb-topbar-inner">
  <a class="brand" href="/">${LOGO_SVG}<span>${escapeHtml(siteName)}</span><small>Official Hub</small></a>
  <nav>
    ${navItem("/", "home", "Home")}
    ${navItem("/chat", "chat", "Chat")}
    ${navItem("/feedback", "feedback", "Feedback")}
    <button class="bb-ico-btn" id="themeBtn" type="button" aria-label="Toggle light/dark theme" title="Toggle light/dark theme"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg></button>
  </nav>
</div></header>
<div class="${wrapClass}">
${bodyHtml}
${footerHtml}
</div>
<nav class="bb-mob-dock" aria-label="Mobile navigation">
  <a class="bb-m-tab${active === "home" ? " active" : ""}" href="/"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg><span>Home</span></a>
  <a class="bb-m-tab${active === "chat" ? " active" : ""}" href="/chat"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Chat</span></a>
  <a class="bb-m-tab${active === "feedback" ? " active" : ""}" href="/feedback"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg><span>Feedback</span></a>
  <a class="bb-m-tab" href="https://github.com/SenseGamein1/BridgerDroid" target="_blank" rel="noopener noreferrer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg><span>GitHub</span></a>
</nav>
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
  _siteName: string,
  latestVer: string,
  exeUrl: string,
  apkUrl: string,
  dmgUrl: string,
  repo: string,
  nonce = "",
  totalDownloads = 0,
  stars = 0,
  origin = "https://bridgerbase.sensegamein.workers.dev",
  fullApkUrl = "",
  linuxUrl = ""
): string {
  const ver = escapeHtml(`v${latestVer}`);
  const safeExe = escapeHtml(exeUrl);
  const safeApk = escapeHtml(apkUrl);
  const safeFullApk = escapeHtml(fullApkUrl || apkUrl);
  const safeDmg = escapeHtml(dmgUrl);
  const safeLinux = escapeHtml(linuxUrl || `https://github.com/${repo}/releases/latest`);
  const safeRepo = escapeHtml(repo);
  const safeOrigin = escapeHtml(origin);
  const nonceAttr = nonce ? ` nonce="${escapeHtml(nonce)}"` : "";
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>BridgerDroid — Native Windows 10 / 11 ↔ Android Continuity</title>
  <meta name="description" content="Zero-bloat, 100% local-first open-source successor to Microsoft Phone Link for Windows 10 &amp; 11. &lt; 30 MB idle RAM, sub-5 ms USB &amp; LAN, zero-button clipboard, native Gallery, AMOLED Desk Stand, Virtual Cam (Win 10/11) &amp; Mic." />
  <meta name="theme-color" content="#09090B" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
  <meta property="og:title" content="BridgerDroid — Your Android phone, native to Windows 10 &amp; 11." />
  <meta property="og:description" content="Open-source ~30 MB RAM replacement for Microsoft Phone Link. Local TLS 1.3 over USB &amp; Ethernet, zero-button clipboard, AMOLED Desk Stand, and Web ShareDrop." />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${safeOrigin}" />
  <meta property="og:image" content="https://raw.githubusercontent.com/${safeRepo}/main/docs/screenshots/desktop-dock.png" />
  <style${nonceAttr}>
    :root{--bg:#09090B;--bg-elev:#111114;--bg-subtle:#18181B;--bg-hover:#222227;--border:rgba(255,255,255,.08);--border-strong:rgba(255,255,255,.16);--text:#FAFAFA;--text-2:#A1A1AA;--text-3:#71717A;--cta-bg:#FAFAFA;--cta-fg:#09090B;--cta-hover:#E4E4E7;--accent:#818CF8;--accent-soft:rgba(129,140,248,.13);--green:#34D399;--green-soft:rgba(52,211,153,.13);--grid-line:rgba(255,255,255,.035);--mono:"JetBrains Mono","Cascadia Code",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--sans:"Inter","Segoe UI Variable",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
    [data-theme="light"]{--bg:#FFFFFF;--bg-elev:#FAFAFA;--bg-subtle:#F4F4F5;--bg-hover:#E4E4E7;--border:rgba(9,9,11,.09);--border-strong:rgba(9,9,11,.18);--text:#09090B;--text-2:#52525B;--text-3:#71717A;--cta-bg:#09090B;--cta-fg:#FAFAFA;--cta-hover:#27272A;--accent:#4F46E5;--accent-soft:rgba(79,70,229,.1);--green:#059669;--green-soft:rgba(5,150,105,.11);--grid-line:rgba(9,9,11,.04)}
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
    body{font-family:var(--sans);background:var(--bg);color:var(--text);line-height:1.55;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;overflow-x:hidden}
    a,button{-webkit-tap-highlight-color:transparent}
    .bg-grid{position:absolute;inset:0 0 auto 0;height:480px;pointer-events:none;z-index:0;background-image:linear-gradient(to right,var(--grid-line) 1px,transparent 1px),linear-gradient(to bottom,var(--grid-line) 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:radial-gradient(ellipse 80% 75% at 50% 0%,#000 10%,transparent 80%);mask-image:radial-gradient(ellipse 80% 75% at 50% 0%,#000 10%,transparent 80%)}
    .container{width:100%;max-width:1080px;margin:0 auto;padding:0 24px;position:relative;z-index:1}
    .topbar{position:sticky;top:0;z-index:50;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--border)}
    .topbar-inner{max-width:1080px;margin:0 auto;padding:0 24px;height:58px;display:flex;align-items:center;justify-content:space-between;gap:12px}
    .brand{display:inline-flex;align-items:center;gap:9px;text-decoration:none;color:var(--text);font-weight:700;font-size:.96rem;letter-spacing:-.02em;min-width:0}
    .brand-ver{font-family:var(--mono);font-size:.7rem;font-weight:500;color:var(--text-3);padding:2px 7px;border-radius:6px;border:1px solid var(--border);background:var(--bg-elev)}
    .nav-center{display:flex;align-items:center;gap:4px}
    .nav-a{text-decoration:none;color:var(--text-2);font-size:.85rem;font-weight:500;padding:6px 12px;border-radius:8px;transition:color 140ms ease,background 140ms ease}
    .nav-a:hover{color:var(--text);background:var(--bg-subtle)}
    .nav-actions{display:flex;align-items:center;gap:8px}
    .icon-btn{width:36px;height:36px;border-radius:9px;border:1px solid var(--border);background:transparent;color:var(--text-2);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
    .icon-btn:hover{color:var(--text);background:var(--bg-subtle);border-color:var(--border-strong)}
    .nav-dl{text-decoration:none;font-size:.83rem;font-weight:600;padding:7px 14px;border-radius:9px;background:var(--cta-bg);color:var(--cta-fg);white-space:nowrap}
    .nav-dl:hover{background:var(--cta-hover)}
    .hero{padding:68px 0 36px;text-align:center}
    .release-badge{display:inline-flex;align-items:center;gap:8px;text-decoration:none;font-size:.78rem;font-weight:500;color:var(--text-2);padding:5px 12px 5px 10px;border-radius:999px;border:1px solid var(--border);background:var(--bg-elev);margin-bottom:20px;max-width:100%}
    .release-badge:hover{border-color:var(--border-strong);color:var(--text)}
    .live-dot{width:7px;height:7px;border-radius:50%;background:var(--green);flex-shrink:0}
    .hero h1{font-size:clamp(2.1rem,5.8vw,4rem);font-weight:800;letter-spacing:-.04em;line-height:1.07;max-width:16ch;margin:0 auto 16px}
    .hero-sub{font-size:clamp(.95rem,1.5vw,1.12rem);color:var(--text-2);max-width:54ch;margin:0 auto 26px}
    .hero-ctas{display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px}
    .btn-primary,.btn-secondary{display:inline-flex;align-items:center;justify-content:center;gap:9px;text-decoration:none;font-size:.92rem;font-weight:600;min-height:46px;padding:11px 22px;border-radius:11px;transition:transform 120ms ease,background 150ms ease,border-color 150ms ease}
    .btn-primary{background:var(--cta-bg);color:var(--cta-fg);border:1px solid transparent}
    .btn-primary:hover{background:var(--cta-hover);transform:translateY(-1px)}
    .btn-secondary{background:var(--bg-elev);color:var(--text);border:1px solid var(--border-strong)}
    .btn-secondary:hover{background:var(--bg-subtle);transform:translateY(-1px)}
    .hero-meta{display:flex;justify-content:center;flex-wrap:wrap;gap:6px 14px;font-size:.78rem;color:var(--text-3)}
    .hero-meta a{color:var(--text-2);text-decoration:none}.hero-meta a:hover{color:var(--text);text-decoration:underline}
    .trust-note{max-width:740px;margin:18px auto 0;padding:12px 16px;border-radius:12px;border:1px solid var(--border);background:var(--bg-elev);text-align:left;font-size:.79rem;line-height:1.5;color:var(--text-2);display:flex;align-items:flex-start;gap:11px}
    .trust-note-ico{width:28px;height:28px;border-radius:8px;background:var(--green-soft);color:var(--green);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}
    .trust-note-body{display:flex;flex-direction:column;gap:4px;min-width:0}
    .trust-note-title{font-size:.8rem;font-weight:650;color:var(--text);display:flex;flex-wrap:wrap;align-items:center;gap:6px}
    .trust-note-title span{font-family:var(--mono);font-size:.69rem;font-weight:500;color:var(--green);padding:1px 7px;border-radius:999px;background:var(--green-soft);border:1px solid rgba(52,211,153,.22)}
    .trust-note a{color:var(--text);text-decoration:underline;text-underline-offset:2px}
    .trust-note strong{color:var(--text);font-weight:600}
    .trust-note code{font-family:var(--mono);font-size:.74rem;color:var(--text);background:var(--bg-subtle);border:1px solid var(--border);padding:1px 5px;border-radius:5px}
    .showcase-wrap{margin:20px 0 48px}
    .showcase-tabs{display:flex;justify-content:center;gap:6px;margin-bottom:14px;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;scroll-snap-type:x mandatory;padding-bottom:2px}
    .showcase-tabs::-webkit-scrollbar{display:none}
    .tab-btn{font-family:var(--sans);font-size:.82rem;font-weight:500;color:var(--text-2);background:transparent;border:1px solid transparent;padding:8px 14px;border-radius:9px;cursor:pointer;white-space:nowrap;flex-shrink:0;scroll-snap-align:start;transition:all 140ms ease}
    .tab-btn:hover{color:var(--text);background:var(--bg-subtle)}
    .tab-btn.active{color:var(--text);background:var(--bg-elev);border-color:var(--border-strong)}
    .window-frame{background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:16px;overflow:hidden;box-shadow:0 22px 60px rgba(0,0,0,.42)}
    [data-theme="light"] .window-frame{box-shadow:0 18px 44px rgba(9,9,11,.08)}
    .window-bar{height:36px;padding:0 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;font-family:var(--mono);font-size:.72rem;color:var(--text-3);background:var(--bg-subtle)}
    #shotLabel{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .win-dots{display:flex;gap:6px;flex-shrink:0}.win-dots span{width:8px;height:8px;border-radius:50%;background:var(--border-strong)}
    .window-stage{background:#0B0B0D;display:flex;align-items:center;justify-content:center;padding:12px}
    .window-stage img{max-width:100%;max-height:540px;width:auto;height:auto;border-radius:10px;display:block;object-fit:contain}
    .metrics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-top:1px solid var(--border);border-bottom:1px solid var(--border);margin-bottom:64px}
    .metric{padding:22px 16px;border-right:1px solid var(--border);min-width:0}.metric:last-child{border-right:none}
    .metric-val{font-family:var(--mono);font-size:clamp(1.3rem,2.5vw,1.65rem);font-weight:700;letter-spacing:-.03em;font-variant-numeric:tabular-nums;margin-bottom:3px}
    .metric-label{font-size:.83rem;font-weight:600;color:var(--text)}.metric-sub{font-size:.76rem;color:var(--text-3);margin-top:2px}
    .section-eyebrow{font-family:var(--mono);font-size:.74rem;font-weight:600;text-transform:uppercase;letter-spacing:.08em;color:var(--accent);margin-bottom:6px}
    .section-title{font-size:clamp(1.45rem,3.2vw,2.1rem);font-weight:750;letter-spacing:-.03em;line-height:1.15;margin-bottom:8px}
    .section-desc{font-size:.94rem;color:var(--text-2);max-width:58ch;margin-bottom:24px}
    .bento{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:14px;margin-bottom:68px}
    .b-card{background:var(--bg-elev);border:1px solid var(--border);border-radius:16px;padding:24px;display:flex;flex-direction:column;justify-content:space-between;gap:18px;min-width:0;overflow-wrap:anywhere}
    .b-card:hover{border-color:var(--border-strong)}
    .span-7{grid-column:span 7}.span-5{grid-column:span 5}.span-6{grid-column:span 6}
    .b-head h3{font-size:1.04rem;font-weight:700;letter-spacing:-.02em;margin-bottom:6px}
    .b-head p{font-size:.87rem;color:var(--text-2)}
    .ram-bars{display:flex;flex-direction:column;gap:12px}.ram-row{display:flex;flex-direction:column;gap:6px}
    .ram-meta{display:flex;justify-content:space-between;font-size:.78rem;font-family:var(--mono);gap:8px}
    .ram-track{height:10px;border-radius:999px;background:var(--bg-subtle);overflow:hidden;border:1px solid var(--border)}
    .ram-fill{height:100%;border-radius:999px}.ram-fill.bd{width:10%;background:var(--green)}.ram-fill.pl{width:94%;background:var(--text-3);opacity:.45}
    .stealth-box{background:var(--bg-subtle);border:1px solid var(--border);border-radius:12px;padding:13px}
    .stealth-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;font-size:.76rem;font-family:var(--mono);color:var(--text-2)}
    .switch-btn{font-family:var(--mono);font-size:.74rem;font-weight:600;padding:5px 11px;border-radius:999px;border:1px solid var(--border-strong);background:var(--bg-elev);color:var(--text);cursor:pointer}
    .switch-btn.on{background:var(--green-soft);color:var(--green);border-color:rgba(52,211,153,.35)}
    .mock-toast{display:flex;align-items:center;gap:11px;background:var(--bg);border:1px solid var(--border-strong);border-radius:10px;padding:10px 12px}
    .toast-ico{width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:.78rem;font-weight:700;background:var(--green-soft);color:var(--green)}
    .toast-ico.hidden-ico{background:var(--bg-subtle);color:var(--text-3)}
    .toast-title{font-size:.84rem;font-weight:600;color:var(--text)}.toast-body{font-size:.78rem;color:var(--text-2)}
    .kbd-row{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:13px;border-radius:12px;background:var(--bg-subtle);border:1px solid var(--border)}
    kbd{font-family:var(--mono);font-size:.76rem;font-weight:600;padding:5px 9px;border-radius:7px;background:var(--bg);border:1px solid var(--border-strong);box-shadow:0 2px 0 var(--border);color:var(--text)}
    .kbd-desc{margin-left:auto;font-family:var(--mono);font-size:.74rem;color:var(--green)}
    .mixer-mini{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:13px;border-radius:12px;background:var(--bg-subtle);border:1px solid var(--border)}
    .ch{display:flex;flex-direction:column;align-items:center;gap:7px}
    .fader{width:100%;max-width:32px;height:54px;border-radius:8px;background:var(--bg);border:1px solid var(--border);overflow:hidden;display:flex;align-items:flex-end}
    .fader-lvl{width:100%;background:var(--accent);opacity:.85}.ch span{font-family:var(--mono);font-size:.68rem;color:var(--text-2)}
    .spec-tags{display:flex;flex-wrap:wrap;gap:6px}
    .spec-tag{font-family:var(--mono);font-size:.72rem;color:var(--text-2);padding:4px 9px;border-radius:6px;background:var(--bg-subtle);border:1px solid var(--border)}
    .compare-list{border:1px solid var(--border);border-radius:14px;overflow:hidden;background:var(--bg-elev);margin-bottom:68px}
    .cmp-row{display:grid;grid-template-columns:1.4fr 1fr 1fr;border-bottom:1px solid var(--border)}.cmp-row:last-child{border-bottom:none}
    .cmp-row.cmp-head{background:var(--bg-subtle);font-family:var(--mono);font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3);font-weight:600}
    .cmp-cell{padding:14px 18px;font-size:.87rem;min-width:0;overflow-wrap:anywhere}.cmp-bd{color:var(--green);font-family:var(--mono);font-size:.8rem;font-weight:600}.cmp-pl{color:var(--text-3);font-size:.84rem}
    .cmp-lbl{display:none;font-family:var(--mono);font-size:.68rem;text-transform:uppercase;color:var(--text-3);margin-bottom:2px}
    .hub-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:60px}
    .roadmap-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:64px}
    .rm-card{background:var(--bg-elev);border:1px solid var(--border);border-radius:16px;padding:20px 22px;display:flex;flex-direction:column;gap:10px;min-width:0;overflow-wrap:anywhere;transition:border-color 140ms ease}
    .rm-card:hover{border-color:var(--border-strong)}
    .rm-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .rm-cat{font-family:var(--mono);font-size:.69rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3)}
    .rm-status{font-family:var(--mono);font-size:.68rem;font-weight:600;padding:2px 8px;border-radius:999px;border:1px solid var(--border)}
    .rm-status.ip{background:var(--green-soft);color:var(--green);border-color:rgba(52,211,153,.28)}
    .rm-status.pl{background:var(--accent-soft);color:var(--accent);border-color:rgba(129,140,248,.28)}
    .rm-status.ex{background:var(--bg-subtle);color:var(--text-2);border-color:var(--border-strong)}
    .rm-card h3{font-size:1rem;font-weight:700;letter-spacing:-.02em}
    .rm-card p{font-size:.85rem;color:var(--text-2);line-height:1.5}
    .hub-card{background:var(--bg-elev);border:1px solid var(--border);border-radius:16px;padding:24px;display:flex;flex-direction:column;justify-content:space-between;gap:18px;min-width:0}
    .hub-card h3{font-size:1.08rem;font-weight:700;letter-spacing:-.02em;margin-bottom:6px}.hub-card p{font-size:.88rem;color:var(--text-2)}
    footer{border-top:1px solid var(--border);padding:24px 0 36px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px;font-size:.8rem;color:var(--text-3)}
    .foot-links{display:flex;gap:16px;flex-wrap:wrap}.foot-links a{color:var(--text-2);text-decoration:none}.foot-links a:hover{color:var(--text)}
    .mobile-dock{display:none}
    @media(max-width:860px){.nav-center{display:none}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.metric:nth-child(2n){border-right:none}.metric:nth-child(1),.metric:nth-child(2),.metric:nth-child(3),.metric:nth-child(4){border-bottom:1px solid var(--border)}.metric:nth-child(5){grid-column:1 / -1;border-right:none}.span-7,.span-5,.span-6{grid-column:span 12}.hub-grid,.roadmap-grid{grid-template-columns:1fr}}
    @media(max-width:680px){
      body{padding-bottom:calc(74px + env(safe-area-inset-bottom,0px))}
      .container,.topbar-inner{padding-left:14px;padding-right:14px}
      .topbar-inner{height:54px;gap:8px}.brand{font-size:.9rem;gap:7px}.brand-ver{display:none}.nav-dl{padding:6px 12px;font-size:.8rem}
      .hero{padding:26px 0 20px;text-align:left}.hero h1{margin:0 0 11px;max-width:none;font-size:clamp(1.85rem,7.8vw,2.45rem)}.hero-sub{margin:0 0 18px;font-size:.94rem}
      .hero-ctas{display:grid;grid-template-columns:1fr 1fr;gap:9px;align-items:stretch}
      .hero-ctas .btn-primary{grid-column:1 / -1;width:100%;padding:11px 16px;font-size:.91rem}
      .hero-ctas .btn-secondary{width:100%;padding:10px 8px;font-size:.82rem;gap:6px;min-height:44px;text-align:center;white-space:nowrap}
      .cta-long{display:none}
      .hero-meta{justify-content:flex-start;gap:6px 10px}
      .trust-note{margin:16px 0 0;padding:12px 13px;overflow-wrap:anywhere}
      .showcase-wrap{margin:16px 0 38px}
      .showcase-tabs{justify-content:flex-start;padding-left:2px;padding-right:16px;-webkit-mask-image:linear-gradient(to right,#000 88%,transparent 100%);mask-image:linear-gradient(to right,#000 88%,transparent 100%)}
      .window-bar span:last-child{display:none}.window-stage{padding:8px}.window-stage img{max-height:420px;border-radius:8px}
      .metrics{margin-bottom:44px}.metric{padding:14px 12px}.b-card,.hub-card,.rm-card{padding:16px 15px;border-radius:14px}.kbd-desc{margin-left:0;width:100%}
      .bento,.compare-list,.hub-grid,.roadmap-grid{margin-bottom:44px}
      .cmp-row.cmp-head{display:none}.cmp-row{grid-template-columns:1fr 1fr;gap:8px 12px;padding:12px 13px}.cmp-cell{padding:0}.cmp-feat{grid-column:1 / -1;font-weight:600;color:var(--text);font-size:.89rem}.cmp-lbl{display:block}
      .mobile-dock{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;left:0;right:0;bottom:0;z-index:60;background:color-mix(in srgb,var(--bg-elev) 94%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-top:1px solid var(--border-strong);padding:5px 8px calc(5px + env(safe-area-inset-bottom,0px))}
      .m-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-decoration:none;color:var(--text-3);font-size:.68rem;font-weight:600;padding:6px 4px;border-radius:10px}
      .m-tab.active{color:var(--text);background:var(--bg-subtle)}
      footer{padding:18px 0 18px;flex-direction:column;align-items:flex-start;gap:10px}
    }
  </style>
</head>
<body>
  <div class="bg-grid" aria-hidden="true"></div>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">
        <img src="/favicon.svg" width="24" height="24" alt="" style="border-radius:6px" />
        <span>BridgerDroid</span>
        <span class="brand-ver">${ver}</span>
      </a>
      <nav class="nav-center" aria-label="Main navigation">
        <a class="nav-a" href="#features">Features</a>
        <a class="nav-a" href="#compare">Compare</a>
        <a class="nav-a" href="#roadmap">Roadmap</a>
        <a class="nav-a" href="/chat">Community Chat</a>
        <a class="nav-a" href="/feedback">Feedback &amp; Bugs</a>
        <a class="nav-a" href="https://github.com/${safeRepo}" target="_blank" rel="noopener noreferrer">GitHub · ★ ${stars}</a>
      </nav>
      <div class="nav-actions">
        <button class="icon-btn" id="themeToggle" type="button" aria-label="Switch color theme" title="Toggle theme">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
        </button>
        <a class="nav-dl" id="topDlBtn" href="${safeExe}" rel="noopener noreferrer">Download</a>
      </div>
    </div>
  </header>
  <main class="container">
    <section class="hero">
      <a class="release-badge" href="https://github.com/${safeRepo}/releases/latest" target="_blank" rel="noopener noreferrer">
        <span class="live-dot"></span>
        <span>${ver} · Windows 10/11, macOS &amp; Android</span>
        <span aria-hidden="true">→</span>
      </a>
      <h1>Your Android phone, native to Windows&nbsp;10/11.</h1>
      <p class="hero-sub">A ~30 MB, 100% local-first open-source replacement for Microsoft Phone Link — built in Rust, Tauri v2, and Kotlin Material 3. No Microsoft account, no cloud relay, no bloat.</p>
      <div class="hero-ctas" id="heroCtas">
        <a class="btn-primary" id="winCta" href="${safeExe}" rel="noopener noreferrer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span><span class="cta-long">Download for </span>Windows 10/11</span>
        </a>
        <a class="btn-secondary" id="macCta" href="${safeDmg}" rel="noopener noreferrer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
          <span><span class="cta-long">Download for </span>macOS (.dmg)</span>
        </a>
        <a class="btn-secondary" id="apkCta" href="${safeApk}" rel="noopener noreferrer">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
          <span><span class="cta-long">Download </span>Android APK</span>
        </a>
      </div>
      <div class="hero-meta">
        <span>MIT Open Source</span><span>·</span>
        <a href="https://github.com/${safeRepo}/blob/main/obtainium.json" target="_blank" rel="noopener noreferrer">Obtainium</a><span>·</span>
        <a href="https://github.com/${safeRepo}/releases/latest" target="_blank" rel="noopener noreferrer">SHA-256</a><span>·</span>
        <a href="https://github.com/${safeRepo}/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">Privacy</a>
      </div>
      <aside class="trust-note" aria-label="Open-source security and APK verification">
        <span class="trust-note-ico" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
        </span>
        <div class="trust-note-body">
          <div class="trust-note-title">100% MIT Open Source &amp; Zero Cloud Relay <span>Play-Protect Clean Standard APK</span></div>
          <div>The default Android download is the <strong>Standard APK</strong> (zero SMS, Call, Notification Listener, or Accessibility permissions — installs cleanly without Google Play Protect blocking). Need full SMS, Notification Mirroring &amp; Auto-Clipboard? Grab the <a href="${safeFullApk}" rel="noopener noreferrer">Full APK</a> (install via USB ADB or Obtainium) or <a href="${safeLinux}" rel="noopener noreferrer">Linux (.AppImage / .deb)</a>. Every build includes <a href="https://github.com/${safeRepo}/releases/latest" target="_blank" rel="noopener noreferrer">SHA-256 checksums</a>.</div>
        </div>
      </aside>
    </section>
    <section class="showcase-wrap" aria-label="App preview">
      <div class="showcase-tabs" role="tablist">
        <button class="tab-btn active" type="button" role="tab" data-shot="dock">PC Dock &amp; Audio</button>
        <button class="tab-btn" type="button" role="tab" data-shot="deskstand">AMOLED Desk Stand</button>
        <button class="tab-btn" type="button" role="tab" data-shot="calls">Calls &amp; SMS</button>
        <button class="tab-btn" type="button" role="tab" data-shot="mirror">Mirror &amp; Cam</button>
        <button class="tab-btn" type="button" role="tab" data-shot="settings">Material You</button>
        <button class="tab-btn" type="button" role="tab" data-shot="android">Android App</button>
      </div>
      <div class="window-frame">
        <div class="window-bar">
          <div class="win-dots" aria-hidden="true"><span></span><span></span><span></span></div>
          <span id="shotLabel">Desktop · PC Dock &amp; Core Audio Mixer</span>
          <span>Live capture</span>
        </div>
        <div class="window-stage">
          <img id="shotImg" src="https://raw.githubusercontent.com/${safeRepo}/main/docs/screenshots/desktop-dock.png" alt="BridgerDroid Desktop PC Dock and Windows Core Audio Mixer" loading="eager" />
        </div>
      </div>
    </section>
    <section class="metrics" aria-label="Performance metrics">
      <div class="metric"><div class="metric-val">&lt; 30 MB</div><div class="metric-label">Idle Tray RAM</div><div class="metric-sub">0 idle WebView2 · &lt;0.05% CPU</div></div>
      <div class="metric"><div class="metric-val">&lt; 5 ms</div><div class="metric-label">USB ADB Latency</div><div class="metric-sub">3-lane QoS + LAN</div></div>
      <div class="metric"><div class="metric-val">TLS 1.3</div><div class="metric-label">100% Local Sync</div><div class="metric-sub">Pinned ECDSA P-256</div></div>
      <div class="metric"><div class="metric-val">${totalDownloads}</div><div class="metric-label">Real Downloads</div><div class="metric-sub">Verified .exe, .apk &amp; .dmg</div></div>
      <div class="metric"><div class="metric-val">${stars}</div><div class="metric-label">GitHub Stars</div><div class="metric-sub">Open-source community</div></div>
    </section>
    <section id="features">
      <div class="section-eyebrow">Architecture &amp; Craft</div>
      <h2 class="section-title">Invisible until you need it.</h2>
      <p class="section-desc">Every feature is a lazy-loaded module. Turn off what you don't use and it consumes zero RAM and zero CPU on both Windows and Android.</p>
      <div class="bento">
        <article class="b-card span-7">
          <div class="b-head"><h3>10× lighter than Microsoft Phone Link</h3><p>Hibernates WebView2 completely when minimized to tray. Clipboard sync uses event-driven Win32 hooks at &lt;0.05% idle CPU.</p></div>
          <div class="ram-bars">
            <div class="ram-row"><div class="ram-meta"><span>BridgerDroid (Tray)</span><span>&lt; 30 MB</span></div><div class="ram-track"><div class="ram-fill bd"></div></div></div>
            <div class="ram-row"><div class="ram-meta"><span>Microsoft Phone Link</span><span>~310 MB</span></div><div class="ram-track"><div class="ram-fill pl"></div></div></div>
          </div>
        </article>
        <article class="b-card span-5">
          <div class="b-head"><h3>Ultra-Private Stealth Toasts</h3><p>1-click Meeting Mode &amp; Stealth Toasts with strict single-alert dedupe. Tap below to test Stealth Mode live.</p></div>
          <div class="stealth-box">
            <div class="stealth-bar"><span>Popup Preview</span><button class="switch-btn" id="stealthDemoBtn" type="button">Stealth: OFF</button></div>
            <div class="mock-toast"><div class="toast-ico" id="toastIco">WA</div><div><div class="toast-title" id="toastTitle">WhatsApp · Alex</div><div class="toast-body" id="toastBody">Are we still on for 7 PM?</div></div></div>
          </div>
        </article>
        <article class="b-card span-5">
          <div class="b-head"><h3>Zero-Button Clipboard &amp; OTP</h3><p>Copy text or images on either device and it syncs instantly. Local Android OTP detection auto-types straight into Windows.</p></div>
          <div class="kbd-row"><kbd>Ctrl</kbd><span>+</span><kbd>Shift</kbd><span>+</span><kbd>V</kbd><span class="kbd-desc">Auto-type OTP</span></div>
        </article>
        <article class="b-card span-7">
          <div class="b-head"><h3>AMOLED Desk Stand &amp; Core Audio Mixer</h3><p>Immersive landscape desk HUD with live CPU/RAM sparklines, physical per-app Windows volume sliders, and 1-tap Headphones ↔ Speakers switching.</p></div>
          <div class="mixer-mini" aria-hidden="true">
            <div class="ch"><div class="fader"><div class="fader-lvl" style="height:68%"></div></div><span>Master</span></div>
            <div class="ch"><div class="fader"><div class="fader-lvl" style="height:85%"></div></div><span>Chrome</span></div>
            <div class="ch"><div class="fader"><div class="fader-lvl" style="height:44%"></div></div><span>Spotify</span></div>
            <div class="ch"><div class="fader"><div class="fader-lvl" style="height:92%"></div></div><span>Discord</span></div>
          </div>
        </article>
        <article class="b-card span-6">
          <div class="b-head"><h3>Virtual Cam, RNNoise Mic &amp; Mirroring</h3><p>Zoomable Windows 10 &amp; 11 Virtual Camera, denoised Phone Mic, 1-tap Wireless Headset Mode, Multi Control, and hardware Screen Mirroring w/ PiP.</p></div>
          <div class="spec-tags"><span class="spec-tag">Virtual Camera</span><span class="spec-tag">Pure-Rust RNNoise</span><span class="spec-tag">AudioRelay</span><span class="spec-tag">WebCodecs H.264</span><span class="spec-tag">Multi Control</span></div>
        </article>
        <article class="b-card span-6">
          <div class="b-head"><h3>Native Gallery &amp; Web ShareDrop</h3><p>Browse 6,000+ MediaStore photos with Windows OCR &amp; drag-out — plus a 1-click LAN QR portal for any iPhone, iPad, Mac, or Linux guest.</p></div>
          <div class="spec-tags"><span class="spec-tag">MediaStore Direct</span><span class="spec-tag">Windows OCR</span><span class="spec-tag">iOS &amp; macOS Ready</span><span class="spec-tag">Zero Install QR</span><span class="spec-tag">.bprofile Sync</span></div>
        </article>
      </div>
    </section>
    <section id="compare">
      <div class="section-eyebrow">Comparison</div>
      <h2 class="section-title">BridgerDroid vs. Phone Link</h2>
      <p class="section-desc">Built natively around Windows 10 / 11 and Android without cloud lock-in.</p>
      <div class="compare-list">
        <div class="cmp-row cmp-head"><div class="cmp-cell">Capability</div><div class="cmp-cell">BridgerDroid</div><div class="cmp-cell">Phone Link</div></div>
        <div class="cmp-row"><div class="cmp-cell cmp-feat">Desktop idle tray RAM</div><div class="cmp-cell cmp-bd"><span class="cmp-lbl">BridgerDroid</span>< 30 MB (0 WebView2)</div><div class="cmp-cell cmp-pl"><span class="cmp-lbl">Phone Link</span>180 – 350+ MB</div></div>
        <div class="cmp-row"><div class="cmp-cell cmp-feat">Account or cloud required</div><div class="cmp-cell cmp-bd"><span class="cmp-lbl">BridgerDroid</span>None (Local TLS 1.3)</div><div class="cmp-cell cmp-pl"><span class="cmp-lbl">Phone Link</span>Microsoft Account</div></div>
        <div class="cmp-row"><div class="cmp-cell cmp-feat">USB low-latency &amp; Ethernet PCs</div><div class="cmp-cell cmp-bd"><span class="cmp-lbl">BridgerDroid</span>&lt;5 ms USB + LAN</div><div class="cmp-cell cmp-pl"><span class="cmp-lbl">Phone Link</span>No USB mode</div></div>
        <div class="cmp-row"><div class="cmp-cell cmp-feat">PC mouse &amp; keyboard → Phone</div><div class="cmp-cell cmp-bd"><span class="cmp-lbl">BridgerDroid</span>Any Windows 10 / 11 PC</div><div class="cmp-cell cmp-pl"><span class="cmp-lbl">Phone Link</span>Galaxy Book only</div></div>
        <div class="cmp-row"><div class="cmp-cell cmp-feat">Virtual Cam, Mic, Desk Stand &amp; Mixer</div><div class="cmp-cell cmp-bd"><span class="cmp-lbl">BridgerDroid</span>Win 10 &amp; 11 · Built-in</div><div class="cmp-cell cmp-pl"><span class="cmp-lbl">Phone Link</span>Not included</div></div>
        <div class="cmp-row"><div class="cmp-cell cmp-feat">iPhone / Mac / Linux guest file drop</div><div class="cmp-cell cmp-bd"><span class="cmp-lbl">BridgerDroid</span>Built-in ShareDrop</div><div class="cmp-cell cmp-pl"><span class="cmp-lbl">Phone Link</span>Not included</div></div>
      </div>
    </section>
    <section id="roadmap" aria-label="Future goals and roadmap">
      <div class="section-eyebrow">Future Projects &amp; Roadmap</div>
      <h2 class="section-title">What we're building next.</h2>
      <p class="section-desc">Combining the best of extended displays, PC Remote (Monect), KDE Connect, and native Linux/Apple continuity — still zero-bloat, local-first, and open source. Vote or pitch ideas on <a href="/feedback" style="color:var(--text);text-decoration:underline;text-underline-offset:2px">Feedback &amp; Roadmap</a>.</p>
      <div class="roadmap-grid">
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Wireless Display</span><span class="rm-status ip">Live &amp; Expanding</span></div>
          <h3>True Extended 2nd Monitor Driver</h3>
          <p>Zero-driver PC Second Screen (mirror + touch-to-click) shipped in <code>v3.7.0</code> (plus <code>v3.8.2</code> HKLM Virtual Cam fix, interactive mirroring &amp; Android theming). Next: Windows Indirect Display Driver (IDD) for a true extended 2nd desktop with 60 fps H.264/HEVC, stylus pressure &amp; auto DPI matching.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Linux Desktop</span><span class="rm-status ip">In Progress</span></div>
          <h3>Full Wayland &amp; PipeWire Parity</h3>
          <p>Native remote input via <code>libei</code> / <code>xdg-desktop-portal</code>, PipeWire screen &amp; audio streaming, polished tray integration, plus Flatpak and AUR packages alongside <code>.AppImage</code> and <code>.deb</code>.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Security &amp; Distribution</span><span class="rm-status ip">In Progress</span></div>
          <h3>Free Code Signing &amp; Store Channels</h3>
          <p>Automated open-source signing (eliminating Windows SmartScreen &amp; macOS Gatekeeper warnings), reproducible F-Droid / IzzyOnDroid builds, plus official Winget, Scoop &amp; Homebrew packages.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">PC Remote &amp; Gaming</span><span class="rm-status pl">Planned</span></div>
          <h3>Virtual Xbox Gamepad, Gyro &amp; Air-Mouse</h3>
          <p>Monect-style customizable Xbox/XInput controller layouts on your phone, gyroscope steering wheel, racing pedals, laser pointer air-mouse, and low-latency game key-mapping macros (building on our PPT Presenter Remote).</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Multi-Device Control</span><span class="rm-status pl">Planned</span></div>
          <h3>Cross-OS Unify Control &amp; Mesh</h3>
          <p>Push your cursor effortlessly off any screen edge across Windows, Linux, macOS, phones, and tablets — sharing clipboard, drag-drop files, and encrypted LAN <code>.bprofile</code> sync across multiple PCs.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Apple Ecosystem</span><span class="rm-status pl">Planned</span></div>
          <h3>Native iOS / iPadOS &amp; macOS Polish</h3>
          <p>Dedicated SwiftUI companion for iPhone &amp; iPad (Local Network pairing, Handoff clipboard, Share Sheet &amp; Desk Stand) alongside full ScreenCaptureKit &amp; CoreAudio parity on macOS.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Community &amp; Decks</span><span class="rm-status pl">Planned</span></div>
          <h3>BridgerBase .bdeck Marketplace</h3>
          <p>One-click browse, preview &amp; install community-made PC Dock decks for OBS, VS Code, Premiere, DaVinci Resolve, Spotify &amp; gaming right inside BridgerDroid.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Wireless &amp; Power</span><span class="rm-status pl">Planned</span></div>
          <h3>Wireless ADB Auto-Pair &amp; BLE Wake</h3>
          <p>Automatic mDNS QR wireless ADB setup without cables, Bluetooth Low Energy proximity auto-unlock/lock, and seamless Tailscale / WireGuard remote continuity.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Camera &amp; Creator Pro</span><span class="rm-status ex">Exploring</span></div>
          <h3>Hardware H.264 Webcam &amp; NDI Output</h3>
          <p>Upgrading our live two-way Camera Studio (zoom, filters, 30 fps) with H.264 hardware transport, optional local background blur, and direct OBS / NDI stream output.</p>
        </article>
        <article class="rm-card">
          <div class="rm-top"><span class="rm-cat">Offline &amp; Next-Gen</span><span class="rm-status ex">Exploring</span></div>
          <h3>Bluetooth HID, Offline Dictation &amp; Wear OS</h3>
          <p>Driverless Bluetooth HID mouse/keyboard (works on BIOS, TVs &amp; locked PCs), 100% local on-device voice-to-PC typing (<code>Whisper.cpp</code>), low-latency AV1/H.265 streaming, and Wear OS quick tiles.</p>
        </article>
      </div>
    </section>
    <section aria-label="Community and feedback">
      <div class="section-eyebrow">BridgerBase Community</div>
      <h2 class="section-title">Talk to users or ping the creator.</h2>
      <p class="section-desc">Zero accounts, zero tracking cookies — built on Cloudflare D1 so bug reports and ideas never get lost.</p>
      <div class="hub-grid">
        <div class="hub-card"><div><h3>Community Chat &amp; .bdeck Sharing</h3><p>Pick a nickname and join <strong>#general</strong>, <strong>#help-and-setup</strong>, <strong>#deck-sharing</strong>, or <strong>#feature-ideas</strong> with replies and 1-click deck cards.</p></div><div><a class="btn-secondary" href="/chat">Open Community Chat →</a></div></div>
        <div class="hub-card"><div><h3>Bug Reports, Crashes &amp; Roadmap</h3><p>Hit a quirk on your phone OEM or want a feature? Paste a redacted crash log or suggestion — alerts go straight to the maintainer's phone.</p></div><div><a class="btn-secondary" href="/feedback">Submit Feedback →</a></div></div>
      </div>
    </section>
    <footer>
      <span>BridgerDroid · Shreyansh Mishra · MIT License</span>
      <div class="foot-links">
        <a href="https://github.com/${safeRepo}" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="https://github.com/${safeRepo}/releases/latest" target="_blank" rel="noopener noreferrer">Releases</a>
        <a href="https://github.com/${safeRepo}/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">Privacy</a>
        <a href="/admin">Admin</a>
      </div>
    </footer>
  </main>
  <nav class="mobile-dock" aria-label="Mobile navigation">
    <a class="m-tab active" href="/"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg><span>Home</span></a>
    <a class="m-tab" href="/chat"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Chat</span></a>
    <a class="m-tab" href="/feedback"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg><span>Feedback</span></a>
    <a class="m-tab" href="https://github.com/${safeRepo}" target="_blank" rel="noopener noreferrer"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg><span>GitHub</span></a>
  </nav>
  <script${nonceAttr}>
    (function(){
      var root=document.documentElement,themeKey="bridgerbase_theme";
      var saved=localStorage.getItem(themeKey)||localStorage.getItem("bb_theme");
      if(saved==="light"||saved==="dark")root.setAttribute("data-theme",saved);
      var themeBtn=document.getElementById("themeToggle");
      if(themeBtn){themeBtn.addEventListener("click",function(){var next=root.getAttribute("data-theme")==="light"?"dark":"light";root.setAttribute("data-theme",next);localStorage.setItem(themeKey,next);});}
      var day=new Date().toISOString().slice(0,10),k="bb_v_home",uniq=sessionStorage.getItem(k)!==day?1:0;
      sessionStorage.setItem(k,day);
      fetch("/v1/visit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({page:"home",unique:uniq})}).catch(function(){});
      var ua=navigator.userAgent||"";
      var isAndroid=/Android/i.test(ua);
      var isMac=/Macintosh|Mac OS X/i.test(ua)&&!/iPhone|iPad|iPod/i.test(ua);
      var winCta=document.getElementById("winCta"),macCta=document.getElementById("macCta"),apkCta=document.getElementById("apkCta"),heroCtas=document.getElementById("heroCtas"),topDlBtn=document.getElementById("topDlBtn");
      if(isAndroid&&winCta&&apkCta&&heroCtas){
        apkCta.className="btn-primary";winCta.className="btn-secondary";
        heroCtas.insertBefore(apkCta,winCta);
        if(topDlBtn){topDlBtn.href=apkCta.href;topDlBtn.textContent="Get APK";}
      }else if(isMac&&winCta&&macCta&&heroCtas){
        macCta.className="btn-primary";winCta.className="btn-secondary";
        heroCtas.insertBefore(macCta,winCta);
        if(topDlBtn){topDlBtn.href=macCta.href;topDlBtn.textContent="Get macOS";}
      }
      var base="https://raw.githubusercontent.com/${safeRepo}/main/docs/screenshots/";
      var shots={
        dock:{file:"desktop-dock.png",label:"Desktop · PC Dock & Core Audio Mixer"},
        deskstand:{file:"android-deskstand.png",label:"Android · Immersive AMOLED Desk Stand"},
        calls:{file:"desktop-calls.png",label:"Desktop · Calls, SMS & Find My Phone"},
        mirror:{file:"desktop-mirror.png",label:"Desktop · Mirroring, Virtual Cam & Mic"},
        settings:{file:"desktop-settings.png",label:"Desktop · Material You & Automation"},
        android:{file:"android-home.png",label:"Android · Material 3 Companion App"}
      };
      var shotImg=document.getElementById("shotImg"),shotLabel=document.getElementById("shotLabel"),tabBtns=document.querySelectorAll(".tab-btn");
      function selectShot(key){
        if(!shots[key]||!shotImg||!shotLabel)return;
        tabBtns.forEach(function(b){b.classList.toggle("active",b.getAttribute("data-shot")===key);});
        shotImg.src=base+shots[key].file;shotImg.alt=shots[key].label;shotLabel.textContent=shots[key].label;
      }
      tabBtns.forEach(function(btn){btn.addEventListener("click",function(){selectShot(btn.getAttribute("data-shot"));});});
      if(isAndroid)selectShot("deskstand");
      var stealthOn=false,stealthBtn=document.getElementById("stealthDemoBtn"),toastIco=document.getElementById("toastIco"),toastTitle=document.getElementById("toastTitle"),toastBody=document.getElementById("toastBody");
      if(stealthBtn&&toastIco&&toastTitle&&toastBody){stealthBtn.addEventListener("click",function(){stealthOn=!stealthOn;stealthBtn.textContent=stealthOn?"Stealth: ON":"Stealth: OFF";stealthBtn.classList.toggle("on",stealthOn);toastIco.classList.toggle("hidden-ico",stealthOn);toastIco.textContent=stealthOn?"●":"WA";toastTitle.textContent=stealthOn?"1 new notification":"WhatsApp · Alex";toastBody.textContent=stealthOn?"Sender & logo hidden on screen":"Are we still on for 7 PM?";});}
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
    <div id="roomBar" class="room-bar">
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
      <div class="chat-head-info">
        <div style="font-weight:750;font-size:15.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" id="roomTitle">#general</div>
        <div class="mu" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" id="roomDesc">Say hi, share setups &amp; Windows/Android tips</div>
      </div>
      <div class="chips" style="flex-shrink:0;flex-wrap:nowrap">
        <button class="chip mob-id-btn" id="mobIdBtn" type="button">Nickname</button>
        <span class="pill ac" id="ownerPill" style="display:none">Owner Mode</span>
        <span class="pill ok" id="pollPill"><span class="dot"></span><span>Live<span class="poll-ext"> · 5s</span></span></span>
      </div>
    </div>
    <div class="chat-pin" id="pinBanner"></div>
    <div class="id-bar" id="idBar">
      <div><label style="margin:0 0 4px">Nickname (max 36)</label><input id="nick" maxlength="36" placeholder="Your nickname"></div>
      <div><label style="margin:0 0 4px">Device Tag (max 48)</label><input id="dtag" maxlength="48" placeholder="Galaxy S23 · Win11"></div>
      <div class="id-bar-acts">
        <button class="btn out sm id-cancel" id="cancelIdBtn" type="button">Close</button>
        <button class="btn sm tonal" id="saveIdBtn" type="button">Save</button>
      </div>
    </div>
    <div class="chat-feed" id="feed"></div>

    <div class="composer">
      <div id="replyBar" class="reply-bar"></div>
      <div id="chatErr" class="banner err" style="display:none;margin:0;padding:8px 12px;font-size:12px"></div>
      <input class="hp" id="hpSite" tabindex="-1" autocomplete="off" placeholder="Leave blank">
      <div class="comp-row">
        <textarea id="msgText" maxlength="2000" rows="1" placeholder="Message #general..."></textarea>
        <button class="btn" id="sendBtn" type="button" style="height:42px;padding:0 18px;flex-shrink:0">Send</button>
      </div>
      <div class="comp-foot">
        <span class="comp-hint-full">Anti-spam PoW active · Max 1 msg / 5s · No account required</span>
        <span class="comp-hint-short">PoW · 1 msg / 5s</span>
        <span class="num" id="chatCount">0 / 2000</span>
      </div>
    </div>
  </section>
</div>`;
  const js = `
let room = 'general', sinceId = 0, replyTo = null, replyPreview = '', timer = null, isOwner = false;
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
  document.getElementById('sideWho').textContent = n || (isOwner ? 'Shreyansh' : 'Pick nickname');
  document.getElementById('sideDev').textContent = d || (isOwner ? 'Maintainer' : 'Optional device tag');
  document.getElementById('mobIdBtn').textContent = n ? n.slice(0,12) : 'Nickname';
  if(!n && !isOwner) idBar.classList.add('open');
  else if(!n && isOwner) idBar.classList.remove('open');
}
syncIdUi();
fetch('/v1/me', {cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{
  if(d && d.is_owner){
    isOwner = true;
    document.getElementById('ownerPill').style.display = 'inline-flex';
    syncIdUi();
    document.querySelectorAll('.msg-row.creator').forEach(row=>row.classList.add('me'));
  }
}).catch(()=>{});
document.getElementById('editIdBtn').onclick = ()=>idBar.classList.toggle('open');
document.getElementById('mobIdBtn').onclick = ()=>idBar.classList.toggle('open');
document.getElementById('cancelIdBtn').onclick = ()=>idBar.classList.remove('open');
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
  const isMe = m.is_creator ? isOwner : (myNick && String(m.nickname||'').trim().toLowerCase() === myNick);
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
      const empty = el('div', 'mu'); empty.style.margin='auto'; empty.style.textAlign='center'; empty.style.padding='24px 16px';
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
    btn.scrollIntoView({behavior:'smooth',inline:'center',block:'nearest'});
    room = btn.dataset.room;
    document.getElementById('roomTitle').textContent = '#' + room;
    document.getElementById('roomDesc').textContent = btn.dataset.desc || '';
    msgEl.placeholder = 'Message #' + room + '...';
    poll(true);
  });
});

document.getElementById('sendBtn').addEventListener('click', async ()=>{
  showErr('');
  const nick = (nickEl.value || localStorage.getItem('bb_nick') || (isOwner ? 'Shreyansh' : '')).trim();
  const dtag = (dtagEl.value || localStorage.getItem('bb_dtag') || (isOwner ? 'Maintainer' : '')).trim();
  const msg = msgEl.value.trim();
  if(!nick){ idBar.classList.add('open'); nickEl.focus(); showErr('Pick a nickname first to start chatting.'); return; }
  if(!msg){ return; }
  if(nickEl.value.trim()){
    localStorage.setItem('bb_nick', nick.slice(0,36));
    localStorage.setItem('bb_dtag', dtagEl.value.trim().slice(0,48));
  }
  syncIdUi();
  idBar.classList.remove('open');
  const btn = document.getElementById('sendBtn'); btn.disabled = true; btn.textContent = '...';
  try {
    const ch = String(Math.floor(Date.now()/10000));
    const nonce = await solvePow(ch);
    const r = await fetch('/v1/chat', {
      method:'POST',
      headers:{'Content-Type':'application/json','X-Session-Token':getToken()},
      body: JSON.stringify({room, nickname:nick.slice(0,36), device_tag:dtag.slice(0,48), body:msg, reply_to_id:replyTo, hp:document.getElementById('hpSite').value, pow_c:ch, pow_n:nonce})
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
document.addEventListener('visibilitychange', ()=>{
  const p = document.getElementById('pollPill');
  if(p && p.lastElementChild) p.lastElementChild.textContent = document.hidden ? 'Paused' : 'Live';
});
if(window.visualViewport){
  const shell = document.querySelector('.chat-shell');
  const fitChat = ()=>{
    if(!shell || window.innerWidth > 680) { if(shell) shell.style.height=''; return; }
    const kbdOpen = window.visualViewport.height < window.innerHeight - 120;
    const dockH = kbdOpen ? 0 : 62;
    const h = Math.max(240, window.visualViewport.height - 54 - dockH);
    shell.style.height = h + 'px';
    if(kbdOpen) document.body.style.paddingBottom = '0px';
    else document.body.style.paddingBottom = '';
    const dock = document.querySelector('.bb-mob-dock');
    if(dock) dock.style.display = kbdOpen ? 'none' : '';
    feed.scrollTop = feed.scrollHeight;
  };
  window.visualViewport.addEventListener('resize', fitChat);
  window.addEventListener('resize', fitChat);
}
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
    <textarea id="fbCrash" maxlength="20000" style="min-height:120px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px" placeholder="From Android More → Copy Report or Desktop Health → Copy Redacted Report"></textarea>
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
const PLANNED_ROADMAP = [
  { category: 'display', status: 'in-progress', message: 'True Extended 2nd Monitor Driver (Windows IDD) — upgrading live v3.7.0 PC Second Screen with 60 fps H.264/HEVC, stylus pressure & auto DPI matching' },
  { category: 'linux', status: 'in-progress', message: 'Full Wayland remote input (libei / xdg-desktop-portal), PipeWire screen & audio streaming, Flatpak & AUR packages' },
  { category: 'security', status: 'in-progress', message: 'Free open-source code signing for Windows & macOS installers + reproducible F-Droid / IzzyOnDroid, Winget, Scoop & Homebrew channels' },
  { category: 'pc-remote', status: 'planned', message: 'Monect-style virtual Xbox/XInput gamepad, gyroscope steering wheel, racing pedals, laser air-mouse & customizable gaming macro layouts' },
  { category: 'control', status: 'planned', message: 'Cross-OS Unify Control & Multi-PC Mesh: glide mouse, keyboard, clipboard & drag-drop files seamlessly across Windows, Linux, macOS, phones & tablets' },
  { category: 'community', status: 'planned', message: 'BridgerBase .bdeck Marketplace: browse, preview & 1-click install OBS, VS Code, Premiere, DaVinci & gaming decks' },
  { category: 'ios/macos', status: 'planned', message: 'Native SwiftUI iOS & iPadOS companion app + full macOS ScreenCaptureKit & CoreAudio parity' },
  { category: 'wireless', status: 'planned', message: 'Wireless ADB auto-pair via mDNS QR, BLE proximity wake/auto-lock & seamless Tailscale/WireGuard remote continuity' },
  { category: 'creator-pro', status: 'exploring', message: 'Hardware H.264 webcam transport, optional local background blur & OBS / NDI output' },
  { category: 'exploring', status: 'exploring', message: 'Driverless Bluetooth HID mode (offline/BIOS/TV control), 100% local Whisper.cpp voice-to-PC dictation, AV1/H.265 streaming & Wear OS quick tiles' }
];
fetch('/v1/roadmap').then(r=>r.json()).then(d=>{
  const box = document.getElementById('roadmap'); box.replaceChildren();
  const items = [...(d.items || []), ...PLANNED_ROADMAP];
  for(const it of items){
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
<div class="card" id="loginCard" style="max-width:440px;margin:44px auto;text-align:center;padding:28px 26px">
  <div class="adm-lock-ico" aria-hidden="true">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
  </div>
  <h2 style="margin:0 0 6px;letter-spacing:-.02em">Owner Protected Console</h2>
  <p class="mu" style="margin:0 0 16px;font-size:12.5px">Restricted exclusively to the ${escapeHtml(siteName)} owner. Uses constant-time verification, HMAC-SHA256 HttpOnly cookie, CSRF Origin lock &amp; 5-attempt / 15m lockout.</p>
  <div class="chips" style="justify-content:center;margin-bottom:14px">
    <span class="pill ok">CSRF Locked</span>
    <span class="pill ac">HttpOnly Cookie</span>
    <span class="pill">No-Index</span>
  </div>
  <div id="loginErr" class="banner err" style="display:none;text-align:left"></div>
  <label style="text-align:left">Owner Secret (ADMIN_SECRET)</label>
  <input id="admPass" type="password" autocomplete="current-password" placeholder="Enter owner admin secret">
  <div style="margin-top:14px"><button class="btn" id="loginBtn" type="button" style="width:100%">Unlock Owner Console</button></div>
</div>
<div id="dashWrap" style="display:none">
  <div class="adm-head">
    <div>
      <div class="chips" style="margin-bottom:4px">
        <span class="pill ok"><span class="dot"></span>Owner Protected</span>
        <span class="pill ac">Live Edge Console</span>
      </div>
      <h2 style="margin:0;letter-spacing:-.02em">${escapeHtml(siteName)} Analytics &amp; Moderation</h2>
    </div>
    <div class="chips">
      <button class="btn out sm" id="refreshBtn" type="button">Refresh</button>
      <button class="btn out sm" id="logoutBtn" type="button">Sign Out</button>
    </div>
  </div>
  <div class="adm-tabs" role="tablist" id="admTabBar">
    <button class="adm-tab active" data-tab="overview" type="button">Overview</button>
    <button class="adm-tab" data-tab="alerts" type="button">Alerts</button>
    <button class="adm-tab" data-tab="inbox" type="button">Inbox</button>
    <button class="adm-tab" data-tab="moderation" type="button">Moderation</button>
  </div>
  <div class="adm-panel active" id="panel-overview">
    <div class="grid" id="kpiGrid"></div>
    <div class="grid" id="channelGrid" style="margin-top:12px"></div>
    <div class="grid2" style="margin-top:14px">
      <div class="card"><h3 style="margin:0 0 8px">30-Day App DAU Trend</h3><div id="dauChart"></div></div>
      <div class="card"><h3 style="margin:0 0 8px">30-Day Website Visitors</h3><div id="siteChart"></div></div>
    </div>
    <div class="grid2">
      <div class="card"><h3 style="margin:0 0 8px">Version Adoption (7d)</h3><div id="verBars"></div></div>
      <div class="card"><h3 style="margin:0 0 8px">Real Downloads per Release</h3><div id="perVerBox"></div></div>
    </div>
  </div>
  <div class="adm-panel" id="panel-alerts">
    <div class="card"><h3 style="margin:0 0 8px">Live Owner Alert Toggles (Zero Redeploys)</h3><div id="alertControls"></div></div>
  </div>
  <div class="adm-panel" id="panel-inbox">
    <div class="card">
      <div class="row" style="border:0;padding:0 0 10px">
        <div class="chips"><h3 style="margin:0">Unified Feedback &amp; Crash Inbox</h3><span class="pill ac" id="inboxCount">0</span></div>
        <div class="chips"><button class="btn out sm" id="expJsonBtn" type="button">Export JSON</button><button class="btn out sm" id="expCsvBtn" type="button">Export CSV</button></div>
      </div>
      <div class="grid3" style="margin-bottom:10px">
        <input id="inboxSearch" placeholder="Search message, device, contact, #id...">
        <select id="inboxCatFilter"><option value="all">All Categories</option><option value="crash">Crash</option><option value="bug">Bug</option><option value="feature">Feature</option><option value="help">Help / Question</option><option value="praise">Praise</option></select>
        <select id="inboxStatusFilter"><option value="all">All Statuses</option><option value="new">New</option><option value="replied">Replied</option><option value="fixed">Fixed</option></select>
      </div>
      <div id="inbox"></div>
    </div>
  </div>
  <div class="adm-panel" id="panel-moderation">
    <div class="card">
      <h3 style="margin:0 0 8px">Chat Moderation &amp; Verified Creator Reply</h3>
      <div class="grid2" style="margin-bottom:8px">
        <select id="modRoom"><option value="general">#general</option><option value="help-and-setup">#help-and-setup</option><option value="deck-sharing">#deck-sharing</option><option value="feature-ideas">#feature-ideas</option></select>
        <input id="creatorText" maxlength="2000" placeholder="Post reply with verified Creator badge (max 2,000 chars)...">
      </div>
      <button class="btn sm tonal" id="creatorSend" type="button">Post as Creator</button>
      <div id="modList" style="margin-top:12px"></div>
    </div>
  </div>
</div>`;
  const js = `
let lastData = null;
document.querySelectorAll('#admTabBar .adm-tab').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('#admTabBar .adm-tab').forEach(b=>b.classList.remove('active'));
    document.querySelectorAll('.adm-panel').forEach(p=>p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('panel-'+btn.dataset.tab)?.classList.add('active');
  });
});
function sparkSvg(points, color){
  if(!points || points.length===0) return el('div','mu','No data yet.');
  const max = Math.max(1, ...points.map(p=>p.v));
  const w=380, h=132, pad=12;
  const ns = 'http://www.w3.org/2000/svg';
  const wrap = el('div','chart-box');
  const meta = el('div','chart-meta');
  meta.appendChild(el('span','', (points[0]?.date||'') + ' → ' + (points[points.length-1]?.date||'')));
  meta.appendChild(el('span','', 'Peak: ' + max));
  wrap.appendChild(meta);
  const svg = document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 '+w+' '+h); svg.setAttribute('class','chart-svg');
  [0.25, 0.5, 0.75, 1].forEach(f=>{
    const y = h - pad - f*(h-pad*2);
    const gl = document.createElementNS(ns,'line');
    gl.setAttribute('x1', String(pad)); gl.setAttribute('x2', String(w-pad));
    gl.setAttribute('y1', y.toFixed(1)); gl.setAttribute('y2', y.toFixed(1));
    gl.setAttribute('stroke','rgba(255,255,255,0.07)'); gl.setAttribute('stroke-width','1');
    svg.appendChild(gl);
  });
  const coords = points.map((p,i)=>{
    const x = pad + (points.length===1 ? (w-pad*2)/2 : i*(w-pad*2)/(points.length-1));
    const y = h - pad - (p.v/max)*(h-pad*2);
    return {x, y, p};
  });
  const lineD = coords.map((c,i)=>(i===0?'M':'L')+c.x.toFixed(1)+','+c.y.toFixed(1)).join(' ');
  const areaD = lineD + ' L'+coords[coords.length-1].x.toFixed(1)+','+(h-pad)+' L'+coords[0].x.toFixed(1)+','+(h-pad)+' Z';
  const area = document.createElementNS(ns,'path');
  area.setAttribute('d', areaD); area.setAttribute('fill', color); area.setAttribute('fill-opacity','0.14');
  svg.appendChild(area);
  const path = document.createElementNS(ns,'path');
  path.setAttribute('d', lineD); path.setAttribute('fill','none'); path.setAttribute('stroke',color); path.setAttribute('stroke-width','2.4');
  path.setAttribute('stroke-linecap','round'); path.setAttribute('stroke-linejoin','round');
  svg.appendChild(path);
  coords.forEach(c=>{
    const dot = document.createElementNS(ns,'circle');
    dot.setAttribute('cx', c.x.toFixed(1)); dot.setAttribute('cy', c.y.toFixed(1));
    dot.setAttribute('r', points.length <= 16 ? '3.5' : '2.2'); dot.setAttribute('fill', color);
    const tip = document.createElementNS(ns,'title');
    tip.textContent = (c.p.date||'') + ': ' + c.p.v;
    dot.appendChild(tip);
    svg.appendChild(dot);
  });
  wrap.appendChild(svg);
  return wrap;
}
function makeSwitch(label, val, onToggle, badge){
  const r = el('div','row');
  const left = el('div','chips');
  left.appendChild(el('span','',label));
  if(badge !== undefined){
    left.appendChild(el('span','pill'+(badge?' ok':''),badge?'Configured':'Not Set'));
  }
  r.appendChild(left);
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
  const openNew = (d.feedback||[]).filter(f=>f.status==='new').length;
  [
    ['Real Downloads (.exe / .apk)', (snap.exe_downloads||0)+' / '+(snap.apk_downloads||0)],
    ["Today's App DAU", String(d.dau_today||0)],
    ['7-Day Avg DAU', String(d.dau_7d_avg||0)],
    ['Site Visitors (Today / 7d)', (d.site_today||0)+' / '+(d.site_7d||0)],
    ['New Installs (Today)', String(d.new_today||0)],
    ['Unread Inbox / Stars', openNew+' / '+(snap.stars||0)]
  ].forEach(([l,v])=>{ const k=el('div','kpi'); k.appendChild(el('div','lbl',l)); k.appendChild(el('div','val',v)); kg.appendChild(k); });

  const cg = document.getElementById('channelGrid'); cg.replaceChildren();
  const as = d.alert_settings || {};
  const chCfg = d.channels_configured || {};
  const chStatus = (cfg, on)=> !cfg ? 'Not Set' : (as.master_enabled && on ? 'Active' : 'Paused');
  [
    ['Alert Master', as.master_enabled ? 'Online' : 'Muted', !!as.master_enabled],
    ['ntfy.sh Push', chStatus(chCfg.ntfy, as.ntfy_enabled), !!(chCfg.ntfy && as.master_enabled && as.ntfy_enabled)],
    ['WhatsApp', chStatus(chCfg.wa, as.wa_enabled), !!(chCfg.wa && as.master_enabled && as.wa_enabled)],
    ['Telegram / Discord', chStatus(chCfg.extra, as.extra_enabled), !!(chCfg.extra && as.master_enabled && as.extra_enabled)]
  ].forEach(([l,v,ok])=>{
    const k=el('div','kpi');
    k.appendChild(el('div','lbl',l));
    const badge = el('span','pill'+(ok?' ok':''),v); badge.style.marginTop='6px'; badge.style.display='inline-flex';
    k.appendChild(badge);
    cg.appendChild(k);
  });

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
      const tw = el('div','tbl-scroll'); tw.appendChild(tbl); pv.appendChild(tw);
    }
  } catch(_){ pv.appendChild(el('div','mu','Snapshot pending.')); }

  const ac = document.getElementById('alertControls'); ac.replaceChildren();
  const s = d.alert_settings || {};
  const ch = d.channels_configured || {};
  const upd = async (patch)=>{
    await fetch('/api/admin/alerts', {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)});
    loadDash();
  };
  ac.appendChild(makeSwitch('Master: All Owner Alerts', !!s.master_enabled, v=>upd({master_enabled:v?1:0})));
  ac.appendChild(makeSwitch('WhatsApp (CallMeBot)', !!s.wa_enabled, v=>upd({wa_enabled:v?1:0}), !!ch.wa));
  ac.appendChild(makeSwitch('ntfy.sh Native Push', !!s.ntfy_enabled, v=>upd({ntfy_enabled:v?1:0}), !!ch.ntfy));
  ac.appendChild(makeSwitch('Telegram / Discord', !!s.extra_enabled, v=>upd({extra_enabled:v?1:0}), !!ch.extra));
  ac.appendChild(makeSwitch('Crash Reports (urgent)', !!s.alert_crash, v=>upd({alert_crash:v?1:0})));
  ac.appendChild(makeSwitch('Bug Reports', !!(s.alert_bug ?? s.alert_feedback), v=>upd({alert_bug:v?1:0})));
  ac.appendChild(makeSwitch('Feature Requests', !!(s.alert_feature ?? s.alert_feedback), v=>upd({alert_feature:v?1:0})));
  ac.appendChild(makeSwitch('Questions & Other Feedback', !!((s.alert_question ?? s.alert_feedback) || s.alert_feedback), v=>upd({alert_question:v?1:0,alert_feedback:v?1:0})));
  ac.appendChild(makeSwitch('Website Community Chat', !!s.alert_chat, v=>upd({alert_chat:v?1:0})));
  const qBox = el('div','grid3'); qBox.style.marginTop='12px';
  const mkNum = (lbl, val, min, max)=>{
    const w = el('div','');
    w.appendChild(el('label','',lbl));
    const inp = el('input',''); inp.type='number'; inp.min=String(min); inp.max=String(max); inp.value=String(val);
    w.appendChild(inp);
    return {w, inp};
  };
  const cdFld = mkNum('Chat cooldown (min, 0 = instant)', s.chat_cooldown_min ?? 0, 0, 120);
  const qsFld = mkNum('Quiet start IST (0-23, equal = off)', s.quiet_start_ist ?? 0, 0, 23);
  const qeFld = mkNum('Quiet end IST (0-23, equal = off)', s.quiet_end_ist ?? 0, 0, 23);
  qBox.appendChild(cdFld.w); qBox.appendChild(qsFld.w); qBox.appendChild(qeFld.w);
  ac.appendChild(qBox);
  const saveRow = el('div','chips'); saveRow.style.marginTop='10px';
  const saveBtn = el('button','btn sm tonal','Save Alert Schedule'); saveBtn.type='button';
  const saveOut = el('span','mu','');
  saveBtn.onclick = async ()=>{
    saveOut.textContent = 'Saving...';
    const cooldownVal = Math.max(0, Math.min(120, Number(cdFld.inp.value || 0)));
    const qStartVal = Math.max(0, Math.min(23, Number(qsFld.inp.value || 0)));
    const qEndVal = Math.max(0, Math.min(23, Number(qeFld.inp.value || 0)));
    const sr = await fetch('/api/admin/alerts', {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_cooldown_min:cooldownVal,quiet_start_ist:qStartVal,quiet_end_ist:qEndVal})});
    saveOut.textContent = sr.ok ? 'Saved!' : 'Save failed';
    if(sr.ok) loadDash();
  };
  saveRow.appendChild(saveBtn); saveRow.appendChild(saveOut);
  ac.appendChild(saveRow);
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

  renderInbox();
  loadModChat();
}
function renderInbox(){
  const ib = document.getElementById('inbox'); if(!ib) return;
  ib.replaceChildren();
  const all = lastData?.feedback || [];
  const q = (document.getElementById('inboxSearch')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('inboxCatFilter')?.value || 'all';
  const stf = document.getElementById('inboxStatusFilter')?.value || 'all';
  const rows = all.filter(f=>{
    if(cat!=='all' && f.category!==cat) return false;
    if(stf!=='all' && f.status!==stf) return false;
    if(q){
      const hay = ('#'+f.id+' '+(f.category||'')+' '+(f.status||'')+' '+(f.source||'')+' '+(f.device_model||'')+' '+(f.contact||'')+' '+(f.message||'')+' '+(f.crash_log||'')).toLowerCase();
      if(!hay.includes(q)) return false;
    }
    return true;
  });
  const cnt = document.getElementById('inboxCount');
  if(cnt) cnt.textContent = rows.length + (rows.length!==all.length ? ' / '+all.length : '');
  if(!rows.length){ ib.appendChild(el('div','mu', all.length ? 'No matching items.' : 'Inbox is spotless!')); return; }
  for(const f of rows){
    const box = el('div','bubble'); box.style.marginBottom='10px'; box.style.borderRadius='16px';
    const hd = el('div','msg-meta'); hd.style.margin='0 0 6px';
    hd.appendChild(el('span','pill ac',f.category));
    hd.appendChild(el('span','pill'+(f.status==='fixed'?' ok':''),f.status));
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
document.getElementById('admPass').addEventListener('keydown', (e)=>{ if(e.key==='Enter') document.getElementById('loginBtn').click(); });
document.getElementById('creatorText').addEventListener('keydown', (e)=>{ if(e.key==='Enter') document.getElementById('creatorSend').click(); });
document.getElementById('refreshBtn').addEventListener('click', loadDash);
document.getElementById('inboxSearch').addEventListener('input', renderInbox);
document.getElementById('inboxCatFilter').addEventListener('change', renderInbox);
document.getElementById('inboxStatusFilter').addEventListener('change', renderInbox);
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
