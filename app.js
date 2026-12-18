/* Phone app and PC viewer layer for the calculator.
   Android (window.Android present): camera / photo / shared-image OCR into the form, review sheet,
   encrypted post. Browser: Settings, "Load latest", and automatic load of a newer posted case.
   Encryption: AES-256-GCM, key from the passphrase by PBKDF2-SHA256 (310k iterations).
   The passphrase never leaves the device. */
(function () {
  'use strict';
  const A = window.Android || null, isNative = !!A;
  const ABC = window.ABC, OCR = window.AbgOcr;
  const VERSION = '1.1';
  const LS_CFG = 'abg.cfg.v1', LS_CASE = 'abg.case.v1', LS_STATUS = 'abg.status.v1', LS_SEEN = 'abg.seen.v1';
  const LOW_CONF = 0.7, VERY_LOW_CONF = 0.4; // ML Kit line confidence: tag below 0.7, leave unchecked below 0.4
  const $ = id => document.getElementById(id);
  const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
  const haptic = () => { try { if (A && A.haptic) A.haptic(); } catch (e) { /* ignore */ } };
  document.body.classList.toggle('native', isNative);

  // ---------- settings storage ----------
  // Phone: token and passphrase live in the Android Keystore-backed store, not in page storage.
  // PC: passphrase in the browser's local storage (no token needed there).
  const SECRET_KEYS = ['pass', 'token'];
  const hasSecretStore = isNative && typeof A.getSecret === 'function';
  const CFG = Object.assign({ owner: 'nescionesum', repo: 'acid-base-calculator', branch: 'data', slot: 'latest', token: '', pass: '' }, load(LS_CFG) || {});
  if (hasSecretStore) {
    let migrated = false;
    for (const k of SECRET_KEYS) {
      if (CFG[k]) { A.setSecret(k, CFG[k]); migrated = true; } // one-time move out of page storage
      else CFG[k] = A.getSecret(k) || '';
    }
    if (migrated) saveCfg();
  }
  function saveCfg() {
    const stored = Object.assign({}, CFG);
    if (hasSecretStore) { for (const k of SECRET_KEYS) { A.setSecret(k, CFG[k] || ''); delete stored[k]; } }
    else if (!isNative) delete stored.token; // the PC never needs the token
    save(LS_CFG, stored);
  }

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
  if (!isNative) sync.appendChild(btn('Load latest', () => loadLatest(false)));
  sync.appendChild(btn('Settings', openSettings));
  sync.appendChild(chip);
  if (isNative) {
    document.body.appendChild(el('div', { cls: 'actbar' }, [
      btn('Camera', () => A.capture()), btn('Photos', () => A.pick()), btn('Post', post, 'pri')]));
  }
  function setStatus(kind) { const s = { kind, t: Date.now() }; save(LS_STATUS, s); showStatus(s); }
  function showStatus(s) {
    s = s || load(LS_STATUS) || {};
    const hm = new Date(s.t || 0).toTimeString().slice(0, 5);
    chip.textContent = { posted: 'Posted ' + hm, loaded: 'Loaded ' + hm, unsaved: isNative ? 'Not posted' : 'Edited' }[s.kind] || '';
    chip.className = 'chip' + (s.kind === 'posted' || s.kind === 'loaded' ? ' ok' : '');
  }

  // ---------- form edits ----------
  let dirty = false; // PC: typed into the form since the last load, so auto-load must not overwrite it
  if (isNative) {
    const c = load(LS_CASE);
    if (c) ABC.set(c);
    const persist = () => { save(LS_CASE, ABC.get()); };
    $('inp').addEventListener('input', e => { e.target.classList && e.target.classList.remove('ocr'); persist(); setStatus('unsaved'); });
    $('inp').addEventListener('change', () => { persist(); setStatus('unsaved'); });
    $('exsel').addEventListener('change', () => setTimeout(persist));
    $('clr').addEventListener('click', () => { localStorage.removeItem(LS_CASE); setStatus('new'); pending = {}; pendingDebug = []; });
    // Clipboard API is unreliable in a WebView: copy through the app.
    document.addEventListener('click', e => {
      if (e.target && e.target.id === 'cp') {
        e.stopPropagation(); A.copy(ABC.note()); haptic();
        const m = $('cpm'); if (m) m.textContent = 'Copied';
      }
    }, true);
    try { const crash = A.lastCrash && A.lastCrash(); if (crash) toast('The app closed unexpectedly last time: ' + crash.split('\n').slice(-1)[0], 8000); } catch (e) { /* ignore */ }
  } else {
    $('inp').addEventListener('input', e => { e.target.classList && e.target.classList.remove('ocr'); dirty = true; });
    $('inp').addEventListener('change', () => { dirty = true; });
    $('exsel').addEventListener('change', () => { dirty = true; });
    $('clr').addEventListener('click', () => { dirty = false; });
  }
  showStatus();

  // ---------- OCR review sheet ----------
  let pending = {}, pendingSample = null, pendingDebug = [];
  const FIELDS = OCR.FIELDS;
  const dlgReview = el('dialog', { id: 'dlgReview' });
  document.body.appendChild(dlgReview);
  const fmt = (k, x) => `${x.v} ${FIELDS[k].u[x.u || 0]}`.trim();
  function showReview() {
    dlgReview.innerHTML = '';
    const cur = ABC.get();
    const list = el('div');
    for (const k of ABC.ids) {
      const p = pending[k]; if (!p) continue;
      const cb = el('input', { type: 'checkbox' }); cb.checked = p.on;
      cb.addEventListener('change', () => { p.on = cb.checked; upd(); });
      const old = cur[k];
      const low = p.conf != null && p.conf < LOW_CONF;
      list.appendChild(el('label', { cls: 'rv' }, [cb, el('span', { text: FIELDS[k].label }), el('b', { text: fmt(k, p) }),
        el('span', { cls: 'rr' }, [p.raw,
          p.assumed ? el('span', { cls: 'tag warn', text: 'Decimal point inserted' }) : null,
          low ? el('span', { cls: 'tag warn', text: 'Low OCR confidence' }) : null,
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
    const applyPost = isNative ? el('button', { type: 'button', cls: 'pri' }, ['Apply and post']) : null;
    const upd = () => { apply.textContent = 'Apply ' + Object.values(pending).filter(p => p.on).length; };
    upd();
    const doApply = () => {
      const vals = {}; for (const k in pending) if (pending[k].on) vals[k] = pending[k];
      const opts = sampCb && sampCb.checked ? { samp: pendingSample } : {};
      ABC.fill(vals, opts);
      if (isNative) { save(LS_CASE, ABC.get()); setStatus('unsaved'); }
      const n = Object.keys(vals).length;
      pending = {}; pendingSample = null; pendingDebug = []; dlgReview.close(); haptic();
      return n;
    };
    apply.addEventListener('click', () => { const n = doApply(); toast(n + ' value' + (n === 1 ? '' : 's') + ' filled. Check them against the screen.'); });
    if (applyPost) applyPost.addEventListener('click', () => { doApply(); post(); });
    const discard = btn('Discard', () => { pending = {}; pendingSample = null; pendingDebug = []; dlgReview.close(); toast('OCR values discarded'); });
    const more = isNative ? btn('Add photo', () => { dlgReview.close(); A.capture(); }) : null;
    const dbg = isNative ? el('button', { type: 'button', cls: 'linkish', on: { click: copyDebug } }, ['Copy OCR debug']) : null;
    dlgReview.append(el('h3', { text: 'Values read from the photo' }),
      el('p', { cls: 'note', text: 'Only listed lab labels are read; names, MRN and dates are ignored. Uncheck anything wrong. Newest column is used.' }),
      list, dbg, el('div', { cls: 'acts' }, [more, discard, apply, applyPost]));
    if (!dlgReview.open) dlgReview.showModal();
  }
  // Rows with allowlisted labels only, with their value text, box and confidence: enough to tune
  // the parser. Other text on the photo (names, MRN, dates) is not in it. Check before sending.
  function copyDebug() {
    const out = JSON.stringify({ app: VERSION, pages: pendingDebug }, null, 1);
    A.copy(out); haptic();
    toast('OCR debug copied (allowlisted lab rows only). Check it before sending.', 6000);
  }
  window.AbgBridge = {
    onOcr(page) {
      try {
        const r = OCR.parse([page]);
        pendingDebug.push(r.debug);
        for (const k in r.values) {
          const nv = r.values[k], p = pending[k];
          if (p && p.v !== nv.v) { if (!p.alt.includes(nv.v)) p.alt.push(nv.v); }
          else if (!p) pending[k] = Object.assign({ on: !(nv.conf != null && nv.conf < VERY_LOW_CONF) }, nv);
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
    el('p', { cls: 'note', text: isNative ? 'Token and passphrase are stored encrypted by the phone\'s keystore. Use the same passphrase on the PC.'
      : 'Stored in this browser only. Use the same passphrase as on the phone. A newer posted case loads automatically when this tab is opened or comes to the front, unless you have edited the form.' }),
    field('pass', 'Passphrase', 'password'),
    isNative ? field('token', 'GitHub token', 'password', 'fine-grained, acid-base-calculator only, Contents read and write') : null,
    el('details', {}, [el('summary', { text: 'Advanced' }), field('slot', 'Slot'), field('owner', 'Owner'), field('repo', 'Repository'), field('branch', 'Branch')]),
    el('div', { cls: 'acts' }, [
      btn('Cancel', () => dlgSet.close()),
      btn('Save', () => { for (const k in inputs) CFG[k] = inputs[k].value.trim(); saveCfg(); dlgSet.close(); toast('Settings saved on this device'); etag = null; autoCheck(); }, 'pri')]));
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

  // ---------- GitHub post ----------
  // Each post is a new commit with no parent, force-written to the data branch, so the branch
  // never accumulates older encrypted cases. Other slots' files are carried into the new commit.
  const repoApi = () => `https://api.github.com/repos/${encodeURIComponent(CFG.owner)}/${encodeURIComponent(CFG.repo)}`;
  const filePath = () => `data/${CFG.slot || 'latest'}.enc.json`;
  const fileApi = () => `${repoApi()}/contents/data/${encodeURIComponent(CFG.slot || 'latest')}.enc.json`;
  let busy = false;
  async function gh(path, method, body) {
    const h = { Authorization: 'Bearer ' + CFG.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (body) h['Content-Type'] = 'application/json';
    const r = await fetch(repoApi() + path, { method: method || 'GET', headers: h, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    if (!r.ok && !(method === undefined && r.status === 404)) throw new Error('GitHub ' + r.status + ' ' + (await r.text()).slice(0, 120));
    return r.status === 404 ? null : r.json();
  }
  async function post() {
    if (!CFG.pass) return toast('Set a passphrase in Settings first.');
    if (!CFG.token) return toast('Set a GitHub token in Settings to post.');
    if (!ABC.note()) return toast('Nothing to post: enter or photograph values first.');
    if (busy) return; busy = true; toast('Posting...', 20000);
    try {
      const boxed = await encryptObj({ state: ABC.get(), note: ABC.note(), postedAt: new Date().toISOString(), app: VERSION }, CFG.pass);
      const br = encodeURIComponent(CFG.branch);
      const ref = await gh(`/git/ref/heads/${br}`);
      const keep = [];
      if (ref) {
        const commit = await gh(`/git/commits/${ref.object.sha}`);
        const tree = await gh(`/git/trees/${commit.tree.sha}?recursive=1`);
        for (const t of (tree && tree.tree) || []) {
          if (t.type === 'blob' && /^data\/[^/]+\.enc\.json$/.test(t.path) && t.path !== filePath()) keep.push({ path: t.path, mode: '100644', type: 'blob', sha: t.sha });
        }
      }
      const tree = await gh('/git/trees', 'POST', { tree: keep.concat([{ path: filePath(), mode: '100644', type: 'blob', content: JSON.stringify(boxed) }]) });
      const commit = await gh('/git/commits', 'POST', { message: 'update ' + (CFG.slot || 'latest'), tree: tree.sha, parents: [] });
      if (ref) await gh(`/git/refs/heads/${br}`, 'PATCH', { sha: commit.sha, force: true });
      else await gh('/git/refs', 'POST', { ref: 'refs/heads/' + CFG.branch, sha: commit.sha });
      setStatus('posted'); haptic();
      toast('Posted. The PC loads it when the calculator tab is brought to the front.');
    } catch (e) { toast('Post failed: ' + e.message, 7000); }
    busy = false;
  }

  // ---------- PC load ----------
  // Conditional requests (ETag) answered 304 do not count against GitHub's unauthenticated limit.
  let etag = null, lastCheck = 0;
  async function fetchBox(useEtag) {
    const h = { Accept: 'application/vnd.github.raw+json' };
    if (CFG.token) h.Authorization = 'Bearer ' + CFG.token;
    if (useEtag && etag) h['If-None-Match'] = etag;
    let r = await fetch(fileApi() + '?ref=' + encodeURIComponent(CFG.branch), { headers: h, cache: 'no-store' });
    if (r.status === 304) return null;
    if (r.status === 403 || r.status === 429) {
      r = await fetch(`https://raw.githubusercontent.com/${CFG.owner}/${CFG.repo}/${CFG.branch}/${filePath()}?t=${Date.now()}`, { cache: 'no-store' });
    }
    if (r.status === 404) throw new Error('nothing posted yet');
    if (!r.ok) throw new Error('GitHub ' + r.status);
    const tag = r.headers.get('ETag');
    const box = await r.json();
    return { box, tag };
  }
  async function loadLatest(auto) {
    if (!CFG.pass) { if (!auto) { openSettings(); toast('Set the passphrase first.'); } return; }
    if (busy) return; busy = true;
    if (!auto) toast('Loading...', 20000);
    try {
      const got = await fetchBox(auto);
      if (!got) return; // unchanged since the last check
      let obj;
      try { obj = await decryptObj(got.box, CFG.pass); } catch (e) { throw new Error('wrong passphrase'); }
      etag = got.tag;
      const seen = load(LS_SEEN);
      if (auto && seen === obj.postedAt) return; // already loaded this one
      if (auto && dirty) { toast('A newer case was posted ' + new Date(obj.postedAt).toLocaleTimeString() + '. Press Load latest to replace your edits.', 8000); return; }
      ABC.set(obj.state); dirty = false;
      save(LS_SEEN, obj.postedAt);
      setStatus('loaded');
      toast((auto ? 'Newer case loaded, posted ' : 'Loaded case posted ') + new Date(obj.postedAt).toLocaleString(), 6000);
    } catch (e) { if (!auto) toast('Load failed: ' + e.message, 7000); }
    finally { busy = false; }
  }
  function autoCheck() {
    if (isNative || document.hidden || !CFG.pass) return;
    if (Date.now() - lastCheck < 10000) return;
    lastCheck = Date.now();
    loadLatest(true);
  }
  if (!isNative) {
    document.addEventListener('visibilitychange', autoCheck);
    window.addEventListener('focus', autoCheck);
    autoCheck();
    document.addEventListener('keydown', e => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'l') { e.preventDefault(); loadLatest(false); }
    });
  }
  try { if (A && A.ready) A.ready(); } catch (e) { /* ignore */ }
})();
