// ==Plugin==
// @name         Picture in Picture
// @version      1.0.0
// @author       jbeskew
// @description  Pop the video out into a small always-on-top window (any monitor, resizable). Button in the player bar or Alt+P.
// @permission   dom
// @setting      hotkey | text | Hotkey | Alt+P | Toggle PiP in the player. Modifier+key, e.g. Alt+P or Ctrl+Alt+O
// @setting      size | select | PiP window size | medium | small,medium,large | Initial width: small 25%, medium 33%, large 40% of the screen
// @setting      corner | select | Start corner | br | br,bl,tr,tl | Where the PiP window first appears (br = bottom right)
// @setting      uiScale | range | Player bar size | 2.2 | Size of the title bar and control bar icons in the PiP window | 1 | 3.5 | 0.1
// @setting      pauseMain | toggle | Pause Stremio while PiP is open | true | Only one video plays at a time
// @setting      resumeOnClose | toggle | Resume Stremio at PiP position on close | true | Seeks Stremio to where PiP stopped and plays
// ==/Plugin==
(() => {
  if (window.__pipPluginLoaded) return;
  window.__pipPluginLoaded = true;
  const api = StremioEnhancedAPI;
  const P = StremioPlus.player;
  const HELPER = 'http://127.0.0.1:47812';
  const BTN_CLASS = 'pip-plugin-button';
  const SIZES = { small: 25, medium: 33, large: 40 };
  const BAR_SELECTORS = [
    '.control-bar-buttons-menu-container-M6L0_',
    "[class*='control-bar-buttons']",
    "[class*='control-bar'] [class*='buttons']"
  ];
  const ICON = '<svg class="icon-qy6I6 custom-icon" xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="14" rx="2"/><rect x="11.5" y="10.5" width="8" height="6" rx="1" fill="currentColor"/></svg>';

  let open = false, timer = null, busy = false, offVol = null, volTimer = null;

  async function helper(path, body) {
    const r = await fetch(HELPER + path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return r.json();
  }

  function setActive(on) {
    open = on;
    const b = document.querySelector('.' + BTN_CLASS);
    if (b) { b.style.color = on ? '#7b5bf5' : ''; b.title = on ? 'Close Picture in Picture' : 'Picture in Picture'; }
  }

  async function getInfo() {
    const state = await P.core();
    let url = null;
    try { url = await P.streamUrl(); } catch (_) {}
    let s = state && state.stream;
    if (s && s.content) s = s.content;
    if (!url && s) {
      if (s.url) url = s.url;
      else if (s.infoHash) url = 'http://127.0.0.1:11470/' + s.infoHash + '/' + (s.fileIdx != null ? s.fileIdx : -1);
    }
    const meta = state && state.metaItem && (state.metaItem.content || state.metaItem);
    let title = (meta && meta.name) || 'Picture in Picture';
    const si = state && state.seriesInfo;
    if (meta && si && si.season != null && si.episode != null) title += ' S' + si.season + 'E' + si.episode;
    const hdr = s && s.behaviorHints && s.behaviorHints.proxyHeaders && s.behaviorHints.proxyHeaders.request;
    const headers = hdr ? Object.keys(hdr).map((k) => k + ': ' + hdr[k]) : [];
    return { url, title, headers };
  }

  async function openPip() {
    if (busy) return;
    busy = true;
    try {
      const info = await getInfo();
      if (!info.url) { api.showAlert('warning', 'Picture in Picture', 'Could not find the stream URL for this video.'); return; }
      const st = P.state();
      const body = {
        url: info.url, title: info.title, headers: info.headers,
        time: st.time || 0, volume: st.volume == null ? 100 : st.volume, mute: !!st.mute, speed: st.speed || 1,
        size: SIZES[await api.getSetting('size')] || 33, corner: (await api.getSetting('corner')) || 'br',
        uiScale: Number(await api.getSetting("uiScale")) || 2.2
      };
      let res;
      try { res = await helper('/open', body); } catch (_) {
        api.showAlert('error', 'Picture in Picture', 'The PiP helper is not running. Run PictureInPicture\\install.ps1 (or helper\\start-hidden.vbs) once.');
        return;
      }
      if (!res.ok) {
        const msg = res.error === 'mpv-missing' ? 'mpv.exe not found. Put it in PictureInPicture\\helper\\mpv\\.' : 'PiP failed: ' + res.error;
        api.showAlert('error', 'Picture in Picture', msg);
        return;
      }
      if ((await api.getSetting('pauseMain')) !== false) P.pause();
      setActive(true);
      timer = setInterval(poll, 1000);
      // tie the PiP volume to the main Stremio volume slider / mute button
      if (offVol) offVol();
      offVol = P.on((type) => { if (type === 'volume') pushVolume(); });
    } finally { busy = false; }
  }

  function pushVolume() {
    if (volTimer) return;
    volTimer = setTimeout(() => {
      volTimer = null;
      const st = P.state();
      if (st.volume == null) return;
      helper('/volume', { volume: st.volume, mute: !!st.mute }).catch(() => {});
    }, 60);
  }

  async function finish(time) {
    if (offVol) { offVol(); offVol = null; }
    if (timer) clearInterval(timer);
    timer = null;
    setActive(false);
    if ((await api.getSetting('resumeOnClose')) !== false && P.active()) {
      if (typeof time === 'number' && time > 0) P.seek(time);
      P.play();
    }
  }

  async function poll() {
    try {
      const s = await helper('/status');
      if (!s.running) finish(s.time);
    } catch (_) { finish(null); }
  }

  async function closePip() {
    let t = null;
    try { const r = await helper('/close', {}); t = r.time; } catch (_) {}
    finish(t);
  }

  function toggle() { return open ? closePip() : openPip(); }

  /* ---------- hotkey ---------- */
  let hk = { alt: true, ctrl: false, shift: false, key: 'p' };
  function parseHotkey(s) {
    const parts = String(s || 'Alt+P').toLowerCase().split('+').map((x) => x.trim()).filter(Boolean);
    const key = parts.pop();
    if (!key) return;
    hk = { alt: parts.includes('alt'), ctrl: parts.includes('ctrl') || parts.includes('control'), shift: parts.includes('shift'), key };
  }
  async function loadHotkey() { parseHotkey(await api.getSetting('hotkey')); }
  loadHotkey();
  api.onSettingsSaved(loadHotkey);

  document.addEventListener('keydown', (e) => {
    if (!location.hash.includes('#/player')) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.altKey !== hk.alt || e.ctrlKey !== hk.ctrl || e.shiftKey !== hk.shift || e.metaKey) return;
    const k = e.code && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : String(e.key).toLowerCase();
    if (k !== hk.key) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) toggle();
  }, true);

  /* ---------- button injection ---------- */
  function addButton() {
    if (!location.hash.includes('#/player')) return;
    let bar = null;
    for (const s of BAR_SELECTORS) { bar = document.querySelector(s); if (bar) break; }
    if (!bar || bar.querySelector('.' + BTN_CLASS)) return;
    const b = document.createElement('div');
    b.tabIndex = -1;
    b.title = open ? 'Close Picture in Picture' : 'Picture in Picture';
    b.className = 'control-bar-button-FQUsj button-container-zVLH6 ' + BTN_CLASS;
    b.style.cssText = 'display:flex;align-items:center;justify-content:center;' + (open ? 'color:#7b5bf5;' : '');
    b.innerHTML = ICON;
    b.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    b.addEventListener('mouseenter', () => (b.style.opacity = '0.8'));
    b.addEventListener('mouseleave', () => (b.style.opacity = '1'));
    const clip = bar.querySelector('.clipper-plugin-button');
    if (clip) clip.insertAdjacentElement('afterend', b);
    else bar.insertAdjacentElement('afterbegin', b);
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; addButton(); });
  }).observe(document.body, { childList: true, subtree: true });
  setTimeout(addButton, 500);
})();
