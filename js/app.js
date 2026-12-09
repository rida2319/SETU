/* ============================================================
   SETU — Shared app shell: nav, sidebar, theme, language, auth
   ============================================================ */

/* ---------- storage helpers (stand-in for Google Sheets dataset) ---------- */
const SetuStore = {
  user(){ try { return JSON.parse(localStorage.getItem("setu_user")); } catch(e){ return null; } },
  saveUser(u){ localStorage.setItem("setu_user", JSON.stringify(u)); },
  clear(){ localStorage.removeItem("setu_user"); },
  myDocs(){ const u=this.user(); return (u && u.documents) || []; }
};
window.SetuStore = SetuStore;

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
window.esc = esc;

/* ---------- theme ---------- */
function applyTheme(mode){
  localStorage.setItem("setu_theme", mode);
  const sysDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = mode==="dark" || (mode==="system" && sysDark);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  document.querySelectorAll(".theme-seg button").forEach(b=>b.classList.toggle("active", b.dataset.theme===mode));
}
function currentThemeMode(){ return localStorage.getItem("setu_theme") || "system"; }
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{ if(currentThemeMode()==="system") applyTheme("system"); });

/* ---------- language ---------- */
function applyLang(){
  const l = setuLang();
  document.documentElement.setAttribute("lang", l==="kn"?"kn":"en");
  document.querySelectorAll("[data-i18n]").forEach(el=>{ el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach(el=>{ el.placeholder = t(el.dataset.i18nPh); });
  const lb = document.getElementById("langBtn"); if(lb) lb.textContent = t("lang.toggle");
}
function toggleLang(){ setuSetLang(setuLang()==="en"?"kn":"en"); applyLang(); document.dispatchEvent(new CustomEvent("setu:lang")); }
window.applyLang = applyLang;

/* ---------- nav + sidebar injection ---------- */
function buildShell(active){
  const user = SetuStore.user();
  const initials = user ? ((user.firstName||"S")[0]+(user.lastName||"")[0]||"S").toUpperCase() : "S";
  const nav = document.getElementById("app-nav");
  if(nav){
    nav.innerHTML = `
    <nav class="nav"><div class="nav-inner">
      <div class="nav-left">
        <button class="profile-btn" id="profileBtn" aria-label="Open menu">${esc(initials)}</button>
        <a class="brand" href="home.html">SETU <span class="kn">ಸೇತು</span></a>
      </div>
      <div class="nav-menu">
        <a href="home.html"        data-i18n="nav.home"${active==="home"?' class="active"':''}>Home</a>
        <a href="scholarships.html" data-i18n="nav.scholarships"${active==="scholarships"?' class="active"':''}>Scholarships</a>
        <a href="schemes.html"     data-i18n="nav.schemes"${active==="schemes"?' class="active"':''}>Schemes</a>
        <a href="jobs.html"        data-i18n="nav.jobs"${active==="jobs"?' class="active"':''}>Jobs</a>
        <a href="rights.html"      data-i18n="nav.rights"${active==="rights"?' class="active"':''}>Rights</a>
      </div>
      <button class="lang-btn" id="langBtn">ಕನ್ನಡ</button>
    </div></nav>

    <nav class="mobile-nav">
      <a href="home.html"        data-i18n="nav.home"${active==="home"?' class="active"':''}>Home</a>
      <a href="scholarships.html" data-i18n="nav.scholarships"${active==="scholarships"?' class="active"':''}>Scholarships</a>
      <a href="schemes.html"     data-i18n="nav.schemes"${active==="schemes"?' class="active"':''}>Schemes</a>
      <a href="jobs.html"        data-i18n="nav.jobs"${active==="jobs"?' class="active"':''}>Jobs</a>
      <a href="rights.html"      data-i18n="nav.rights"${active==="rights"?' class="active"':''}>Rights</a>
    </nav>`;
  }

  // sidebar
  const side = document.createElement("div");
  side.innerHTML = `
    <div class="scrim" id="sideScrim"></div>
    <aside class="sidebar" id="sidebar" aria-hidden="true">
      <div class="side-head">
        <div class="side-avatar">${esc(initials)}</div>
        <div class="side-name">${user?esc((user.firstName||"")+" "+(user.lastName||"")):"Guest"}</div>
        <div class="side-mail">${user?esc(user.email||""):""}</div>
      </div>
      <div class="side-body">
        <div class="side-section-label" data-i18n="side.profile">Profile</div>
        <div class="side-item" id="profileItem">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/></svg>
          <span data-i18n="side.profile">Profile</span>
        </div>
        <div class="side-item" id="infoItem">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>
          <span data-i18n="side.info">Info</span>
        </div>
        <div class="side-section-label" data-i18n="side.theme">Theme</div>
        <div class="theme-seg">
          <button data-theme="light" data-i18n="theme.light">Light</button>
          <button data-theme="dark"  data-i18n="theme.dark">Dark</button>
          <button data-theme="system" data-i18n="theme.system">System</button>
        </div>
        <div class="side-info hidden" id="sideInfoBox" data-i18n="info.text"></div>
      </div>
      <div class="side-foot">
        <button class="btn btn-ghost btn-block" id="logoutBtn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="18" height="18"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>
          <span data-i18n="side.logout">Log out</span>
        </button>
      </div>
    </aside>`;
  document.body.appendChild(side);

  // wire up
  const sidebar = document.getElementById("sidebar");
  const scrim = document.getElementById("sideScrim");
  const open = ()=>{ sidebar.classList.add("show"); scrim.classList.add("show"); sidebar.setAttribute("aria-hidden","false"); };
  const close = ()=>{ sidebar.classList.remove("show"); scrim.classList.remove("show"); sidebar.setAttribute("aria-hidden","true"); };
  const pb = document.getElementById("profileBtn"); if(pb) pb.onclick = open;
  scrim.onclick = close;
  document.getElementById("profileItem").onclick = ()=>{ close(); if(user) alert(`${user.firstName} ${user.lastName}\n${user.email}\n${user.phone||""}\nDistrict: ${user.district||"—"}`); };
  document.getElementById("infoItem").onclick = ()=> document.getElementById("sideInfoBox").classList.toggle("hidden");
  document.getElementById("logoutBtn").onclick = ()=>{ SetuStore.clear(); location.href="index.html"; };
  document.querySelectorAll(".theme-seg button").forEach(b=> b.onclick = ()=> applyTheme(b.dataset.theme));
  const lb = document.getElementById("langBtn"); if(lb) lb.onclick = toggleLang;

  applyTheme(currentThemeMode());
  applyLang();
}
window.buildShell = buildShell;

/* ---------- auth guard for inner pages ---------- */
function requireAuth(){
  if(!SetuStore.user()){ location.replace("index.html"); return false; }
  return true;
}
window.requireAuth = requireAuth;

/* ---------- modal helper ---------- */
function openModal(html){
  let scrim = document.getElementById("setuModalScrim");
  if(!scrim){
    scrim = document.createElement("div");
    scrim.id="setuModalScrim"; scrim.className="modal-scrim";
    document.body.appendChild(scrim);
    scrim.addEventListener("click", e=>{ if(e.target===scrim) closeModal(); });
  }
  scrim.innerHTML = `<div class="modal">${html}</div>`;
  scrim.classList.add("show");
  document.body.style.overflow="hidden";
  const c = scrim.querySelector(".modal-close"); if(c) c.onclick = closeModal;
  return scrim.querySelector(".modal");
}
function closeModal(){
  const scrim = document.getElementById("setuModalScrim");
  if(scrim){ scrim.classList.remove("show"); document.body.style.overflow=""; }
}
window.openModal = openModal; window.closeModal = closeModal;
document.addEventListener("keydown",e=>{ if(e.key==="Escape") closeModal(); });
