/* Phone app and PC viewer layer for the calculator.
   Android (window.Android present): camera / photo OCR into the form, review sheet, encrypted post.
   Browser: Settings and "Load latest", which decrypts the posted case and fills the form.
   Encryption: AES-256-GCM, key from the passphrase by PBKDF2-SHA256 (310k iterations).
   The passphrase never leaves the device. */
(function () {
  'use strict';
  const A = window.Android || null, isNative = !!A;
  const ABC = window.ABC, OCR = window.AbgOcr;
  const VERSION = '1.0';
  const LS_CFG = 'abg.cfg.v1', LS_CASE = 'abg.case.v1', LS_STATUS = 'abg.status.v1';
  const $ = id => document.getElementById(id);
  const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
  const CFG = Object.assign({ owner: 'nescionesum', repo: 'acid-base-calculator', branch: 'data', slot: 'latest', token: '', pass: '' }, load(LS_CFG) || {});
  const haptic = () => { try { if (A && A.haptic) A.haptic(); } catch (e) { /* ignore */ } };
  document.body.classList.toggle('native', isNative);

  function el(tag, props, kids) {
    const e = document.createElement(tag);
    for (const k in props || {}) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'cls') e.className = props[k];
      else if (k === 'on') for (const ev in props.on) e.addEventListener(ev, props.on[ev]);
      else e.setAttribute(k, props[k]);
    }
    (kids || []).forEach(c => c != null && e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return e;
  }

  let toastTimer;
  function toast(msg, ms) {
    let t = document.querySelector('.toast');
    if (!t) { t = el('div', { cls: 'toast', role: 'status' }); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms || 3500);
  }

  // ---------- header controls ----------
  const chip = el('span', { cls: 'chip' });
  const btn = (text, fn, cls) => el('button', { type: 'button', cls: cls || '', on: { click: fn } }, [text]);
  const sync = $('sync');
  if (!isNative) sync.appendChild(btn('Load latest', loadLatest));
  sync.appendChild(btn('Settings', openSettings));
  sync.appendChild(chip);
  if (isNative) {
    const bar = el('div', { cls: 'actbar' }, [
      btn('Camera', () => A.capture()), btn('Photos', () => A.pick()), btn('Post', post, 'pri')]);
    document.body.appendChild(bar);
  }
  function setStatus(kind) {
    const s = { kind, t: Date.now() }; save(LS_STATUS, s); showStatus(s);
  }
  function showStatus(s) {
    s = s || load(LS_STATUS) || {};
    const hm = new Date(s.t || 0).toTimeString().slice(0, 5);
    chip.textContent = { posted: 'Posted ' + hm, loaded: 'Loaded ' + hm, unsaved: 'Not posted' }[s.kind] || '';
    chip.className = 'chip' + (s.kind === 'posted' || s.kind === 'loaded' ? ' ok' : '');
  }

  // ---------- phone: keep the case across app restarts (camera can recycle the app) ----------
  if (isNative) {
    const c = load(LS_CASE);
    if (c) ABC.set(c);
    const persist = () => { save(LS_CASE, ABC.get()); };
    $('inp').addEventListener('input', e => { e.target.classList && e.target.classList.remove('ocr'); persist(); setStatus('unsaved'); });
    $('inp').addEventListener('change', () => { persist(); setStatus('unsaved'); });
    $('exsel').addEventListener('change', () => setTimeout(persist));
    $('clr').addEventListener('click', () => { localStorage.removeItem(LS_CASE); setStatus('new'); pending = {}; });
    // Clipboard API is unreliable in a WebView: copy through the app.
    document.addEventListener('click', e => {
      if (e.target && e.target.id === 'cp') {
        e.stopPropagation(); A.copy(ABC.note()); haptic();
        const m = $('cpm'); if (m) m.textContent = 'Copied';
      }
    }, true);
    try { const crash = A.lastCrash && A.lastCrash(); if (crash) toast('The app closed unexpectedly last time: ' + crash.split('\n').slice(-1)[0], 8000); } catch (e) { /* ignore */ }
  } else {
    $('inp').addEventListener('input', e => { e.target.classList && e.target.classList.remove('ocr'); });
  }
  showStatus();

  // ---------- OCR review sheet ----------
  let pending = {}, pendingSample = null;
  const NAMES = Object.fromEntries(Object.entries(OCR.FIELDS).map(([k, f]) => [k, f]));
  const dlgReview = el('dialog', { id: 'dlgReview' });
  document.body.appendChild(dlgReview);
  function fmt(k, x) { const f = NAMES[k]; return `${x.v} ${f.u[x.u || 0]}`.trim(); }
  function showReview() {
    dlgReview.innerHTML = '';
    const cur = ABC.get();
    const list = el('div');
    for (const k of ABC.ids) {
      const p = pending[k]; if (!p) continue;
      const cb = el('input', { type: 'checkbox' }); cb.checked = p.on;
      cb.addEventListener('change', () => { p.on = cb.checked; upd(); });
      const old = cur[k];
      list.appendChild(el('label', { cls: 'rv' }, [cb, el('span', { text: NAMES[k].label }), el('b', { text: fmt(k, p) }),
        el('span', { cls: 'rr' }, [p.raw,
          p.assumed ? el('span', { cls: 'tag warn', text: 'Decimal point inserted' }) : null,
          p.alt && p.alt.length ? el('span', { cls: 'tag bad', text: 'Also read ' + p.alt.join(', ') }) : null,
          old && String(old) !== String(p.v) ? el('span', { cls: 'tag', text: 'replaces ' + old }) : null])]));
    }
    let sampCb = null;
    if (pendingSample) {
      sampCb = el('input', { type: 'checkbox' }); sampCb.checked = true;
      list.appendChild(el('label', { cls: 'rv' }, [sampCb, el('span', { text: 'Gas sample' }),
        el('b', { text: pendingSample === 'v' ? 'Venous' : 'Arterial' }), el('span', { cls: 'rr', text: 'From the gas labels' })]));
    }
    const apply = el('button', { type: 'button', cls: 'pri' });
    const upd = () => { apply.textContent = 'Apply ' + Object.values(pending).filter(p => p.on).length; };
    upd();
    apply.addEventListener('click', () => {
      const vals = {}; for (const k in pending) if (pending[k].on) vals[k] = pending[k];
      const opts = sampCb && sampCb.checked ? { samp: pendingSample } : {};
      ABC.fill(vals, opts);
      if (isNative) { save(LS_CASE, ABC.get()); setStatus('unsaved'); }
      const n = Object.keys(vals).length;
      pending = {}; pendingSample = null; dlgReview.close(); haptic();
      toast(n + ' value' + (n === 1 ? '' : 's') + ' filled. Check them against the screen.');
    });
    const discard = btn('Discard', () => { pending = {}; pendingSample = null; dlgReview.close(); toast('OCR values discarded'); });
    const more = isNative ? btn('Add photo', () => { dlgReview.close(); A.capture(); }) : null;
    dlgReview.append(el('h3', { text: 'Values read from the photo' }),
      el('p', { cls: 'note', text: 'Only listed lab labels are read; names, MRN and dates are ignored. Uncheck anything wrong. Newest column is used.' }),
      list, el('div', { cls: 'acts' }, [more, discard, apply]));
    if (!dlgReview.open) dlgReview.showModal();
  }
  window.AbgBridge = {
    onOcr(page) {
      try {
        const r = OCR.parse([page]);
        for (const k in r.values) {
          const nv = r.values[k], p = pending[k];
          if (p && p.v !== nv.v) { if (!p.alt.includes(nv.v)) p.alt.push(nv.v); }
          else if (!p) pending[k] = Object.assign({ on: true }, nv);
        }
        if (r.sample) pendingSample = r.sample;
        if (!Object.keys(pending).length) {
          toast(r.skipped.length ? 'Nothing usable: ' + r.skipped[0] : 'No known lab values found on this photo.', 6000);
          return;
        }
        showReview();
      } catch (e) { toast('Parse error: ' + e.message, 6000); }
    },
    onError(msg) { toast('OCR error: ' + msg, 6000); },
    onCancel() { }
  };

  // ---------- settings ----------
  const dlgSet = el('dialog', { id: 'dlgSettings' });
  document.body.appendChild(dlgSet);
  const inputs = {};
  const field = (key, label, type, hint) => {
    const i = el('input', { type: type || 'text', autocomplete: 'off', spellcheck: 'false' });
    inputs[key] = i;
    return el('label', { cls: 'f' }, [el('span', { text: label + (hint ? ' (' + hint + ')' : '') }), i]);
  };
  dlgSet.append(el('h3', { text: 'Settings' }),
    el('p', { cls: 'note', text: 'Stored on this device only. Use the same passphrase on the phone and the PC.' }),
    field('pass', 'Passphrase', 'password'),
    isNative ? field('token', 'GitHub token', 'password', 'fine-grained, acid-base-calculator only, Contents read and write') : null,
    el('details', {}, [el('summary', { text: 'Advanced' }), field('slot', 'Slot'), field('owner', 'Owner'), field('repo', 'Repository'), field('branch', 'Branch')]),
    el('div', { cls: 'acts' }, [
      btn('Cancel', () => dlgSet.close()),
      btn('Save', () => { for (const k in inputs) CFG[k] = inputs[k].value.trim(); save(LS_CFG, CFG); dlgSet.close(); toast('Settings saved on this device'); }, 'pri')]));
  function openSettings() { for (const k in inputs) inputs[k].value = CFG[k] || ''; dlgSet.showModal(); }

  // ---------- crypto ----------
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = buf => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function keyFrom(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encryptObj(obj, pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 310000;
    const key = await keyFrom(pass, salt, iter);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
    return { v: 1, kdf: 'PBKDF2-SHA256', iter, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
  }
  async function decryptObj(box, pass) {
    const key = await keyFrom(pass, unb64(box.salt), box.iter);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
    return JSON.parse(dec.decode(pt));
  }

  // ---------- GitHub post / load ----------
  const repoApi = () => `https://api.github.com/repos/${encodeURIComponent(CFG.owner)}/${encodeURIComponent(CFG.repo)}`;
  const fileApi = () => `${repoApi()}/contents/data/${encodeURIComponent(CFG.slot || 'latest')}.enc.json`;
  const ghHeaders = () => ({ Authorization: 'Bearer ' + CFG.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });
  let busy = false;
  // The data branch is created on first post, from the default branch.
  async function ensureBranch(h) {
    const b = await fetch(`${repoApi()}/branches/${encodeURIComponent(CFG.branch)}`, { headers: h, cache: 'no-store' });
    if (b.ok) return;
    if (b.status !== 404) throw new Error('GitHub ' + b.status);
    const repo = await (await fetch(repoApi(), { headers: h, cache: 'no-store' })).json();
    const ref = await fetch(`${repoApi()}/git/ref/heads/${encodeURIComponent(repo.default_branch)}`, { headers: h, cache: 'no-store' });
    if (!ref.ok) throw new Error('GitHub ' + ref.status);
    const sha = (await ref.json()).object.sha;
    const c = await fetch(`${repoApi()}/git/refs`, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ ref: 'refs/heads/' + CFG.branch, sha }) });
    if (!c.ok && c.status !== 422) throw new Error('creating branch: GitHub ' + c.status);
  }
  async function post() {
    if (!CFG.pass) return toast('Set a passphrase in Settings first.');
    if (!CFG.token) return toast('Set a GitHub token in Settings to post.');
    if (!ABC.note()) return toast('Nothing to post: enter or photograph values first.');
    if (busy) return; busy = true; toast('Posting...', 20000);
    try {
      const boxed = await encryptObj({ state: ABC.get(), note: ABC.note(), postedAt: new Date().toISOString(), app: VERSION }, CFG.pass);
      const h = ghHeaders();
      await ensureBranch(h);
      let sha;
      const g = await fetch(fileApi() + '?ref=' + encodeURIComponent(CFG.branch), { headers: h, cache: 'no-store' });
      if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) throw new Error('GitHub ' + g.status);
      const body = { message: 'update ' + (CFG.slot || 'latest'), content: btoa(JSON.stringify(boxed)), branch: CFG.branch };
      if (sha) body.sha = sha;
      const p = await fetch(fileApi(), { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify(body) });
      if (!p.ok) throw new Error('GitHub ' + p.status + ' ' + (await p.text()).slice(0, 120));
      setStatus('posted'); haptic();
      toast('Posted. On the PC press Load latest.');
    } catch (e) { toast('Post failed: ' + e.message, 7000); }
    busy = false;
  }
  async function loadLatest() {
    if (!CFG.pass) { openSettings(); return toast('Set the passphrase first.'); }
    if (busy) return; busy = true; toast('Loading...', 20000);
    try {
      const h = { Accept: 'application/vnd.github.raw+json' };
      if (CFG.token) h.Authorization = 'Bearer ' + CFG.token;
      let r = await fetch(fileApi() + '?ref=' + encodeURIComponent(CFG.branch) + '&t=' + Date.now(), { headers: h, cache: 'no-store' });
      if (r.status === 403 || r.status === 429) {
        r = await fetch(`https://raw.githubusercontent.com/${CFG.owner}/${CFG.repo}/${CFG.branch}/data/${CFG.slot || 'latest'}.enc.json?t=${Date.now()}`, { cache: 'no-store' });
      }
      if (r.status === 404) throw new Error('nothing posted yet');
      if (!r.ok) throw new Error('GitHub ' + r.status);
      const boxed = await r.json();
      let obj;
      try { obj = await decryptObj(boxed, CFG.pass); } catch (e) { throw new Error('wrong passphrase'); }
      ABC.set(obj.state);
      setStatus('loaded');
      toast('Loaded case posted ' + new Date(obj.postedAt).toLocaleString(), 6000);
    } catch (e) { toast('Load failed: ' + e.message, 7000); }
    busy = false;
  }
  if (!isNative) document.addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'l') { e.preventDefault(); loadLatest(); }
  });
  try { if (A && A.ready) A.ready(); } catch (e) { /* ignore */ }
})();
