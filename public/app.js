'use strict';

/* ---------- utilidades e estado ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('sacada_' + k);
      return v ? JSON.parse(v) : d;
    } catch (e) { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('sacada_' + k, JSON.stringify(v)); } catch (e) {}
  }
};

let results = [];
let pendingTest = null;
let pendingLibTab = null;
let TEXTS = [];
let AI = { configured: false, model: '' };
let USER = null;
let USERS_LIST = [];
let USR_DEL = null;
let USR_BUSY = false;
let UST_DATA = null;
let UST_REQ = 0;
let UST_TAB = 'resumo';
let hydratingPrefs = false;
let prefsPatch = {};
let prefsTimer = null;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString('pt-BR');
const sec = n => n.toFixed(1).replace('.', ',') + ' s';
const rand = n => Math.floor(Math.random() * n);
const shuffle = a => {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const wordsOf = s => s.trim().split(/\s+/).filter(Boolean);
const dayKey = t => {
  const d = new Date(t);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
};

const EXN = {
  teste: 'Teste', guia: 'Guia visual', rsvp: 'RSVP',
  schulte: 'Schulte', flash: 'Flash', periferia: 'Periferia',
  busca: 'Busca', treino: 'Treino'
};

const VIEW_TITLES = {
  inicio: 'Dashboard', fundamentos: 'Fundamentos', teste: 'Teste',
  guia: 'Guia visual', rsvp: 'RSVP', schulte: 'Tabela de Schulte',
  flash: 'Flash', periferia: 'Periferia', busca: 'Busca visual',
  treino: 'Treinos', livros: 'Livros', biblioteca: 'Biblioteca', historico: 'Histórico',
  usuarios: 'Usuários'
};

const READ_VIEWS = new Set(['fundamentos', 'teste', 'guia', 'rsvp']);
const FOCUS_VIEWS = new Set(['guia', 'rsvp', 'schulte', 'flash', 'periferia', 'busca', 'treino']);

/* ícones SVG consistentes */
const IC = {
  play: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none"/></svg>',
  stop: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none"/></svg>',
  sun: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
  sepia: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>',
  moon: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
  spin: '<span class="spin" aria-hidden="true"></span>'
};

/* ---------- tela de abertura ---------- */
const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const SP = { at: 0, timers: [] };
function showSplash() {
  SP.timers.forEach(clearTimeout);
  SP.at = performance.now();
  $('#sp-fail').hidden = true;
  $('#sp-load').hidden = false;
  clearTimeout(window.spSlow);
  window.spSlow = setTimeout(() => {
    $('#sp-msg').textContent = 'Está demorando mais que o normal.';
    $('#sp-fail').hidden = false;
  }, 12000);
  $('#splash').classList.remove('out');
  $('#splash').hidden = false;
  document.body.classList.add('booting');
}
function hideSplash() {
  if (!document.body.classList.contains('booting')) return;
  clearTimeout(window.spSlow);
  document.body.classList.remove('booting');
  // no app instalado, a animação de abertura (1 s) termina antes de sair; no navegador, sai assim que carrega
  const min = STANDALONE && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 1100 : 0;
  SP.timers = [setTimeout(() => {
    $('#splash').classList.add('out');
    SP.timers.push(setTimeout(() => { $('#splash').hidden = true; }, 260));
  }, Math.max(0, SP.at + min - performance.now()))];
}
function failSplash() {
  clearTimeout(window.spSlow);
  $('#sp-msg').textContent = navigator.onLine
    ? 'O servidor não respondeu. Verifique sua conexão; o Sacada continua tentando.'
    : 'Você está sem conexão. O Sacada abre assim que a internet voltar.';
  $('#sp-load').hidden = true;
  $('#sp-fail').hidden = false;
}

/* ---------- toast ---------- */
let toastTimer = null;
function toast(msg, opts) {
  const o = opts || {};
  const box = $('#toast');
  clearTimeout(toastTimer);
  $('#toast-msg').textContent = msg;
  const act = $('#toast-act');
  if (o.actionLabel && o.onAction) {
    act.textContent = o.actionLabel;
    act.hidden = false;
    act.onclick = () => { box.hidden = true; o.onAction(); };
  } else {
    act.hidden = true;
    act.onclick = null;
  }
  box.className = 'toast' + (o.type ? ' ' + o.type : '');
  box.hidden = false;
  if (!o.sticky) toastTimer = setTimeout(() => { box.hidden = true; }, o.actionLabel ? 6500 : 4200);
}
$('#toast-close').onclick = () => { clearTimeout(toastTimer); $('#toast').hidden = true; };

/* ---------- autenticação ---------- */
const AUTH = {
  get() { try { return localStorage.getItem('sacada_auth') || ''; } catch (e) { return ''; } },
  set(t) { try { t ? localStorage.setItem('sacada_auth', t) : localStorage.removeItem('sacada_auth'); } catch (e) {} }
};

function authHeaders() {
  const t = AUTH.get();
  return t ? { Authorization: 'Bearer ' + t } : {};
}

function queuePrefsSync(patch) {
  if (hydratingPrefs || !USER || !AUTH.get()) return;
  prefsPatch = Object.assign(prefsPatch, patch);
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => {
    const body = prefsPatch;
    prefsPatch = {};
    api('PATCH', '/api/me/prefs', body).then(r => {
      if (USER && r && r.prefs) USER.prefs = r.prefs;
    }).catch(() => {});
  }, 400);
}

function hydratePrefs(p) {
  if (!p || typeof p !== 'object') return;
  hydratingPrefs = true;
  try {
    if (p.theme) setTheme(p.theme);
    if (p.sidebar) setSidebar(p.sidebar === 'collapsed');
    if (p.read && typeof p.read === 'object') {
      Object.assign(READ, p.read);
      applyReadPrefs();
    }
    if (p.pf_w && [...$('#pf-w').options].some(o => o.value === String(p.pf_w))) {
      $('#pf-w').value = String(p.pf_w);
      pfWidth();
      try { localStorage.setItem('sacada_pf_w', String(p.pf_w)); } catch (e) {}
    }
    if (p.tr_bpm) trSetBpm(p.tr_bpm); else trSetBpm(150);
    store.set('tr_lvl', (p.tr_lvl && typeof p.tr_lvl === 'object') ? p.tr_lvl : {});
    store.set('tr_help', !!p.tr_help);
  } finally {
    hydratingPrefs = false;
  }
}

function applyUser(u) {
  USER = u || null;
  const isAdmin = !!(USER && USER.role === 'admin');
  $('#nav-users').hidden = !isAdmin;
  $('#lg-shared-wrap').hidden = !isAdmin;
  $('#la-shared-wrap').hidden = !isAdmin;
  const card = $('#sb-user');
  if (!USER) {
    card.hidden = true;
    return;
  }
  const parts = USER.name.trim().split(/\s+/).filter(Boolean);
  const initials = ((parts[0] ? parts[0][0] : 'U') + (parts[1] ? parts[1][0] : '')).toUpperCase();
  $('#sb-avatar').textContent = initials;
  $('#sb-uname').textContent = USER.name;
  $('#sb-uemail').textContent = USER.email;
  card.hidden = false;
  hydratePrefs(USER.prefs);
}

function logout(msg) {
  clearTimeout(prefsTimer);
  prefsPatch = {};
  AUTH.set('');
  USER = null;
  results = [];
  TEXTS = [];
  USERS_LIST = [];
  USR_DEL = null;
  UST_DATA = null;
  UST_REQ++;
  bkReset();
  document.body.classList.add('locked');
  hideSplash();
  $('#sb-user').hidden = true;
  $('#nav-users').hidden = true;
  $('#lg-shared-wrap').hidden = true;
  $('#la-shared-wrap').hidden = true;
  ['#usr-edit', '#usr-stats', '#pw-modal', '#lb-preview', '#tr-help', '#bk-edit', '#bk-log', '#bk-goalm', '#pwa-ios', '#notif'].forEach(sel => {
    try { const d = $(sel); if (d && d.open) d.close(); } catch (e) {}
  });
  stopAllExercises();
  setFocus(false);
  setPlaying(false);
  $('#lg-msg').textContent = msg || '';
  $('#lg-pass').value = '';
  $('#lg-email').focus();
}

async function checkAuth() {
  const r = await fetch('/api/auth', { headers: authHeaders() });
  if (!r.ok) throw new Error('Erro ' + r.status + ' no servidor.');
  const d = await r.json();
  if (d.valid && d.user) applyUser(d.user);
  return { ok: !d.required || d.valid, user: d.user || null };
}

async function api(method, url, body) {
  const h = authHeaders();
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let d = null;
  try { d = await r.json(); } catch (e) {}
  if (r.status === 401 && d && d.auth) {
    logout(d.error);
    const e = new Error(d.error);
    e.auth = true;
    throw e;
  }
  if (!r.ok) throw new Error((d && d.error) || 'Erro ' + r.status + ' no servidor.');
  return d;
}

function logResult(ex, data) {
  const r = Object.assign({ ex, t: Date.now() }, data);
  results.push(r);
  updateNavBadges();
  api('POST', '/api/resultados', r).catch(() => {});
}

/* ---------- tema, sidebar, preferências de leitura e modo foco ---------- */
const THEMES = ['light', 'sepia', 'dark'];
const THEME_INFO = {
  light: { label: 'Papel', icon: IC.sun, bg: '#F8F6F1' },
  sepia: { label: 'Sépia', icon: IC.sepia, bg: '#EFE7D6' },
  dark: { label: 'Noite', icon: IC.moon, bg: '#141311' }
};

function setTheme(t) {
  if (!THEMES.includes(t)) t = 'light';
  document.documentElement.dataset.theme = t;
  $('meta[name=theme-color]').content = THEME_INFO[t].bg;
  try { localStorage.setItem('sacada_theme', t); } catch (e) {}
  $$('[data-theme-opt]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeOpt === t)));
  const cyc = $('#theme-cycle');
  if (cyc) {
    const info = THEME_INFO[t];
    const next = THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
    cyc.innerHTML = info.icon;
    cyc.title = 'Tema: ' + info.label + ' (clique para ' + THEME_INFO[next].label + ')';
    cyc.setAttribute('aria-label', cyc.title);
  }
  queuePrefsSync({ theme: t });
}

$$('[data-theme-opt]').forEach(b => b.onclick = () => setTheme(b.dataset.themeOpt));
$('#theme-cycle').onclick = () => {
  const curTheme = document.documentElement.dataset.theme || 'light';
  setTheme(THEMES[(THEMES.indexOf(curTheme) + 1) % THEMES.length]);
};
setTheme(document.documentElement.dataset.theme || 'light');

function setSidebar(collapsed) {
  const state = collapsed ? 'collapsed' : 'open';
  document.documentElement.dataset.sidebar = state;
  try { localStorage.setItem('sacada_sidebar', state); } catch (e) {}
  const btn = $('#sb-toggle');
  btn.title = collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral';
  btn.setAttribute('aria-label', btn.title);
  setTimeout(() => {
    if (cur === 'inicio') renderChart(results.filter(r => r.ex === 'teste'));
    trFit();
  }, 220);
  queuePrefsSync({ sidebar: state });
}

$('#sb-toggle').onclick = () => setSidebar(document.documentElement.dataset.sidebar !== 'collapsed');

function openDrawer(open) {
  const sb = $('#sidebar'), bd = $('#sb-backdrop'), btn = $('#nav-open');
  sb.classList.toggle('open', open);
  bd.classList.toggle('open', open);
  bd.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
}
$('#nav-open').onclick = () => openDrawer(true);
$('#sb-close').onclick = () => openDrawer(false);
$('#sb-backdrop').onclick = () => openDrawer(false);

function updateNavBadges() {
  const today = dayKey(Date.now());
  const done = new Set(results.filter(r => dayKey(r.t) === today).map(r => r.ex));
  if (BK.days.has(isoDay(new Date()))) done.add('livros');
  $$('#nav .nav-link').forEach(a => {
    const ex = a.getAttribute('href').slice(1);
    a.classList.toggle('is-done', done.has(ex));
  });
}

/* Preferências de leitura */
const READ = Object.assign({ size: 19, measure: 62, leading: 1.8, countdown: true }, store.get('read', {}));

function applyReadPrefs() {
  const d = document.documentElement;
  d.style.setProperty('--read-size', READ.size + 'px');
  d.style.setProperty('--read-measure', READ.measure + 'ch');
  d.style.setProperty('--read-leading', String(READ.leading));
  store.set('read', READ);
  $('#rp-size-v').textContent = READ.size + ' px';
  $$('[data-read-size]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.readSize === READ.size)));
  $$('[data-read-measure]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.readMeasure === READ.measure)));
  $$('[data-read-leading]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.readLeading === READ.leading)));
  $('#rp-cd').checked = !!READ.countdown;
  queuePrefsSync({ read: { size: READ.size, measure: READ.measure, leading: READ.leading, countdown: !!READ.countdown } });
}

function toggleReadPop(anchor) {
  const pop = $('#read-pop');
  if (!pop.hidden && pop._anchor === anchor) {
    pop.hidden = true;
    pop._anchor = null;
    return;
  }
  pop._anchor = anchor;
  pop.hidden = false;
  const rect = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth || 300;
  const ph = pop.offsetHeight || 260;
  let left = Math.min(innerWidth - pw - 12, Math.max(12, rect.right - pw));
  let top = rect.bottom + 8;
  if (top + ph > innerHeight - 12) top = Math.max(12, rect.top - ph - 8);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}

$$('[data-read-prefs]').forEach(b => b.onclick = e => {
  e.stopPropagation();
  toggleReadPop(b);
});
$$('[data-read-size]').forEach(b => b.onclick = () => { READ.size = +b.dataset.readSize; applyReadPrefs(); });
$$('[data-read-measure]').forEach(b => b.onclick = () => { READ.measure = +b.dataset.readMeasure; applyReadPrefs(); });
$$('[data-read-leading]').forEach(b => b.onclick = () => { READ.leading = +b.dataset.readLeading; applyReadPrefs(); });
$('#rp-cd').onchange = e => { READ.countdown = e.target.checked; applyReadPrefs(); };

document.addEventListener('click', e => {
  const pop = $('#read-pop');
  if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-read-prefs]')) {
    pop.hidden = true;
    pop._anchor = null;
  }
});
applyReadPrefs();

/* Modo Foco e Atenuação */
function setPlaying(on) {
  document.body.classList.toggle('is-playing', !!on);
  keepAwake(!!on);
}

/* Impede a tela do celular de apagar no meio de uma leitura ou treino. */
const WAKE = { on: false, lock: null };
async function keepAwake(on) {
  WAKE.on = on;
  if (!on) {
    if (WAKE.lock) { WAKE.lock.release().catch(() => {}); WAKE.lock = null; }
    return;
  }
  if (WAKE.lock || !navigator.wakeLock || document.hidden) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!WAKE.on || WAKE.lock) return l.release();
    WAKE.lock = l;
    l.addEventListener('release', () => { if (WAKE.lock === l) WAKE.lock = null; });
  } catch (e) { /* bateria fraca ou sem suporte: segue sem */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && WAKE.on) keepAwake(true); });

function setFocus(on) {
  document.body.classList.toggle('focus-mode', !!on);
  $('#focus-bar').hidden = !on;
  $$('[data-focus-btn]').forEach(b => b.setAttribute('aria-pressed', String(!!on)));
  syncFocusBar();
  setTimeout(() => trFit(), 40);
}

function syncFocusBar() {
  if (!document.body.classList.contains('focus-mode')) return;
  $('#fb-title').textContent = VIEW_TITLES[cur] || 'Modo foco';
  $('#fb-prefs').hidden = !READ_VIEWS.has(cur);
  const acts = $('#fb-acts');
  acts.innerHTML = '';
  let stat = '';

  const mirrorBtn = (origSel, label, cls) => {
    const orig = $(origSel);
    if (!orig) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm ' + (cls || '');
    b.innerHTML = orig.innerHTML || esc(label || orig.textContent);
    if (orig.disabled) b.disabled = true;
    b.onclick = () => orig.click();
    acts.append(b);
  };

  if (cur === 'guia') {
    stat = $('#gd-ppm-o').textContent + ' · ' + (G.spans.length ? G.i + '/' + G.spans.length + ' pal.' : '');
    const addStep = (d, lbl) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn sm';
      b.textContent = lbl;
      b.onclick = () => { const r = $('#gd-ppm'); r.value = +r.value + d; r.oninput(); };
      acts.append(b);
    };
    addStep(-10, '−10');
    addStep(10, '+10');
    mirrorBtn('#gd-play', null, 'primary');
    mirrorBtn('#gd-reset', 'Reiniciar');
  } else if (cur === 'rsvp') {
    stat = ($('#rs-live-ppm').textContent || $('#rs-ppm-o').textContent) + (R.tokens.length ? ' · ' + R.i + '/' + R.tokens.length + ' pal.' : '');
    const addStep = (d, lbl) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn sm';
      b.textContent = lbl;
      b.onclick = () => { const r = $('#rs-ppm'); r.value = +r.value + d; r.oninput(); };
      acts.append(b);
    };
    addStep(-10, '−10');
    addStep(10, '+10');
    mirrorBtn('#rs-play', null, 'primary');
    mirrorBtn('#rs-reset', 'Reiniciar');
  } else if (cur === 'teste') {
    stat = $('#ts-meta').textContent;
    if (!$('#ts-doneRow').hidden) mirrorBtn('#ts-done', 'Terminei de ler', 'accent');
  } else if (cur === 'schulte') {
    stat = $('#sc-timer').textContent + ' · ' + $('#sc-next').textContent;
    mirrorBtn('#sc-start', null, 'primary');
  } else if (cur === 'flash') {
    stat = $('#fl-lvl').textContent + ' · ' + $('#fl-count').textContent;
    mirrorBtn('#fl-start', null, 'primary');
  } else if (cur === 'periferia') {
    stat = $('#pf-dist').textContent + ' · ' + $('#pf-count').textContent;
    mirrorBtn('#pf-start', null, 'primary');
  } else if (cur === 'busca') {
    stat = $('#bs-timer').textContent;
    mirrorBtn('#bs-start', null, 'primary');
  } else if (cur === 'treino') {
    stat = $('#tr-title').textContent + ' · ' + $('#tr-bpm').value + ' bpm · ' + $('#tr-time').textContent;
    mirrorBtn('#tr-timer', null, 'primary');
    mirrorBtn('#tr-metro', null, MT.on ? 'accent' : '');
    if (!$('#tr-end').disabled) mirrorBtn('#tr-end', null, 'danger');
  }
  $('#fb-stat').textContent = stat;
}

$$('[data-focus-btn]').forEach(b => b.onclick = () => setFocus(!document.body.classList.contains('focus-mode')));
$('#fb-exit').onclick = () => setFocus(false);

/* Contagem regressiva 3-2-1 cancelável */
function startCountdown(overlay, onDone) {
  if (!READ.countdown) { onDone(); return () => {}; }
  let step = 3;
  let timer = null;
  let cancelled = false;
  const draw = () => {
    overlay.innerHTML = '<div class="cd-num">' + step + '</div><div class="cd-sub">Prepare o olhar</div>';
    overlay.hidden = false;
  };
  draw();
  const next = () => {
    if (cancelled) return;
    step--;
    if (step > 0) {
      draw();
      timer = setTimeout(next, 600);
    } else {
      overlay.hidden = true;
      overlay.innerHTML = '';
      onDone();
    }
  };
  timer = setTimeout(next, 600);
  return () => {
    cancelled = true;
    clearTimeout(timer);
    overlay.hidden = true;
    overlay.innerHTML = '';
  };
}

/* ---------- textos & parágrafos ---------- */
function getText(id) {
  return TEXTS.find(t => t.id === id) || TEXTS[0] || {
    id: '', title: '', body: 'Nenhum texto cadastrado. Abra a Biblioteca e cadastre ou gere um texto.', qs: null, words: 11
  };
}

function testCount() {
  const c = {};
  results.forEach(r => { if (r.ex === 'teste') c[r.text] = (c[r.text] || 0) + 1; });
  return c;
}

function fillSelects() {
  const cnt = testCount();
  $$('.textsel').forEach(s => {
    const v = s.value, isT = s.id === 'ts-text';
    s.innerHTML = '';
    TEXTS.forEach(t => {
      let l = t.title + ' (' + t.words + ' palavras)';
      if (isT) l += !t.qs ? ' · sem questionário' : cnt[t.id] ? ' · testado ' + cnt[t.id] + '×' : ' · inédito';
      s.add(new Option(l, t.id));
    });
    if (v && TEXTS.some(t => t.id === v)) s.value = v;
    else if (isT) {
      const nx = TEXTS.find(t => t.qs && !cnt[t.id]) || TEXTS.find(t => t.qs);
      if (nx) s.value = nx.id;
    }
  });
  updateTestMeta();
}

function paragraphs(body, box, spans, n, groups) {
  box.innerHTML = '';
  let gi = 0;
  body.trim().split(/\n\s*\n/).forEach(p => {
    const el = document.createElement('p');
    if (spans) {
      const ws = wordsOf(p);
      for (let i = 0; i < ws.length; i += n || 1) {
        const gw = document.createElement('span');
        gw.className = 'gg';
        gw.dataset.gi = String(gi++);
        const g = [];
        ws.slice(i, i + (n || 1)).forEach((w, j) => {
          const s = document.createElement('span');
          s.textContent = w;
          if (j) gw.append(' ');
          gw.append(s);
          spans.push(s);
          g.push(s);
        });
        el.append(gw, ' ');
        if (groups) groups.push(g);
      }
    } else {
      el.textContent = p.replace(/\s+/g, ' ');
    }
    box.append(el);
  });
}

/* ---------- plano, dashboard e gráficos ---------- */
function computeBaseline(list) {
  const t = list.filter(r => r.ex === 'teste');
  if (!t.length) return null;
  const last = t[t.length - 1];
  const week = Math.min(3, Math.floor((Date.now() - t[0].t) / 6048e5));
  const r10 = n => Math.round(n / 10) * 10;
  return {
    last, first: t[0], week,
    guia: r10(last.ppm * [1.15, 1.25, 1.35, 1.45][week]),
    rsvp: r10(last.ppm * [1.3, 1.45, 1.6, 1.75][week])
  };
}
function baseline() { return computeBaseline(results); }

function computeStreak(list) {
  const days = new Set(list.map(r => dayKey(r.t)));
  let s = 0, d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { s++; d.setDate(d.getDate() - 1); }
  return { streak: s, activeDays: days.size };
}

function buildSteps(b, tests) {
  const steps = [
    ['schulte', 'Tabela de Schulte', 'Aquecimento da atenção visual. Duas ou três tabelas.', '2 min'],
    ['periferia', 'Periferia', 'Uma série de 12 rodadas.', '2 min'],
    ['flash', 'Flash', 'Palavras ou frases, 10 rodadas.', '2 min'],
    ['guia', 'Guia visual', b ? 'Alvo de hoje: ' + b.guia + ' ppm.' : 'O exercício principal. Um texto inteiro.', '5 min'],
    ['rsvp', 'RSVP', b ? 'Alvo de hoje: ' + b.rsvp + ' ppm.' : 'Sobrecarga de ritmo. Um texto.', '3 min'],
    ['teste', 'Teste com compreensão', tests.length ? 'Uma vez por semana, com texto novo.' : 'Comece por aqui.', '4 min']
  ];
  if (!tests.length) steps.unshift(steps.pop());
  return steps;
}

function nextStepInfo(excludeEx) {
  const b = baseline(), tests = results.filter(r => r.ex === 'teste');
  const today = dayKey(Date.now());
  const done = new Set(results.filter(r => dayKey(r.t) === today).map(r => r.ex));
  const steps = buildSteps(b, tests);
  return steps.find(x => !done.has(x[0]) && x[0] !== excludeEx) || null;
}

function deltaInfo(curVal, prevVal, unit) {
  if (curVal == null || prevVal == null || prevVal === 0) return null;
  const diff = Math.round(curVal - prevVal);
  if (diff === 0) return null;
  return {
    text: (diff > 0 ? '+' : '') + fmt(diff) + (unit ? ' ' + unit : ''),
    cls: diff > 0 ? 'up' : 'down'
  };
}

function setDeltaBadge(el, curVal, prevVal, unit) {
  const d = deltaInfo(curVal, prevVal, unit);
  if (!d) { el.hidden = true; return; }
  el.textContent = d.text;
  el.className = 'stat-delta ' + d.cls;
  el.hidden = false;
}

function renderDash() {
  const b = baseline(), tests = results.filter(r => r.ex === 'teste');
  const prev = tests.length >= 2 ? tests[tests.length - 2] : null;

  $('#st-ppm').textContent = b ? fmt(b.last.ppm) : '–';
  $('#st-comp').textContent = b && b.last.comp != null ? Math.round(b.last.comp * 100) + '%' : '–';
  const curEf = b && b.last.comp != null ? b.last.ppm * b.last.comp : null;
  const prevEf = prev && prev.comp != null ? prev.ppm * prev.comp : null;
  $('#st-ef').textContent = curEf != null ? fmt(curEf) : '–';

  setDeltaBadge($('#st-ppm-d'), b ? b.last.ppm : null, prev ? prev.ppm : null, '');
  setDeltaBadge($('#st-ef-d'), curEf, prevEf, '');

  $('#st-streak').textContent = computeStreak(results).streak;

  $('#dash-empty').hidden = tests.length > 0;
  $('#dash-sub').textContent = b
    ? 'Semana ' + (b.week + 1) + ' de 4 · Alvos atuais: Guia visual ' + b.guia + ' ppm e RSVP ' + b.rsvp + ' ppm.'
    : 'Medição e treino progressivo de leitura com compreensão.';

  $('#plan-note').textContent = b
    ? 'Semana ' + (b.week + 1) + ' do plano. Alvos calculados sobre sua base de ' + fmt(b.last.ppm) + ' ppm.'
    : 'Faça o teste primeiro. Ele define sua linha de base e as velocidades-alvo dos exercícios.';
  $('#plan-start').hidden = !b;
  $('#plan-confirm').hidden = true;
  $('#plan-reset').hidden = false;

  if (b) {
    const d0 = new Date(tests[0].t), d1 = new Date(tests[0].t + b.week * 6048e5 + 6048e5);
    $('#plan-start-txt').textContent = 'Plano iniciado em ' + d0.toLocaleDateString('pt-BR') + '. A semana ' + (b.week + 1) + (b.week < 3 ? ' termina em ' + d1.toLocaleDateString('pt-BR') + '.' : ' é a última; os alvos ficam fixos.');
  }

  $$('#plan-table tr').forEach((tr, i) => {
    if (!i) return;
    const c = tr.cells, k = i - 1;
    if (c[1].dataset.rel == null) { c[1].dataset.rel = c[1].textContent; c[2].dataset.rel = c[2].textContent; }
    const r10 = n => Math.round(n / 10) * 10;
    c[1].textContent = b ? r10(b.last.ppm * [1.15, 1.25, 1.35, 1.45][k]) + ' ppm' : c[1].dataset.rel;
    c[2].textContent = b ? r10(b.last.ppm * [1.3, 1.45, 1.6, 1.75][k]) + ' ppm' : c[2].dataset.rel;
    tr.classList.toggle('plan-now', !!b && k === b.week);
  });

  const today = dayKey(Date.now());
  const done = new Set(results.filter(r => dayKey(r.t) === today).map(r => r.ex));
  const steps = buildSteps(b, tests);
  const doneCount = steps.filter(x => done.has(x[0])).length;
  $('#steps-prog').textContent = doneCount + ' de ' + steps.length;
  $('#steps-bar').style.width = (100 * doneCount / steps.length) + '%';

  const nxt = steps.find(x => !done.has(x[0]));
  const cta = $('#dash-cta');
  cta.hidden = !tests.length;
  if (tests.length) {
    if (nxt) {
      cta.textContent = 'Continuar: ' + nxt[1];
      cta.href = '#' + nxt[0];
    } else {
      cta.textContent = 'Sessão concluída · Ver histórico';
      cta.href = '#historico';
    }
  }

  $('#steps').innerHTML = steps.map(x =>
    '<li class="' + (done.has(x[0]) ? 'done' : '') + '"><a href="#' + x[0] + '"><span class="tick"></span><span><strong>' + x[1] + '</strong><small>' + x[2] + '</small></span><span class="min">' + x[3] + '</span></a></li>'
  ).join('');

  renderReadCard();
  renderChart(tests);
}

function renderTestChart(el, tip, tests, opts) {
  const o = opts || {};
  const gradId = o.gradId || 'ef-grad';
  const emptyText = o.emptyText || 'Seu primeiro teste aparece aqui';
  tip.hidden = true;
  const W = Math.max(280, el.clientWidth || 560), H = 230, L = 40, R = 44, T = 14, B = 26;
  const maxV = Math.max(400, ...tests.map(t => t.ppm));
  const yMax = Math.ceil(maxV * 1.1 / 100) * 100;
  const y = v => T + (H - T - B) * (1 - v / yMax);
  const x = i => tests.length < 2 ? L + (W - L - R) / 2 : L + (W - L - R) * i / (tests.length - 1);

  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Evolução da velocidade de leitura nos testes">';
  s += '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--good)" stop-opacity="0.18"/><stop offset="100%" stop-color="var(--good)" stop-opacity="0"/></linearGradient></defs>';
  s += '<rect x="' + L + '" y="' + y(300) + '" width="' + (W - L - R) + '" height="' + (y(200) - y(300)) + '" fill="var(--band)"/>';
  for (let v = 0; v <= yMax; v += 100) {
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--line)" stroke-width="1"/>';
    s += '<text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end" fill="var(--muted)" style="font:11px var(--mono)">' + v + '</text>';
  }
  s += '<text x="' + (L + 8) + '" y="' + (y(300) + 15) + '" fill="var(--muted)" style="font:11.5px var(--ui)">faixa típica de adulto, 200 a 300 ppm</text>';

  if (!tests.length) {
    s += '<text x="' + (L + (W - L - R) / 2) + '" y="' + (y(100) + 4) + '" text-anchor="middle" fill="var(--ink)" style="font:600 14px var(--ui)">' + esc(emptyText) + '</text>';
  } else {
    const efPts = tests.map((t, i) => t.comp != null ? [x(i), y(t.ppm * t.comp)] : null).filter(Boolean);
    if (efPts.length > 1) {
      const baseY = y(0).toFixed(1);
      const areaD = 'M' + efPts[0][0].toFixed(1) + ' ' + baseY + ' L' + efPts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + ' L' + efPts[efPts.length - 1][0].toFixed(1) + ' ' + baseY + ' Z';
      s += '<path d="' + areaD + '" fill="url(#' + gradId + ')"/>';
    }

    const line = (f, st) => {
      const pts = tests.map((t, i) => f(t) == null ? null : [x(i), y(f(t))]).filter(Boolean);
      if (!pts.length) return '';
      return (pts.length > 1 ? '<path d="M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + '" fill="none" ' + st + '/>' : '') +
        pts.map(p => '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.5" fill="var(--surface)" ' + st.replace(/stroke-dasharray="[^"]*"/, '') + '/>').join('');
    };
    s += line(t => t.comp != null ? t.ppm * t.comp : null, 'stroke="var(--good)" stroke-width="2" stroke-dasharray="5 4"');
    s += line(t => t.ppm, 'stroke="var(--accent)" stroke-width="2.2"');

    const MM = 3, mm = [], win = [];
    tests.forEach((t, i) => {
      if (t.comp == null) return;
      win.push(t.ppm * t.comp);
      if (win.length > MM) win.shift();
      if (win.length === MM) mm.push([x(i), y(win.reduce((a, b) => a + b, 0) / MM)]);
    });
    if (mm.length > 1) {
      s += '<path d="M' + mm.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + '" fill="none" stroke="var(--ink)" stroke-opacity=".42" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
    }

    const l = tests[tests.length - 1];
    s += '<text x="' + (x(tests.length - 1) + 8) + '" y="' + (y(l.ppm) + 4) + '" fill="var(--ink)" style="font:600 12px var(--mono)">' + fmt(l.ppm) + '</text>';
    if (l.comp != null && Math.abs(y(l.ppm) - y(l.ppm * l.comp)) > 13) {
      s += '<text x="' + (x(tests.length - 1) + 8) + '" y="' + (y(l.ppm * l.comp) + 4) + '" fill="var(--good)" style="font:600 12px var(--mono)">' + fmt(l.ppm * l.comp) + '</text>';
    }
    s += '<text x="' + L + '" y="' + (H - 6) + '" fill="var(--muted)" style="font:11px var(--ui)">' + new Date(tests[0].t).toLocaleDateString('pt-BR') + '</text>';
    if (tests.length > 1) {
      s += '<text x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end" fill="var(--muted)" style="font:11px var(--ui)">' + new Date(l.t).toLocaleDateString('pt-BR') + '</text>';
    }

    tests.forEach((t, i) => {
      const cx = x(i).toFixed(1), cy = y(t.ppm).toFixed(1);
      s += '<circle class="pt-hit" cx="' + cx + '" cy="' + cy + '" r="11" fill="transparent" data-idx="' + i + '" data-cx="' + cx + '" data-cy="' + cy + '" tabindex="0" role="button" aria-label="Teste de ' + new Date(t.t).toLocaleDateString('pt-BR') + ': ' + fmt(t.ppm) + ' ppm"/>';
    });
  }
  el.innerHTML = s + '</svg>';

  if (tests.length) {
    const svg = el.querySelector('svg');
    const showTip = hit => {
      const idx = +hit.dataset.idx;
      const t = tests[idx];
      if (!t) return;
      const title = (o.textTitles && o.textTitles[t.text]) || ((TEXTS.find(item => item.id === t.text) || {}).title) || 'Texto';
      const dt = new Date(t.t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      const ef = t.comp != null ? ' · ' + Math.round(t.comp * 100) + '% · ' + fmt(t.ppm * t.comp) + ' ef.' : '';
      tip.innerHTML = '<b>' + esc(title) + '</b><span>' + dt + ' · ' + fmt(t.ppm) + ' ppm' + ef + '</span>';
      const rect = svg.getBoundingClientRect();
      const wrapW = el.clientWidth || rect.width;
      const px = (+hit.dataset.cx / W) * rect.width;
      const py = (+hit.dataset.cy / H) * rect.height;
      tip.style.left = Math.min(wrapW - 90, Math.max(90, px)) + 'px';
      tip.style.top = py + 'px';
      tip.hidden = false;
    };
    const hideTip = () => { tip.hidden = true; };
    svg.querySelectorAll('.pt-hit').forEach(hit => {
      hit.addEventListener('pointerenter', () => showTip(hit));
      hit.addEventListener('focus', () => showTip(hit));
      hit.addEventListener('pointerleave', hideTip);
      hit.addEventListener('blur', hideTip);
    });
  }
}

function renderChart(tests) {
  renderTestChart($('#chart'), $('#chart-tip'), tests, { gradId: 'ef-grad' });
}

/* ---------- teste ---------- */
const TS = {};
function updateTestMeta() {
  const metaEl = $('#ts-text-meta');
  if (!metaEl) return;
  const t = getText($('#ts-text').value);
  const cnt = testCount()[t.id] || 0;
  if (!t.id) { metaEl.textContent = ''; return; }
  const mins = Math.max(1, Math.round(t.words / 220));
  const status = !t.qs ? 'Sem questionário — mede apenas velocidade.' : cnt ? 'Já testado ' + cnt + '× anteriormente.' : 'Texto inédito com ' + t.qs.length + ' perguntas no banco.';
  metaEl.textContent = t.words + ' palavras (~' + mins + ' min) · ' + status;
}
$('#ts-text').onchange = updateTestMeta;

$('#ts-gen-btn').onclick = () => {
  pendingLibTab = 'gen';
  location.hash = '#biblioteca';
};

function tsReset() {
  $('#ts-controls').hidden = false;
  $('#ts-paper').hidden = true;
  $('#ts-doneRow').hidden = true;
  $('#ts-quiz').hidden = true;
  $('#ts-scroll-bar').style.width = '0';
  updateTestMeta();
}

function updateTsScroll() {
  if ($('#ts-paper').hidden) return;
  const p = $('#ts-paper');
  const rect = p.getBoundingClientRect();
  const total = Math.max(1, rect.height - innerHeight * 0.55);
  const scrolled = Math.min(total, Math.max(0, -rect.top + 80));
  $('#ts-scroll-bar').style.width = Math.round((scrolled / total) * 100) + '%';
}
window.addEventListener('scroll', updateTsScroll, { passive: true });

$('#ts-start').onclick = () => {
  TS.text = getText($('#ts-text').value);
  TS.qs = TS.text.qs && TS.text.qs.length
    ? shuffle(TS.text.qs).slice(0, 5).map(q => {
      const ord = shuffle(q.o.map((_, i) => i));
      return { q: q.q, o: ord.map(i => q.o[i]), a: ord.indexOf(q.a) };
    })
    : null;
  $('#ts-title').textContent = TS.text.title;
  $('#ts-meta').textContent = TS.text.words + ' palavras';
  paragraphs(TS.text.body, $('#ts-body'));
  $('#ts-controls').hidden = true;
  $('#ts-result').hidden = true;
  $('#ts-quiz').hidden = true;
  $('#ts-paper').hidden = false;
  $('#ts-doneRow').hidden = false;
  TS.t0 = performance.now();
  setFocus(true);
  updateTsScroll();
};

$('#ts-cancel').onclick = () => {
  setFocus(false);
  tsReset();
};

$('#ts-done').onclick = () => {
  const mins = (performance.now() - TS.t0) / 60000;
  TS.ppm = wordsOf(TS.text.body).length / mins;
  TS.secs = mins * 60;
  setFocus(false);
  $('#ts-paper').hidden = true;
  $('#ts-doneRow').hidden = true;
  if (!TS.qs) return tsFinish(null);
  const f = $('#ts-quiz');
  f.innerHTML =
    '<div class="quiz-head"><div><h2>Perguntas</h2><p class="note">Responda de memória.</p></div><span class="prog-pill" id="ts-qprog">0 de ' + TS.qs.length + ' respondidas</span></div>' +
    TS.qs.map((q, i) =>
      '<fieldset><legend>' + (i + 1) + '. ' + esc(q.q) + '</legend>' +
      q.o.map((o, j) => '<label><input type="radio" name="q' + i + '" id="ts-q' + i + '-' + j + '" value="' + j + '">' + esc(o) + '</label>').join('') +
      '</fieldset>'
    ).join('') +
    '<div class="row" style="margin-top:14px"><button class="btn primary" type="submit">Ver resultado</button><span class="note" id="ts-warn"></span></div>';
  f.hidden = false;
  f.onchange = () => {
    const answered = TS.qs.filter((_, i) => f.querySelector('input[name=q' + i + ']:checked')).length;
    $('#ts-qprog').textContent = answered + ' de ' + TS.qs.length + ' respondidas';
  };
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

$('#ts-quiz').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  let hit = 0;
  if (TS.qs.some((q, i) => !f.querySelector('input[name=q' + i + ']:checked'))) {
    $('#ts-warn').textContent = 'Responda todas as perguntas.';
    return;
  }
  $('#ts-warn').textContent = '';
  TS.qs.forEach((q, i) => {
    const c = f.querySelector('input[name=q' + i + ']:checked');
    if (+c.value === q.a) hit++;
    else c.parentElement.classList.add('wrong');
    f.querySelector('#ts-q' + i + '-' + q.a).parentElement.classList.add('right');
  });
  f.querySelectorAll('input,button').forEach(x => x.disabled = true);
  tsFinish(hit / TS.qs.length);
};

function tsFinish(comp) {
  const prevTests = results.filter(r => r.ex === 'teste');
  const prev = prevTests[prevTests.length - 1];
  logResult('teste', { ppm: Math.round(TS.ppm), comp, text: TS.text.id });
  let msg;
  if (comp == null) msg = 'Texto sem questionário: só a velocidade foi medida. Gere as perguntas na Biblioteca.';
  else if (comp < 0.6) msg = 'Compreensão abaixo de 60%. Você passou do seu limite neste texto; nos treinos, mantenha a velocidade sem subir esta semana.';
  else if (comp < 0.85) msg = 'Compreensão adequada. Mantenha os alvos do plano.';
  else msg = 'Compreensão alta. Há folga para forçar o ritmo nos treinos.';

  let cmpTxt = '';
  if (prev && comp != null && prev.comp != null) {
    const diffEf = Math.round(TS.ppm * comp - prev.ppm * prev.comp);
    if (diffEf !== 0) cmpTxt = ' (' + (diffEf > 0 ? '+' : '') + fmt(diffEf) + ' ppm efetivos vs. teste anterior)';
  }

  const nxt = nextStepInfo('teste');
  const nxtBtn = nxt ? '<a class="btn accent" href="#' + nxt[0] + '">Próximo: ' + nxt[1] + '</a>' : '';

  $('#ts-result').innerHTML =
    '<strong>' + fmt(TS.ppm) + ' ppm' + (comp != null ? ' · ' + Math.round(comp * 100) + '% de compreensão · ' + fmt(TS.ppm * comp) + ' ppm efetivos' : '') + '</strong>' +
    '<span>' + wordsOf(TS.text.body).length + ' palavras em ' + sec(TS.secs) + cmpTxt + '. ' + msg + '</span>' +
    '<div class="row"><button class="btn" id="ts-again" type="button">Outro texto</button><a class="btn" href="#inicio">Ver dashboard</a>' + nxtBtn + '</div>';
  $('#ts-result').hidden = false;
  $('#ts-again').onclick = () => { fillSelects(); tsReset(); $('#ts-result').hidden = true; };
  applyTargets();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- guia visual ---------- */
const G = { i: 0, k: 0, spans: [], groups: [], timer: null, playing: false, done: false, lastTop: -1, cdCancel: null };

function gdUpdateStat() {
  const tot = G.spans.length;
  const ppm = +$('#gd-ppm').value || 280;
  const remWords = Math.max(0, tot - G.i);
  const remSec = Math.ceil((remWords / ppm) * 60);
  const remTxt = remWords ? ' · ~' + (remSec >= 60 ? Math.floor(remSec / 60) + 'm ' + (remSec % 60) + 's' : remSec + 's') : '';
  $('#gd-stat').textContent = tot ? G.i + ' / ' + tot + ' palavras' + remTxt : '';
  $('#gd-bar').style.width = tot ? (100 * G.i / tot) + '%' : '0';
  syncFocusBar();
}

function gdLoad() {
  gdStop();
  const tx = getText($('#gd-text').value);
  G.spans = [];
  G.groups = [];
  G.k = 0;
  G.i = 0;
  G.done = false;
  G.lastTop = -1;
  paragraphs(tx.body, $('#gd-body'), G.spans, +$('#gd-n').value, G.groups);
  $('#gd-title').textContent = tx.title;
  $('#guia-box').scrollTop = 0;
  $('#gd-result').hidden = true;
  $('#gd-play').innerHTML = IC.play + 'Iniciar';
  gdUpdateStat();
}

function gdStop() {
  clearTimeout(G.timer);
  if (G.cdCancel) { G.cdCancel(); G.cdCancel = null; }
  G.playing = false;
  setPlaying(false);
  if (!G.done) $('#gd-play').innerHTML = IC.play + (G.i ? 'Continuar' : 'Iniciar');
  syncFocusBar();
}

function gdTick() {
  const n = +$('#gd-n').value;
  $$('#gd-body .on').forEach(s => { s.classList.remove('on'); s.classList.add('read'); });
  if (G.k >= G.groups.length) {
    G.done = true;
    G.playing = false;
    setPlaying(false);
    $('#gd-play').innerHTML = IC.play + 'Iniciar';
    logResult('guia', { ppm: +$('#gd-ppm').value, n, words: G.spans.length });
    const nxt = nextStepInfo('guia');
    const nxtBtn = nxt ? '<div class="row"><a class="btn accent" href="#' + nxt[0] + '">Próximo: ' + nxt[1] + '</a><button class="btn" id="gd-rep" type="button">Repetir texto</button></div>' : '';
    $('#gd-result').innerHTML = '<strong>' + G.spans.length + ' palavras a ' + $('#gd-ppm').value + ' ppm</strong><span>Recapitule de memória os pontos principais. Se conseguiu acompanhar com clareza, suba 20 ppm na próxima; se não, repita neste ritmo.</span>' + nxtBtn;
    $('#gd-result').hidden = false;
    const rep = $('#gd-rep');
    if (rep) rep.onclick = gdLoad;
    gdUpdateStat();
    return;
  }
  const g = G.groups[G.k++];
  g.forEach(s => s.classList.add('on'));
  const box = $('#guia-box');
  const top = g[0].offsetTop;
  if (top !== G.lastTop) {
    G.lastTop = top;
    box.scrollTop = Math.max(0, top - box.clientHeight * 0.4);
  }
  G.i += g.length;
  gdUpdateStat();
  let d = 60000 / +$('#gd-ppm').value * g.length;
  if (/[.!?]["”)]?$/.test(g[g.length - 1].textContent)) d *= 1.35;
  G.timer = setTimeout(gdTick, d);
}

function gdToggle() {
  if (G.playing) return gdStop();
  if (G.done) gdLoad();
  G.playing = true;
  setPlaying(true);
  $('#gd-play').innerHTML = IC.pause + 'Pausar';
  syncFocusBar();
  if (G.k === 0 && G.groups.length) {
    G.groups[0].forEach(s => s.classList.add('on'));
    G.cdCancel = startCountdown($('#gd-cd'), () => {
      G.cdCancel = null;
      if (!G.playing) return;
      G.groups[0].forEach(s => s.classList.remove('on'));
      gdTick();
    });
  } else {
    gdTick();
  }
}

$('#gd-body').onclick = e => {
  const gw = e.target.closest('.gg');
  if (!gw || !G.groups.length) return;
  const sel = window.getSelection();
  if (sel && sel.toString().length > 0) return;
  const idx = +gw.dataset.gi;
  if (!Number.isFinite(idx)) return;
  const wasPlaying = G.playing;
  clearTimeout(G.timer);
  if (G.cdCancel) { G.cdCancel(); G.cdCancel = null; }
  G.done = false;
  $('#gd-result').hidden = true;
  let wc = 0;
  G.groups.forEach((grp, gi) => {
    grp.forEach(s => {
      s.classList.remove('on', 'read');
      if (gi < idx) s.classList.add('read');
      else if (gi === idx && !wasPlaying) s.classList.add('on');
    });
    if (gi < idx) wc += grp.length;
  });
  G.k = idx;
  G.i = wc;
  G.lastTop = -1;
  gdUpdateStat();
  if (wasPlaying) gdTick();
};

$('#gd-play').onclick = gdToggle;
$('#gd-reset').onclick = gdLoad;
$('#gd-text').onchange = gdLoad;
$('#gd-n').onchange = gdLoad;
$('#gd-erase').onchange = e => $('#guia-box').classList.toggle('erase', e.target.checked);

/* ---------- rsvp ---------- */
const R = { i: 0, tokens: [], timer: null, playing: false, done: false, t0: 0, elapsed: 0, cdCancel: null };
const RS_END = /[.!?…]+["'”’»)\]]*$/;
const RS_COMMA = /[,;:—–]["'”’»)\]]*$/;
const RS_PAUSE = /[.!?…,;:—–]["'”’»)\]]*$/;

function rsDraw(g) {
  const st = $('#rs-stage'), s = g.join(' ');
  st.classList.toggle('multi', g.length > 1);
  let p;
  if (g.length > 1) p = Math.floor(s.length / 2);
  else {
    const l = s.replace(/[^\p{L}\p{N}]/gu, '').length;
    p = l <= 1 ? 0 : l <= 5 ? 1 : l <= 9 ? 2 : l <= 13 ? 3 : 4;
    p = Math.min(p, Math.max(0, s.length - 1));
  }
  st.children[0].textContent = s.slice(0, p);
  st.children[1].textContent = s.charAt(p);
  st.children[2].textContent = s.slice(p + 1);
}

function rsCurrentPpm() {
  let ppm = +$('#rs-ppm').value || 320;
  if ($('#rs-ramp').checked && R.tokens.length) ppm *= 1 + 0.5 * R.i / R.tokens.length;
  return Math.round(ppm);
}

function rsUpdateStat() {
  const tot = R.tokens.length;
  const ppm = rsCurrentPpm();
  $('#rs-live-ppm').textContent = ppm + ' ppm' + ($('#rs-ramp').checked ? ' (rampa)' : '');
  const remWords = Math.max(0, tot - R.i);
  const remSec = Math.ceil((remWords / Math.max(1, ppm)) * 60);
  const remTxt = remWords ? ' · ~' + (remSec >= 60 ? Math.floor(remSec / 60) + 'm ' + (remSec % 60) + 's' : remSec + 's') : '';
  $('#rs-stat').textContent = tot ? '· ' + R.i + ' / ' + tot + ' palavras' + remTxt : '';
  $('#rs-bar').style.width = tot ? (100 * R.i / tot) + '%' : '0';
  syncFocusBar();
}

function rsLoad() {
  rsStop();
  const tx = getText($('#rs-text').value);
  R.tokens = wordsOf(tx.body);
  R.i = 0;
  R.done = false;
  R.elapsed = 0;
  $('#rs-title').textContent = tx.title;
  rsDraw(['pronto']);
  $('#rs-result').hidden = true;
  $('#rs-play').innerHTML = IC.play + 'Iniciar';
  rsUpdateStat();
}

function rsStop() {
  clearTimeout(R.timer);
  if (R.cdCancel) { R.cdCancel(); R.cdCancel = null; }
  if (R.playing && R.t0) R.elapsed += performance.now() - R.t0;
  R.t0 = 0;
  R.playing = false;
  setPlaying(false);
  if (!R.done) $('#rs-play').innerHTML = IC.play + (R.i ? 'Continuar' : 'Iniciar');
  syncFocusBar();
}

function rsTick() {
  if (R.i >= R.tokens.length) {
    if (R.t0) R.elapsed += performance.now() - R.t0;
    R.t0 = 0;
    R.playing = false;
    setPlaying(false);
    R.done = true;
    $('#rs-play').innerHTML = IC.play + 'Iniciar';
    const real = R.tokens.length / Math.max(0.001, R.elapsed / 60000);
    logResult('rsvp', { ppm: +$('#rs-ppm').value, real: Math.round(real), words: R.tokens.length, ramp: $('#rs-ramp').checked });
    const nxt = nextStepInfo('rsvp');
    const nxtBtn = nxt ? '<div class="row"><a class="btn accent" href="#' + nxt[0] + '">Próximo: ' + nxt[1] + '</a><button class="btn" id="rs-rep" type="button">Repetir texto</button></div>' : '';
    $('#rs-result').innerHTML = '<strong>' + fmt(real) + ' ppm reais</strong><span>' + R.tokens.length + ' palavras em ' + sec(R.elapsed / 1000) + ', já contando as pausas de pontuação. Diga em voz alta sobre o que era o texto; se não lembrar, reduza 40 ppm.</span>' + nxtBtn;
    $('#rs-result').hidden = false;
    const rep = $('#rs-rep');
    if (rep) rep.onclick = rsLoad;
    rsUpdateStat();
    return;
  }
  const n = +$('#rs-n').value, g = [];
  while (g.length < n && R.i + g.length < R.tokens.length) {
    const w = R.tokens[R.i + g.length];
    g.push(w);
    if (RS_PAUSE.test(w)) break;
  }
  rsDraw(g);
  R.i += g.length;
  rsUpdateStat();
  let ppm = +$('#rs-ppm').value;
  if ($('#rs-ramp').checked) ppm *= 1 + 0.5 * R.i / R.tokens.length;
  const w = 60000 / ppm, last = g[g.length - 1];
  let d = w * g.length;
  if (RS_END.test(last)) d += Math.max(w * 0.9, 180);
  else if (RS_COMMA.test(last)) d += Math.max(w * 0.45, 90);
  if (g.length === 1 && last.length > 9) d += w * 0.2;
  R.timer = setTimeout(rsTick, d);
}

function rsToggle() {
  if (R.playing) return rsStop();
  if (R.done) rsLoad();
  R.playing = true;
  setPlaying(true);
  $('#rs-play').innerHTML = IC.pause + 'Pausar';
  syncFocusBar();
  if (R.i === 0 && R.tokens.length) {
    R.cdCancel = startCountdown($('#rs-cd'), () => {
      R.cdCancel = null;
      if (!R.playing) return;
      R.t0 = performance.now();
      rsTick();
    });
  } else {
    R.t0 = performance.now();
    rsTick();
  }
}

function rsSeek(delta) {
  if (R.playing || !R.tokens.length) return;
  R.done = false;
  R.i = Math.max(0, Math.min(R.tokens.length - 1, R.i + delta));
  const n = +$('#rs-n').value;
  rsDraw(R.tokens.slice(R.i, R.i + n));
  rsUpdateStat();
}

$('#rs-play').onclick = rsToggle;
$('#rs-reset').onclick = rsLoad;
$('#rs-text').onchange = rsLoad;
$('#rs-ramp').onchange = rsUpdateStat;

/* ---------- schulte ---------- */
const S = { next: 1, n: 5, t0: 0, int: null, errs: 0, on: false };

function scBest() {
  const n = +$('#sc-n').value;
  const b = results.filter(r => r.ex === 'schulte' && r.n === n).map(r => r.time);
  $('#sc-best').textContent = b.length ? 'Melhor (' + n + '×' + n + '): ' + sec(Math.min(...b)) : '';
}

function scStop() {
  clearInterval(S.int);
  S.on = false;
  setPlaying(false);
}

function scSyncDot() {
  $('#sch-dot').hidden = !$('#sc-dot-opt').checked;
}
$('#sc-dot-opt').onchange = scSyncDot;

function scReady() {
  scStop();
  S.n = +$('#sc-n').value;
  $('#sc-result').hidden = true;
  $('#sc-timer').textContent = sec(0);
  $('#sc-next').textContent = '1 a ' + (S.n * S.n);
  $('#sc-errs').textContent = '';
  $('#sc-start').innerHTML = IC.play + 'Iniciar';
  $('#sch-idle').hidden = false;
  const g = $('#sch-grid');
  g.style.gridTemplateColumns = 'repeat(' + S.n + ',1fr)';
  g.innerHTML = '';
  for (let i = 0; i < S.n * S.n; i++) {
    const b = document.createElement('button');
    b.className = 'idle';
    b.tabIndex = -1;
    b.setAttribute('aria-hidden', 'true');
    b.onclick = scStart;
    g.append(b);
  }
  scSyncDot();
  scBest();
  syncFocusBar();
}

function scStart() {
  scStop();
  S.n = +$('#sc-n').value;
  S.next = 1;
  S.errs = 0;
  S.on = true;
  setPlaying(true);
  $('#sc-result').hidden = true;
  $('#sch-idle').hidden = true;
  $('#sc-start').textContent = 'Nova tabela';
  $('#sc-next').textContent = 'Próximo: 1';
  $('#sc-errs').textContent = '0 erros';
  const g = $('#sch-grid');
  g.style.gridTemplateColumns = 'repeat(' + S.n + ',1fr)';
  g.innerHTML = '';
  shuffle(Array.from({ length: S.n * S.n }, (_, i) => i + 1)).forEach(v => {
    const b = document.createElement('button');
    b.textContent = v;
    b.onclick = () => scClick(b, v);
    g.append(b);
  });
  S.t0 = performance.now();
  S.int = setInterval(() => {
    $('#sc-timer').textContent = sec((performance.now() - S.t0) / 1000);
    syncFocusBar();
  }, 100);
  scBest();
  syncFocusBar();
}

function scClick(b, v) {
  if (!S.on) return;
  if (v === S.next) {
    b.classList.add('hit');
    S.next++;
    if (S.next > S.n * S.n) {
      const t = (performance.now() - S.t0) / 1000;
      scStop();
      $('#sc-timer').textContent = sec(t);
      $('#sc-next').textContent = 'Concluído';
      logResult('schulte', { n: S.n, time: +t.toFixed(1), errs: S.errs });
      const nxt = nextStepInfo('schulte');
      const nxtBtn = nxt ? '<div class="row"><a class="btn accent" href="#' + nxt[0] + '">Próximo: ' + nxt[1] + '</a><button class="btn" id="sc-rep" type="button">Outra tabela</button></div>' : '';
      $('#sc-result').innerHTML = '<strong>' + sec(t) + '</strong><span>' + S.errs + ' erro(s). Referência para 5 × 5: abaixo de 30 s é bom, abaixo de 20 s é muito bom.</span>' + nxtBtn;
      $('#sc-result').hidden = false;
      const rep = $('#sc-rep');
      if (rep) rep.onclick = scStart;
      scBest();
      syncFocusBar();
    } else {
      $('#sc-next').textContent = 'Próximo: ' + S.next;
    }
  } else {
    S.errs++;
    $('#sc-errs').textContent = S.errs + (S.errs === 1 ? ' erro' : ' erros');
    b.classList.add('miss');
    setTimeout(() => b.classList.remove('miss'), 220);
  }
}

$('#sc-start').onclick = scStart;
$('#sc-n').onchange = scReady;
$('#sch-idle').onclick = scStart;
$('#sch-idle').onkeydown = e => { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); scStart(); } };

/* ---------- flash ---------- */
const WORDS = [
  ['casa','livro','tempo','mundo','porta','verde','noite','campo','papel','festa','linha','ponte','sonho','vento','chuva','pedra','letra','fonte','prato','bolsa','carro','cinto','dente','fundo','gente','hotel','igual','jogo','lugar','mesa','navio','ouvir','palco','queda','rádio','samba','tarde','unha','vidro','zebra','barco','claro','dia','espaço','faixa','gosto','horta','ilha','janta','moeda'],
  ['janela','cidade','caminho','palavra','memória','viagem','leitura','pintura','estrada','relógio','coragem','projeto','sistema','músico','figura','destino','árvore','cadeira','família','jardim','lembrança','mercado','natureza','oficina','paciência','questão','recurso','sabedoria','telefone','vitória','alegria','biscoito','caderno','distância','esperança','fortuna','garrafa','história','imagem','jornada','lanterna','manhã','notícia','objetivo','paisagem','quadrado','revista','semente','tesouro','vizinho'],
  ['montanha','horizonte','floresta','silêncio','aventura','conversa','elefante','mensagem','trabalho','problema','ambiente','harmonia','primavera','abraçar','borboleta','caminhada','descoberta','estrutura','felicidade','geografia','hospitalidade','inspiração','laboratório','movimento','navegação','organização','prioridade','qualidade','realidade','sociedade','tecnologia','umidade','variedade','abundância','biografia','cooperação','dedicação','enciclopédia','fotografia','gratidão','imaginação','liberdade','matemática','oportunidade','personagem','resistência','sensibilidade','tradição','vocabulário'],
  ['biblioteca','arquitetura','compreensão','velocidade','conhecimento','experiência','universidade','temperatura','concentração','aprendizagem','desenvolvimento','administração','comunicação','responsabilidade','possibilidade','investigação','transformação','característica','interpretação','profissional','independência','organizacional','extraordinário','engenharia','infraestrutura','sustentabilidade','criatividade','disponibilidade','entretenimento','fundamental','globalização','improvisação','metodologia','neurociência','observatório','planejamento','questionamento','racionalidade','solidariedade','territorialidade','vulnerabilidade','psicologia','mediterrâneo','paralelepípedo','otorrinolaringologista']
];

const PHRASES = [
  ['céu azul','porta aberta','mar calmo','café quente','rua vazia','livro novo','noite fria','sol forte','vento leve','pão fresco','casa velha','chuva fina','flor branca','lua cheia','água limpa','dia claro','rio largo','festa linda','pedra dura','mesa posta','trem lento','praia deserta','bola rápida','cama macia','luz fraca','carro azul','sopa quente','gato preto','tarde calma','jogo difícil'],
  ['a casa amarela','um dia longo','o trem partiu','chuva de verão','pão com manteiga','luz da manhã','fim de semana','sala de aula','o cão latiu','um bom amigo','a porta bateu','café com leite','o sol nasceu','uma carta antiga','o mar subiu','tarde de domingo','cheiro de mato','copo de suco','a janela abriu','vento do norte','um passo à frente','mapa da cidade','sombra da árvore','som da chuva','o rio secou','vida no campo','a festa acabou','muro de pedra','estrada de terra','noite de lua'],
  ['o vento mudou cedo','ela chegou antes dele','a ponte sobre o rio','um copo de água','o livro está aberto','três linhas por vez','a rua ficou vazia','o relógio parou ontem','a menina cantou baixo','um barco na neblina','meu irmão comprou pão','as folhas caíram todas','o trem atrasou hoje','a loja fecha às seis','nós vimos o mar','o café esfriou na mesa','uma luz no corredor','ele abriu a janela','a chuva passou rápido','o gato subiu no muro','a feira começa cedo','o ônibus não veio','a casa cheirava a bolo','o vizinho tocou violão','a estrada era longa'],
  ['o gato dorme no sofá','a chuva caiu sem parar','ele leu a carta devagar','o ônibus saiu sem atraso','a aula começa às oito','a professora explicou a lição','o menino perdeu o chapéu azul','minha avó faz bolo aos domingos','o carteiro deixou a encomenda','a praia estava cheia de gente','eles caminharam até o farol','a biblioteca fecha mais cedo hoje','o motor fez um barulho estranho','a janela da cozinha ficou aberta','o pássaro pousou na cerca velha','nós jantamos tarde na sexta','o jornal chegou molhado de chuva','ela esqueceu as chaves em casa','o professor corrigiu todas as provas','a ponte estava fechada para obras'],
  ['o menino correu até a praça','ela guardou o livro na estante','o barco voltou antes da noite','a luz da sala ficou acesa','o cachorro esperou o dono na porta','a viagem de trem durou o dia inteiro','meu pai consertou o telhado depois da chuva','as crianças brincaram no quintal até escurecer','a cidade acordou coberta por uma neblina densa','o escritor terminou o capítulo na madrugada fria','a padaria da esquina abre antes do nascer do sol','ela explicou o problema com calma e clareza','o vento forte derrubou as flores do vaso','nós combinamos de nos encontrar na estação central','o músico afinou o violão antes do concerto','a turma inteira aplaudiu quando o resultado saiu','o velho marinheiro contou histórias do mar aberto','a chuva de ontem encheu o rio da cidade']
];

const F = { round: 0, level: 0, hits: 0, best: 0, cur: '', timers: [], on: false, last: '', log: [] };
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

function renderDots(el, total, log, curRound) {
  el.innerHTML = Array.from({ length: total }, (_, i) => {
    const st = log[i];
    const cls = st === true ? 'hit' : st === false ? 'miss' : i === curRound - 1 ? 'cur' : '';
    return '<i class="' + cls + '"></i>';
  }).join('');
}

function flStop() {
  F.timers.forEach(clearTimeout);
  F.timers = [];
  F.on = false;
  setPlaying(false);
  $('#fl-in').disabled = true;
  $('#fl-ok').disabled = true;
}

function flReady() {
  flStop();
  $('#fl-disp').textContent = '+';
  $('#fl-in').value = '';
  $('#fl-fb').textContent = '';
  $('#fl-fb').className = 'fb';
  $('#fl-result').hidden = true;
  $('#fl-count').textContent = '0/10';
  $('#fl-lvl').textContent = 'Nível 1';
  renderDots($('#fl-dots'), 10, [], 0);
}

function flGen() {
  const m = $('#fl-mode').value;
  if (m === 'digitos') {
    let s = '' + (1 + rand(9));
    for (let i = 1; i < Math.min(9, 3 + F.level); i++) s += rand(10);
    return s;
  }
  const pool = m === 'palavras' ? WORDS : PHRASES;
  const g = pool[Math.min(pool.length - 1, F.level)];
  let w;
  do { w = g[rand(g.length)]; } while (w === F.last);
  F.last = w;
  return w;
}

function flNext() {
  if (F.round >= 10) {
    flStop();
    const m = $('#fl-mode').value;
    logResult('flash', { mode: m, dur: +$('#fl-dur').value, hits: F.hits, best: F.best });
    $('#fl-disp').textContent = '+';
    renderDots($('#fl-dots'), 10, F.log, 0);
    const nxt = nextStepInfo('flash');
    const nxtBtn = nxt ? '<div class="row"><a class="btn accent" href="#' + nxt[0] + '">Próximo: ' + nxt[1] + '</a><button class="btn" id="fl-rep" type="button">Nova série</button></div>' : '';
    $('#fl-result').innerHTML = '<strong>' + F.hits + ' de 10</strong><span>Nível máximo com acerto: ' + F.best + '. Com 8 ou mais acertos, reduza a exposição ou passe de palavras para frases.</span>' + nxtBtn;
    $('#fl-result').hidden = false;
    const rep = $('#fl-rep');
    if (rep) rep.onclick = () => $('#fl-start').click();
    syncFocusBar();
    return;
  }
  F.round++;
  $('#fl-count').textContent = F.round + '/10';
  $('#fl-lvl').textContent = 'Nível ' + (F.level + 1);
  renderDots($('#fl-dots'), 10, F.log, F.round);
  syncFocusBar();
  F.cur = flGen();
  const inp = $('#fl-in');
  inp.value = '';
  inp.disabled = true;
  $('#fl-ok').disabled = true;
  $('#fl-disp').textContent = '+';
  F.timers.push(setTimeout(() => {
    $('#fl-disp').textContent = F.cur;
    F.timers.push(setTimeout(() => {
      $('#fl-disp').textContent = F.cur.replace(/\S/g, '#');
      inp.disabled = false;
      $('#fl-ok').disabled = false;
      inp.focus();
    }, +$('#fl-dur').value));
  }, 800));
}

$('#fl-start').onclick = () => {
  flStop();
  F.round = 0;
  F.level = 0;
  F.hits = 0;
  F.best = 0;
  F.log = [];
  F.on = true;
  setPlaying(true);
  $('#fl-result').hidden = true;
  $('#fl-fb').textContent = '';
  $('#fl-fb').className = 'fb';
  $('#fl-in').inputMode = $('#fl-mode').value === 'digitos' ? 'numeric' : 'text';
  flNext();
};

$('#fl-form').onsubmit = e => {
  e.preventDefault();
  if (!F.on || $('#fl-in').disabled) return;
  const ok = norm($('#fl-in').value) === norm(F.cur);
  const fb = $('#fl-fb');
  $('#fl-in').disabled = true;
  $('#fl-ok').disabled = true;
  $('#fl-disp').textContent = F.cur;
  F.log.push(ok);
  if (ok) {
    F.hits++;
    F.level++;
    F.best = Math.max(F.best, F.level);
    fb.textContent = 'Certo';
    fb.className = 'fb ok';
  } else {
    F.level = Math.max(0, F.level - 1);
    fb.textContent = 'Era: ' + F.cur;
    fb.className = 'fb no';
  }
  renderDots($('#fl-dots'), 10, F.log, F.round);
  F.timers.push(setTimeout(flNext, 1100));
};

/* ---------- periferia ---------- */
const P = { round: 0, d: 14, hits: 0, maxD: 0, same: false, wait: false, timers: [], on: false, log: [] };

function pfStop() {
  P.timers.forEach(clearTimeout);
  P.timers = [];
  P.on = false;
  P.wait = false;
  setPlaying(false);
  $('#pf-same').disabled = true;
  $('#pf-diff').disabled = true;
  $('#pf-l').textContent = '';
  $('#pf-r').textContent = '';
}

function pfReady() {
  pfStop();
  $('#pf-fb').textContent = '';
  $('#pf-fb').className = 'fb';
  $('#pf-result').hidden = true;
  $('#pf-count').textContent = '0/12';
  $('#pf-dist').textContent = '±14%';
  renderDots($('#pf-dots'), 12, [], 0);
}

function pfNext() {
  if (P.round >= 12) {
    pfStop();
    logResult('periferia', { hits: P.hits, maxD: P.maxD, larg: pfLarg() });
    renderDots($('#pf-dots'), 12, P.log, 0);
    const nxt = nextStepInfo('periferia');
    const nxtBtn = nxt ? '<div class="row"><a class="btn accent" href="#' + nxt[0] + '">Próximo: ' + nxt[1] + '</a><button class="btn" id="pf-rep" type="button">Nova série</button></div>' : '';
    $('#pf-result').innerHTML = '<strong>' + P.hits + ' de 12</strong><span>Maior afastamento com acerto: ' + P.maxD + '% da largura para cada lado. Em tela maior, ou mais perto dela, o ângulo visual cresce e o desafio aumenta.</span>' + nxtBtn;
    $('#pf-result').hidden = false;
    const rep = $('#pf-rep');
    if (rep) rep.onclick = () => $('#pf-start').click();
    syncFocusBar();
    return;
  }
  P.round++;
  $('#pf-count').textContent = P.round + '/12';
  $('#pf-dist').textContent = '±' + P.d + '%';
  renderDots($('#pf-dots'), 12, P.log, P.round);
  syncFocusBar();
  P.timers.push(setTimeout(() => {
    const A = 'BCDFGHJKLMNPRSTVXZ', len = P.d > 30 ? 3 : 2;
    let a = '';
    for (let i = 0; i < len; i++) a += A[rand(A.length)];
    let b = a;
    P.same = Math.random() < 0.5;
    if (!P.same) {
      const k = rand(len);
      let c;
      do { c = A[rand(A.length)]; } while (c === a[k]);
      b = a.slice(0, k) + c + a.slice(k + 1);
    }
    const l = $('#pf-l'), r = $('#pf-r');
    l.style.left = (50 - P.d) + '%';
    r.style.left = (50 + P.d) + '%';
    l.textContent = a;
    r.textContent = b;
    P.timers.push(setTimeout(() => {
      l.textContent = '';
      r.textContent = '';
      P.wait = true;
      $('#pf-same').disabled = false;
      $('#pf-diff').disabled = false;
    }, 180));
  }, 800 + rand(500)));
}

function pfAnswer(same) {
  if (!P.on || !P.wait) return;
  P.wait = false;
  const btn = $(same ? '#pf-same' : '#pf-diff');
  btn.classList.add('flash-hit');
  setTimeout(() => btn.classList.remove('flash-hit'), 200);
  $('#pf-same').disabled = true;
  $('#pf-diff').disabled = true;
  const fb = $('#pf-fb');
  const ok = same === P.same;
  P.log.push(ok);
  if (ok) {
    P.hits++;
    P.maxD = Math.max(P.maxD, P.d);
    P.d = Math.min(42, P.d + 4);
    fb.textContent = 'Certo';
    fb.className = 'fb ok';
  } else {
    P.d = Math.max(8, P.d - 4);
    fb.textContent = P.same ? 'Eram iguais' : 'Eram diferentes';
    fb.className = 'fb no';
  }
  renderDots($('#pf-dots'), 12, P.log, P.round);
  P.timers.push(setTimeout(pfNext, 500));
}

$('#pf-start').onclick = () => {
  pfStop();
  P.round = 0;
  P.d = 14;
  P.hits = 0;
  P.maxD = 0;
  P.log = [];
  P.on = true;
  setPlaying(true);
  $('#pf-result').hidden = true;
  $('#pf-fb').textContent = '';
  $('#pf-fb').className = 'fb';
  pfNext();
};

function pfLarg() { return matchMedia('(min-width:900px)').matches ? +$('#pf-w').value : 100; }
function pfWidth() { $('#pf-stage').style.setProperty('--pf-w', $('#pf-w').value + '%'); }
try {
  const w = localStorage.getItem('sacada_pf_w');
  if (w && [...$('#pf-w').options].some(o => o.value === w)) $('#pf-w').value = w;
} catch (e) {}
pfWidth();
$('#pf-w').onchange = () => {
  pfWidth();
  try { localStorage.setItem('sacada_pf_w', $('#pf-w').value); } catch (e) {}
  queuePrefsSync({ pf_w: $('#pf-w').value });
};
$('#pf-same').onclick = () => pfAnswer(true);
$('#pf-diff').onclick = () => pfAnswer(false);

/* ---------- busca visual ---------- */
const SETS = [
  ['prato', ['preto', 'parto', 'prata', 'porta', 'pacto', 'ponto', 'trapo', 'plano', 'pátio']],
  ['conto', ['canto', 'conta', 'tonto', 'ponto', 'corto', 'cinto', 'manto', 'conde', 'couro']],
  ['linha', ['lenha', 'minha', 'ninho', 'pinha', 'tinha', 'lixa', 'linho', 'vinha', 'lunar']],
  ['carta', ['corta', 'curta', 'casta', 'cesta', 'canta', 'certa', 'costa', 'farta', 'marca']],
  ['mundo', ['mando', 'fundo', 'mudou', 'muito', 'medo', 'manto', 'nunca', 'rumo', 'surdo']]
];
const B = { found: 0, n: 0, errs: 0, t0: 0, int: null, on: false, target: '' };

function bsStop() {
  clearInterval(B.int);
  B.on = false;
  setPlaying(false);
}

function bsReady() {
  bsStop();
  const g = $('#bs-grid');
  g.innerHTML = '';
  g.hidden = true;
  $('#bs-idle').hidden = false;
  $('#bs-info').textContent = '';
  $('#bs-timer').textContent = sec(0);
  $('#bs-result').hidden = true;
  $('#bs-start').innerHTML = IC.play + 'Iniciar';
  syncFocusBar();
}

function bsStart() {
  bsStop();
  const [t, ds] = SETS[rand(SETS.length)];
  B.target = t;
  B.n = 5 + rand(4);
  B.found = 0;
  B.errs = 0;
  B.on = true;
  setPlaying(true);
  $('#bs-result').hidden = true;
  $('#bs-idle').hidden = true;
  const items = Array(B.n).fill(t);
  while (items.length < 48) items.push(ds[rand(ds.length)]);
  const g = $('#bs-grid');
  g.hidden = false;
  $('#bs-start').textContent = 'Nova rodada';
  g.innerHTML = '';
  shuffle(items).forEach(w => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = w;
    b.onclick = () => bsClick(b, w);
    g.append(b);
  });
  bsInfo();
  B.t0 = performance.now();
  B.int = setInterval(() => {
    $('#bs-timer').textContent = sec((performance.now() - B.t0) / 1000);
    syncFocusBar();
  }, 100);
  syncFocusBar();
}

function bsInfo() {
  $('#bs-info').innerHTML = 'Encontre <span class="target">' + B.target + '</span> <span class="prog-pill">' + B.found + '/' + B.n + '</span>';
}

function bsClick(b, w) {
  if (!B.on || b.classList.contains('found')) return;
  if (w === B.target) {
    b.classList.add('found');
    B.found++;
    bsInfo();
    if (B.found === B.n) {
      const t = (performance.now() - B.t0) / 1000;
      bsStop();
      $('#bs-timer').textContent = sec(t);
      logResult('busca', { n: B.n, time: +t.toFixed(1), errs: B.errs });
      $('#bs-result').innerHTML = '<strong>' + sec(t) + '</strong><span>' + B.n + ' alvos entre 48 palavras, ' + B.errs + ' clique(s) errado(s). ' + sec(t / B.n) + ' por alvo.</span><div class="row"><button class="btn" id="bs-rep" type="button">Nova rodada</button></div>';
      $('#bs-result').hidden = false;
      $('#bs-rep').onclick = bsStart;
      syncFocusBar();
    }
  } else {
    B.errs++;
    b.classList.add('miss');
    setTimeout(() => b.classList.remove('miss'), 300);
  }
}

$('#bs-start').onclick = bsStart;

/* ---------- biblioteca ---------- */
const LB = { busy: false, del: null, go: null, tab: null, filter: 'all', q: '' };
const SRC = { padrao: 'base compartilhada', manual: 'cadastrado', ia: 'gerado por IA' };

async function loadTexts() {
  TEXTS = await api('GET', '/api/textos');
  TEXTS.forEach(t => t.words = wordsOf(t.body).length);
}

function lbMsg(t, cls, go) {
  const row = $('#lb-msg-row');
  const m = $('#lb-msg');
  m.textContent = t || '';
  m.className = 'fb ' + (cls || '');
  LB.go = go || null;
  $('#lb-go').hidden = !go;
  row.hidden = !t;
}

function goTest(id) {
  pendingTest = id;
  location.hash = '#teste';
}

function laCount() {
  const n = wordsOf($('#la-body').value).length;
  $('#la-count').textContent = n ? n + ' palavras' + (n < 80 ? ' (mínimo de 80)' : '') : '';
}

function setLibTab(tab) {
  LB.tab = tab;
  const box = $('#lb-create');
  if (!tab) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $('#lb-tab-gen').setAttribute('aria-selected', String(tab === 'gen'));
  $('#lb-tab-add').setAttribute('aria-selected', String(tab === 'add'));
  $('#lb-gen').hidden = tab !== 'gen';
  $('#lb-add').hidden = tab !== 'add';
  if (tab === 'gen') $('#lg-tema').focus();
  else $('#la-title').focus();
}

function openPreview(id) {
  const t = TEXTS.find(x => x.id === id);
  if (!t) return;
  $('#lp-title').textContent = t.title;
  $('#lp-meta').textContent = (SRC[t.source] || 'texto') + ' · ' + (t.shared ? 'compartilhado' : 'privado') + ' · ' + t.words + ' palavras · ' + (t.qs ? t.qs.length + ' perguntas' : 'sem questionário');
  paragraphs(t.body, $('#lp-body'));
  $('#lp-test').onclick = () => { $('#lb-preview').close(); goTest(t.id); };
  $('#lb-preview').showModal();
}

function renderLib() {
  $('#lb-ai').innerHTML = AI.configured
    ? '<i class="dot on"></i>IA ativa · Modelo: <span class="mono">' + esc(AI.model) + '</span>'
    : '<i class="dot"></i>IA desativada · Preencha <span class="mono">OPENROUTER_API_KEY</span> no arquivo <span class="mono">.env</span> e reinicie.';

  const cnt = testCount();
  const off = LB.busy ? ' disabled' : '';
  const aoff = (LB.busy || !AI.configured) ? ' disabled' : '';

  const q = LB.q.trim().toLowerCase();
  const list = TEXTS.slice().reverse().filter(t => {
    if (q && !t.title.toLowerCase().includes(q)) return false;
    if (LB.filter === 'new') return !cnt[t.id];
    if (LB.filter === 'tested') return !!cnt[t.id];
    if (LB.filter === 'noquiz') return !t.qs;
    return true;
  });

  $('#lb-total').textContent = list.length + ' de ' + TEXTS.length + ' texto(s)';

  $('#lb-table').innerHTML =
    '<tr><th>Texto</th><th>Palavras</th><th>Questionário</th><th>Status</th><th>Ações</th></tr>' +
    (list.length ? list.map(t => {
      const c = cnt[t.id] || 0;
      const statusBadge = c ? '<span class="badge">Testado ' + c + '×</span>' : '<span class="badge new">Inédito</span>';
      const quizBadge = t.qs ? '<span class="badge good">' + t.qs.length + ' perguntas</span>' : '<span class="badge bad">Sem questionário</span>';
      const scope = t.shared ? 'compartilhado' : 'privado';
      const manageBtns = t.canManage
        ? '<button class="btn sm" type="button" data-act="quiz"' + aoff + '>' + (t.qs ? 'Refazer' : 'Gerar quiz') + '</button>' +
          '<button class="btn sm danger" type="button" data-act="del"' + off + '>' + (LB.del === t.id ? 'Confirmar' : 'Excluir') + '</button>'
        : '';
      return '<tr>' +
        '<td><button type="button" class="link-title" data-preview="' + esc(t.id) + '">' + esc(t.title) + '</button><br><span class="note">' + (SRC[t.source] || '') + ' · ' + scope + '</span></td>' +
        '<td class="mono">' + t.words + '</td>' +
        '<td>' + quizBadge + '</td>' +
        '<td>' + statusBadge + '</td>' +
        '<td><div class="row acts" data-id="' + esc(t.id) + '">' +
          '<button class="btn sm" type="button" data-act="test"' + off + '>Testar</button>' +
          manageBtns +
        '</div></td></tr>';
    }).join('') : '<tr><td colspan="5">' + (TEXTS.length ? 'Nenhum texto corresponde ao filtro.' : 'Nenhum texto cadastrado.') + '</td></tr>');

  $$('#lb-gen button, #lb-add button').forEach(b => b.disabled = LB.busy);
  $('#lg-submit').disabled = LB.busy || !AI.configured;
  $('#lg-submit').innerHTML = LB.busy && LB.tab === 'gen' ? IC.spin + 'Gerando…' : 'Gerar texto e questionário';
  $('#la-submit').innerHTML = LB.busy && LB.tab === 'add' ? IC.spin + 'Salvando…' : 'Salvar texto';
  $('#la-quiz').disabled = !AI.configured;
  if (!AI.configured) $('#la-quiz').checked = false;
  $('#lb-open-gen').disabled = LB.busy || !AI.configured;
}

async function lbRun(msg, fn) {
  if (LB.busy) return;
  LB.busy = true;
  LB.del = null;
  lbMsg(msg, 'wait');
  renderLib();
  try { await fn(); } catch (e) {
    lbMsg(e.message, 'no');
    toast(e.message, { type: 'no' });
  }
  LB.busy = false;
  fillSelects();
  renderLib();
}

$('#lb-open-gen').onclick = () => setLibTab(LB.tab === 'gen' ? null : 'gen');
$('#lb-open-add').onclick = () => setLibTab(LB.tab === 'add' ? null : 'add');
$('#lb-tab-gen').onclick = () => setLibTab('gen');
$('#lb-tab-add').onclick = () => setLibTab('add');
$('#lb-close-create').onclick = () => setLibTab(null);
$('#lp-close').onclick = () => $('#lb-preview').close();
$('#lb-preview').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };

$('#lb-search').oninput = e => { LB.q = e.target.value; renderLib(); };
$('#lb-filter').onclick = e => {
  const b = e.target.closest('button[data-f]');
  if (!b) return;
  LB.filter = b.dataset.f;
  $$('#lb-filter button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
  renderLib();
};

$('#lb-gen').onsubmit = e => {
  e.preventDefault();
  lbRun('Escrevendo o texto e as perguntas. Pode levar até um minuto.', async () => {
    const shared = !!(USER && USER.role === 'admin' && $('#lg-shared').checked);
    const r = await api('POST', '/api/textos/gerar', {
      tema: $('#lg-tema').value, tipo: $('#lg-tipo').value,
      palavras: +$('#lg-pal').value, nivel: $('#lg-nivel').value, shared
    });
    await loadTexts();
    $('#lg-tema').value = '';
    $('#lg-shared').checked = false;
    setLibTab(null);
    lbMsg('Texto criado: "' + r.text.title + '", com ' + r.text.qs.length + ' perguntas.', 'ok', r.text.id);
    toast('Texto criado: "' + r.text.title + '"', { type: 'ok', actionLabel: 'Testar agora', onAction: () => goTest(r.text.id) });
  });
};

$('#lb-add').onsubmit = e => {
  e.preventDefault();
  const quiz = $('#la-quiz').checked;
  const shared = !!(USER && USER.role === 'admin' && $('#la-shared').checked);
  lbRun(quiz ? 'Salvando e gerando o questionário. Pode levar até um minuto.' : 'Salvando.', async () => {
    const r = await api('POST', '/api/textos', { title: $('#la-title').value, body: $('#la-body').value, quiz, shared });
    await loadTexts();
    $('#la-title').value = '';
    $('#la-body').value = '';
    $('#la-file').value = '';
    $('#la-shared').checked = false;
    laCount();
    setLibTab(null);
    if (r.warning) {
      lbMsg(r.warning, 'no');
      toast(r.warning, { type: 'no' });
    } else {
      lbMsg('Texto salvo' + (r.text.qs ? ' com ' + r.text.qs.length + ' perguntas.' : ' sem questionário.'), 'ok', r.text.id);
      toast('Texto salvo: "' + r.text.title + '"', { type: 'ok', actionLabel: 'Testar agora', onAction: () => goTest(r.text.id) });
    }
  });
};

$('#la-body').oninput = laCount;
$('#la-file').onchange = e => {
  const f = e.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    $('#la-body').value = rd.result;
    if (!$('#la-title').value) $('#la-title').value = f.name.replace(/\.[^.]+$/, '');
    laCount();
  };
  rd.readAsText(f);
};
$('#lb-go').onclick = () => goTest(LB.go);

$('#lb-table').onclick = e => {
  const prev = e.target.closest('button[data-preview]');
  if (prev) return openPreview(prev.dataset.preview);
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = b.parentElement.dataset.id, act = b.dataset.act;
  if (act === 'test') return goTest(id);
  if (act === 'del') {
    if (LB.del !== id) { LB.del = id; return renderLib(); }
    return lbRun('Excluindo.', async () => {
      await api('DELETE', '/api/textos/' + id);
      await loadTexts();
      lbMsg('Texto excluído.', 'ok');
      toast('Texto excluído.', { type: 'ok' });
    });
  }
  if (act === 'quiz') {
    lbRun('Gerando as perguntas. Pode levar até um minuto.', async () => {
      const r = await api('POST', '/api/textos/' + id + '/questionario');
      await loadTexts();
      lbMsg('Questionário pronto: ' + r.text.qs.length + ' perguntas.', 'ok', id);
      toast('Questionário pronto (' + r.text.qs.length + ' perguntas)', { type: 'ok', actionLabel: 'Testar agora', onAction: () => goTest(id) });
    });
  }
};

/* ---------- livros, registro de leitura e meta ---------- */
const BK = { ready: false, books: [], days: new Map(), logs: [], filter: 'lendo', del: null, delLog: null, busy: false, dash: null, covers: new Map(), edit: null, cover: undefined, logId: null, found: [], req: 0 };
const BK_EMPTY = {
  lendo: 'Nenhum livro em leitura. Adicione o que você está lendo agora.',
  quero: 'Nenhum livro na fila.',
  concluido: 'Nenhum livro concluído ainda.'
};
const pag = n => fmt(n) + (n === 1 ? ' página' : ' páginas');
const isoDay = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const isoToDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const bkFind = id => BK.books.find(b => b.id === id);

async function loadBooks() {
  const owner = USER && USER.id;
  const d = await api('GET', '/api/livros');
  if (!USER || USER.id !== owner) return;
  BK.books = d.books;
  BK.logs = d.logs;
  BK.days = new Map(d.days.map(x => [x.day, x.pages]));
  BK.ready = true;
  const keep = new Set(BK.books.map(b => b.id + ':' + b.coverV));
  BK.covers.forEach((url, k) => { if (!keep.has(k)) { BK.covers.delete(k); bkRevoke(url); } });
}

function bkRevoke(p) { p.then(u => { if (u) URL.revokeObjectURL(u); }); }

function bkReset() {
  BK.covers.forEach(bkRevoke);
  Object.assign(BK, { ready: false, books: [], days: new Map(), logs: [], filter: 'lendo', del: null, delLog: null, busy: false, dash: null, covers: new Map(), edit: null, cover: undefined, logId: null, found: [] });
  BK.req++;
  ['#dash-read', '#bk-grid', '#bk-logs', '#bk-goal', '#bk-year', '#be-found'].forEach(s => { $(s).innerHTML = ''; });
}

/* A capa exige o token no cabeçalho, então é buscada por fetch e exibida como blob. */
function bkCover(b, cls) {
  return '<span class="bk-cover ' + (cls || '') + '"' + (b.coverV ? ' data-cover="' + b.id + ':' + b.coverV + '"' : '') + ' aria-hidden="true"><span>' + esc(b.title) + '</span></span>';
}
function bkPaint(root) {
  root.querySelectorAll('[data-cover]').forEach(async el => {
    const k = el.dataset.cover;
    if (!BK.covers.has(k)) {
      BK.covers.set(k, fetch('/api/livros/' + k.split(':')[0] + '/capa', { headers: authHeaders() })
        .then(r => r.ok ? r.blob() : null).then(b => b ? URL.createObjectURL(b) : null).catch(() => null));
    }
    const p = BK.covers.get(k), url = await p;
    if (!url) { if (BK.covers.get(k) === p) BK.covers.delete(k); return; }
    if (el.dataset.cover === k) bkSetCover(el, url);
  });
}
function bkSetCover(el, url) {
  const img = new Image();
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.onload = () => el.replaceChildren(img);
  img.src = url;
}

/* Soma as páginas do período da meta. A semana começa na segunda-feira. */
function bkGoal() {
  const g = USER && USER.prefs && USER.prefs.goal;
  const now = new Date(), today = BK.days.get(isoDay(now)) || 0;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const wd = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - wd);
  let week = 0;
  for (let i = 0; i < 7; i++) { week += BK.days.get(isoDay(d)) || 0; d.setDate(d.getDate() + 1); }
  if (!g) return { goal: null, today, week };
  const done = g.period === 'dia' ? today : week, left = Math.max(0, g.pages - done);
  return { goal: g, today, week, done, left, pct: Math.min(100, Math.round(100 * done / g.pages)), daysLeft: 7 - wd };
}

function bkStreak() {
  let s = 0;
  const d = new Date();
  if (!BK.days.has(isoDay(d))) d.setDate(d.getDate() - 1);
  while (BK.days.has(isoDay(d))) { s++; d.setDate(d.getDate() - 1); }
  return s;
}

function bkWeekHtml(g) {
  const list = [], d = new Date();
  d.setDate(d.getDate() - 6);
  for (let i = 0; i < 7; i++) { list.push({ d: new Date(d), n: BK.days.get(isoDay(d)) || 0 }); d.setDate(d.getDate() + 1); }
  const line = g.goal && g.goal.period === 'dia' ? g.goal.pages : 0;
  const max = Math.max(line, ...list.map(x => x.n), 1);
  return '<div class="bk-week"><div class="bk-bars">' +
    (line ? '<i class="bk-line" style="bottom:' + (100 * line / max) + '%"></i>' : '') +
    list.map(x => {
      const lbl = x.d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ': ' + pag(x.n);
      return '<span class="bk-day" tabindex="0" role="img" aria-label="' + lbl + '" data-tip="' + lbl + '"><i style="height:' + (100 * x.n / max) + '%"></i></span>';
    }).join('') + '</div><div class="bk-days" aria-hidden="true">' +
    list.map((x, i) => '<span>' + (i === 6 ? 'hoje' : x.d.toLocaleDateString('pt-BR', { weekday: 'short' }).slice(0, 3)) + '</span>').join('') +
    '</div><small class="note">Páginas nos últimos 7 dias' + (line ? ' · tracejado: meta de ' + fmt(line) : '') + '</small></div>';
}

function bkGoalHtml() {
  const g = bkGoal(), s = bkStreak();
  const streak = '<span class="prog-pill">' + s + (s === 1 ? ' dia seguido lendo' : ' dias seguidos lendo') + '</span>';
  let top;
  if (!g.goal) {
    top = '<div class="sec-head"><h3>Meta de leitura</h3>' + streak + '</div>' +
      '<p class="bk-big"><b>' + fmt(g.today) + '</b> ' + (g.today === 1 ? 'página' : 'páginas') + ' hoje</p>' +
      '<p class="note">Defina quantas páginas quer ler por dia ou por semana. <button class="btn sm" type="button" data-bk="goal">Definir meta</button></p>';
  } else {
    const day = g.goal.period === 'dia';
    let msg;
    if (!g.left) msg = 'Meta ' + (day ? 'do dia' : 'da semana') + ' cumprida.' + (g.done > g.goal.pages ? ' ' + pag(g.done - g.goal.pages) + ' além.' : '');
    else if (day) msg = (g.left === 1 ? 'Falta ' : 'Faltam ') + pag(g.left) + ' para a meta de hoje.';
    else msg = (g.left === 1 ? 'Falta ' : 'Faltam ') + pag(g.left) + (g.daysLeft > 1 ? ': cerca de ' + fmt(Math.ceil(g.left / g.daysLeft)) + ' por dia até domingo, contando hoje.' : ', e a semana termina hoje.');
    top = '<div class="sec-head"><h3>Meta ' + (day ? 'diária' : 'semanal') + '</h3>' + streak + '</div>' +
      '<p class="bk-big"><b>' + fmt(g.done) + '</b> de ' + pag(g.goal.pages) + (day ? ' hoje' : ' nesta semana') + '</p>' +
      '<div class="bar bk-bar' + (g.left ? '' : ' ok') + '" role="progressbar" aria-label="Progresso da meta" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + g.pct + '"><div style="width:' + g.pct + '%"></div></div>' +
      '<p class="note">' + msg + ' <button class="link-title bk-link" type="button" data-bk="goal">Alterar meta</button></p>';
  }
  return top + bkWeekHtml(g);
}

function bkProgHtml(b) {
  const pct = b.page >= b.pages ? 100 : Math.min(99, Math.floor(100 * b.page / b.pages));
  return '<div class="bar bk-bar" role="progressbar" aria-label="Progresso do livro" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><div style="width:' + pct + '%"></div></div>' +
    '<small class="note mono">página ' + fmt(b.page) + ' de ' + fmt(b.pages) + ' · ' + pct + '%</small>';
}

function renderReadCard() {
  const box = $('#dash-read');
  box.hidden = !BK.ready;
  if (!BK.ready) return;
  const reading = BK.books.filter(b => b.status === 'lendo').sort((a, b) => (b.lastLogAt || b.createdAt) - (a.lastLogAt || a.createdAt));
  const b = reading.find(x => x.id === BK.dash) || reading[0];
  let left;
  if (!b) {
    left = '<div class="sec-head"><h3>Lendo agora</h3></div><p class="note">' + (BK.books.length ? 'Nenhum livro em leitura no momento.' : 'Cadastre o livro que está lendo para acompanhar as páginas de cada dia.') + '</p>' +
      '<div class="row"><button class="btn primary" type="button" data-bk="new">Adicionar livro</button>' + (BK.books.length ? '<a class="btn" href="#livros">Ver meus livros</a>' : '') + '</div>';
  } else {
    left = '<div class="sec-head"><h3>Lendo agora</h3>' +
      (reading.length > 1 ? '<label class="ctl"><select id="dr-book" aria-label="Escolher livro">' + reading.map(x => '<option value="' + x.id + '"' + (x === b ? ' selected' : '') + '>' + esc(x.title) + '</option>').join('') + '</select></label>' : '<a class="note" href="#livros">Ver livros</a>') + '</div>' +
      '<div class="bk-now">' + bkCover(b, 'md') + '<div class="bk-info"><strong>' + esc(b.title) + '</strong>' + (b.author ? '<small class="note">' + esc(b.author) + '</small>' : '') + bkProgHtml(b) +
      '<form class="bk-quick" id="dr-form" data-id="' + b.id + '"><label class="ctl">Hoje parei na página<input type="number" id="dr-page" min="' + (b.page + 1) + '" max="' + b.pages + '" step="1" inputmode="numeric" required></label>' +
      '<button class="btn primary" type="submit">Registrar</button><button class="btn ghost" type="button" data-bk="log" data-id="' + b.id + '">Mais opções</button></form></div></div>';
  }
  box.innerHTML = '<div class="panel">' + left + '</div><div class="panel">' + bkGoalHtml() + '</div>';
  bkPaint(box);
}

/* Livros lidos no ano corrente, pela data de conclusão. */
function bkYearHtml() {
  const done = BK.books.filter(b => b.status === 'concluido');
  const year = new Date().getFullYear();
  const count = y => done.filter(b => b.finishedDay && b.finishedDay.startsWith(y + '-')).length;
  const n = count(year);
  return '<span class="label">Livros lidos em ' + year + '</span><b>' + n + '</b>' +
    '<small>' + (n === 1 ? 'livro concluído' : 'livros concluídos') + ' no ano</small>' +
    '<small>' + count(year - 1) + ' em ' + (year - 1) + ' · ' + done.length + ' no total</small>';
}

function renderBooks() {
  $('#bk-year').hidden = !BK.ready;
  if (!BK.ready) {
    $('#bk-goal').innerHTML = '<p class="note">Não foi possível carregar seus livros. Recarregue a página para tentar de novo.</p>';
    return;
  }
  $('#bk-goal').innerHTML = bkGoalHtml();
  $('#bk-year').innerHTML = bkYearHtml();
  const names = { lendo: 'Lendo', quero: 'Quero ler', concluido: 'Concluídos' };
  $$('#bk-filter button').forEach(x => {
    x.setAttribute('aria-selected', String(x.dataset.f === BK.filter));
    x.textContent = names[x.dataset.f] + ' (' + BK.books.filter(b => b.status === x.dataset.f).length + ')';
  });
  const off = BK.busy ? ' disabled' : '';
  const list = BK.books.filter(b => b.status === BK.filter);
  if (BK.filter === 'concluido') list.sort((a, b) => (b.finishedDay || '').localeCompare(a.finishedDay || ''));
  $('#bk-grid').innerHTML = list.length ? list.map(b =>
    '<article class="panel bk-card">' + bkCover(b, 'md') + '<div class="bk-info"><strong>' + esc(b.title) + '</strong>' +
    (b.author ? '<small class="note">' + esc(b.author) + '</small>' : '') +
    (b.status === 'concluido'
      ? '<small class="note">' + pag(b.pages) + (b.finishedDay ? ' · concluído em ' + isoToDate(b.finishedDay).toLocaleDateString('pt-BR') : '') + '</small>'
      : bkProgHtml(b)) +
    '<div class="row acts">' +
      (b.page < b.pages && b.status !== 'concluido' ? '<button class="btn sm primary" type="button" data-bk="log" data-id="' + b.id + '"' + off + '>' + (b.status === 'quero' ? 'Começar' : 'Registrar') + '</button>' : '') +
      '<button class="btn sm" type="button" data-bk="edit" data-id="' + b.id + '"' + off + '>Editar</button>' +
      '<button class="btn sm danger" type="button" data-bk="del" data-id="' + b.id + '"' + off + '>' + (BK.del === b.id ? 'Confirmar' : 'Excluir') + '</button></div>' +
    (BK.del === b.id ? '<small class="fb no">Os registros de leitura deste livro também serão apagados.</small>' : '') +
    '</div></article>').join('') : '<p class="note">' + BK_EMPTY[BK.filter] + '</p>';
  $('#bk-logs').innerHTML = '<tr><th>Dia</th><th>Livro</th><th>Páginas</th><th>Ações</th></tr>' + (BK.logs.length ? BK.logs.map(l =>
    '<tr><td class="mono">' + isoToDate(l.day).toLocaleDateString('pt-BR') + '</td><td>' + esc((bkFind(l.bookId) || {}).title || '') + '</td><td class="mono">' + fmt(l.pages) + '</td>' +
    '<td><button class="btn sm danger" type="button" data-bk="dellog" data-id="' + l.id + '"' + off + '>' + (BK.delLog === l.id ? 'Confirmar' : 'Excluir') + '</button></td></tr>').join('')
    : '<tr><td colspan="4">Nenhuma leitura registrada ainda.</td></tr>');
  bkPaint($('#bk-grid'));
}

function bkRefresh() {
  updateNavBadges();
  if (cur === 'inicio') renderReadCard();
  if (cur === 'livros') renderBooks();
}
async function bkReload() {
  try { await loadBooks(); } catch (e) { if (!e.auth) toast('Salvo, mas a lista não atualizou. Recarregue a página.', { type: 'no' }); }
  bkRefresh();
}

async function bkSaveLog(id, body) {
  const before = bkGoal();
  const r = await api('POST', '/api/livros/' + id + '/leituras', body);
  await bkReload();
  const after = bkGoal();
  const hit = after.goal && before.left > 0 && after.left === 0;
  toast(pag(r.pages) + (r.pages === 1 ? ' registrada.' : ' registradas.') +
    (r.finished ? ' Livro concluído!' : '') + (hit ? ' Meta ' + (after.goal.period === 'dia' ? 'do dia' : 'da semana') + ' cumprida!' : ''), { type: 'ok' });
}

function bkOpenLog(b) {
  BK.logId = b.id;
  $('#bl-form').reset();
  $('#bl-msg').textContent = '';
  $('#bl-book').textContent = b.title + ' · você está na página ' + fmt(b.page) + ' de ' + fmt(b.pages);
  $('#bl-day').value = $('#bl-day').max = isoDay(new Date());
  $('#bk-log').showModal();
  $('#bl-n').focus();
}

function bkOpenGoal() {
  const g = USER && USER.prefs && USER.prefs.goal;
  $('#bg-pages').value = g ? g.pages : 20;
  $('#bg-period').value = g ? g.period : 'dia';
  $('#bg-del').hidden = !g;
  $('#bg-msg').textContent = '';
  $('#bk-goalm').showModal();
  $('#bg-pages').select();
}

/* BK.cover: undefined = não mudou, null = remover, { data } = enviada, { gb } ou { ol } = do catálogo */
const bkCatalogUrl = (c, small) => c.gb
  ? 'https://books.google.com/books/content?id=' + encodeURIComponent(c.gb) + '&printsec=frontcover&img=1&zoom=1'
  : 'https://covers.openlibrary.org/b/id/' + c.ol + (small ? '-S.jpg' : '-M.jpg');
function bkFormCover() {
  const el = $('#be-cover'), c = BK.cover;
  const book = BK.edit ? bkFind(BK.edit) : null;
  const has = c ? true : c === undefined && !!(book && book.coverV);
  el.innerHTML = '<span>' + esc($('#be-name').value || 'Sem capa') + '</span>';
  delete el.dataset.cover;
  if (c && c.data) bkSetCover(el, c.data);
  else if (c) bkSetCover(el, bkCatalogUrl(c));
  else if (has) { el.dataset.cover = book.id + ':' + book.coverV; bkPaint(el.parentElement); }
  $('#be-nocover').hidden = !has;
}

function bkOpenEdit(b) {
  BK.edit = b ? b.id : null;
  BK.cover = undefined;
  BK.found = [];
  BK.isbn = b ? b.isbn : '';
  BK.req++;
  $('#be-form').reset();
  $('#be-q').value = '';
  $('#be-found').hidden = true;
  $('#be-msg').textContent = '';
  $('#be-smsg').hidden = $('#be-search').hidden = !!b;
  $('#be-smsg').textContent = 'A busca consulta o Google Books e a Open Library, enviando só o termo digitado. Se preferir, preencha tudo à mão.';
  $('#be-find').disabled = false;
  $('#be-title').textContent = b ? 'Editar livro' : 'Adicionar livro';
  $('#be-start-lbl').textContent = b ? 'Página em que estava ao cadastrar' : 'Já estou na página (opcional)';
  if (b) {
    $('#be-name').value = b.title;
    $('#be-author').value = b.author;
    $('#be-pages').value = b.pages;
    $('#be-status').value = b.status;
    $('#be-start').value = b.startPage || '';
    $('#be-fin').value = b.finishedDay || '';
  }
  bkSyncStatus();
  bkFormCover();
  $('#bk-edit').showModal();
  (b ? $('#be-name') : $('#be-q')).focus();
}
function bkSyncStatus() {
  const done = $('#be-status').value === 'concluido', fin = $('#be-fin');
  $('#be-start-wrap').hidden = !BK.edit && done;
  $('#be-fin-wrap').hidden = !done;
  fin.required = done;
  fin.disabled = !done;
  fin.max = isoDay(new Date());
  // ao concluir um livro em leitura, sugere hoje; em livro novo, a pessoa informa a data
  if (done && BK.edit && !fin.value) fin.value = fin.max;
}

/* Reduz a imagem no navegador: até 400 × 600, JPEG. */
async function bkShrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 400 / img.naturalWidth, 600 / img.naturalHeight);
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * k));
    cv.height = Math.max(1, Math.round(img.naturalHeight * k));
    const cx = cv.getContext('2d');
    cx.fillStyle = '#fff';
    cx.fillRect(0, 0, cv.width, cv.height);
    cx.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

$('#be-search').onsubmit = async e => {
  e.preventDefault();
  const q = $('#be-q').value.trim(), msg = $('#be-smsg'), box = $('#be-found');
  if (q.length < 2) return;
  const req = ++BK.req;
  $('#be-find').disabled = true;
  box.hidden = true;
  msg.textContent = 'Buscando…';
  try {
    const list = await api('GET', '/api/livros/busca?q=' + encodeURIComponent(q));
    if (req !== BK.req) return;
    BK.found = list;
    msg.textContent = list.length ? 'Escolha a edição. Confira o total de páginas com o seu exemplar.' : 'Nada encontrado. Preencha os dados à mão.';
    box.innerHTML = list.map((f, i) => '<button type="button" data-i="' + i + '"><span class="bk-cover sm" aria-hidden="true"><span>' + esc(f.title) + '</span></span><span class="bk-info"><strong>' + esc(f.title) + '</strong><small class="note">' + esc([f.author, f.edition, f.pages ? pag(f.pages) : ''].filter(Boolean).join(' · ')) + '</small></span></button>').join('');
    box.hidden = !list.length;
    box.querySelectorAll('button').forEach(b => {
      const f = list[+b.dataset.i];
      if (f.cover) bkSetCover(b.querySelector('.bk-cover'), bkCatalogUrl(f.cover, true));
    });
  } catch (err) {
    if (req === BK.req) msg.textContent = err.message;
  } finally {
    if (req === BK.req) $('#be-find').disabled = false;
  }
};
$('#be-found').onclick = e => {
  const b = e.target.closest('button[data-i]');
  if (!b) return;
  const f = BK.found[+b.dataset.i];
  $('#be-name').value = f.title;
  $('#be-author').value = f.author;
  $('#be-pages').value = f.pages || '';
  BK.isbn = f.isbn;
  BK.cover = f.cover || undefined;
  $('#be-found').hidden = true;
  bkFormCover();
  $('#be-pages').focus();
};
$('#be-status').onchange = bkSyncStatus;
$('#be-file').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const id = BK.edit;
  $('#be-msg').textContent = '';
  try {
    const data = await bkShrink(f);
    if (BK.edit !== id || !$('#bk-edit').open) return;
    BK.cover = { data };
    bkFormCover();
  } catch (err) { $('#be-msg').textContent = 'Não foi possível abrir esta imagem. Tente um arquivo JPEG, PNG ou WebP.'; }
};
$('#be-nocover').onclick = () => { BK.cover = null; bkFormCover(); };

$('#be-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#be-save'), msg = $('#be-msg');
  if (btn.disabled) return;
  btn.disabled = true;
  btn.innerHTML = IC.spin + 'Salvando…';
  msg.textContent = '';
  try {
    const body = {
      title: $('#be-name').value, author: $('#be-author').value, isbn: BK.isbn,
      pages: +$('#be-pages').value, status: $('#be-status').value, startPage: +$('#be-start').value || 0,
      finishedDay: $('#be-status').value === 'concluido' ? $('#be-fin').value : null, cover: BK.cover
    };
    const r = await api(BK.edit ? 'PATCH' : 'POST', '/api/livros' + (BK.edit ? '/' + BK.edit : ''), body);
    BK.filter = r.book.status;
    $('#bk-edit').close();
    await bkReload();
    toast(r.warning || 'Livro salvo.', { type: r.warning ? 'no' : 'ok' });
  } catch (err) { msg.textContent = err.message; }
  finally { btn.disabled = false; btn.textContent = 'Salvar livro'; }
};

$('#bl-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#bl-save');
  if (btn.disabled) return;
  btn.disabled = true;
  $('#bl-msg').textContent = '';
  try {
    await bkSaveLog(BK.logId, { day: $('#bl-day').value, [$('#bl-mode').value]: +$('#bl-n').value });
    $('#bk-log').close();
  } catch (err) { $('#bl-msg').textContent = err.message; }
  finally { btn.disabled = false; }
};

async function bkSetGoal(goal) {
  $('#bg-msg').textContent = '';
  try {
    const r = await api('PATCH', '/api/me/prefs', { goal });
    if (USER) USER.prefs = r.prefs;
    $('#bk-goalm').close();
    bkRefresh();
    toast(goal ? 'Meta salva.' : 'Meta removida.', { type: 'ok' });
  } catch (err) { $('#bg-msg').textContent = err.message; }
}
$('#bg-form').onsubmit = e => { e.preventDefault(); bkSetGoal({ period: $('#bg-period').value, pages: +$('#bg-pages').value }); };
$('#bg-del').onclick = () => bkSetGoal(null);

$('#dash-read').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.target.querySelector('[type=submit]');
  if (btn.disabled) return;
  btn.disabled = true;
  try { await bkSaveLog(+e.target.dataset.id, { day: isoDay(new Date()), page: +$('#dr-page').value }); }
  catch (err) { if (!err.auth) toast(err.message, { type: 'no' }); }
  finally { btn.disabled = false; }
});
$('#dash-read').addEventListener('change', e => { if (e.target.id === 'dr-book') { BK.dash = +e.target.value; renderReadCard(); } });
$('#bk-filter').onclick = e => {
  const b = e.target.closest('button[data-f]');
  if (b) { BK.filter = b.dataset.f; BK.del = null; renderBooks(); }
};

async function bkDelete(url, msg) {
  BK.busy = true;
  BK.del = BK.delLog = null;
  renderBooks();
  try {
    await api('DELETE', url);
    BK.busy = false;
    await bkReload();
    toast(msg, { type: 'ok' });
  } catch (err) {
    BK.busy = false;
    if (err.auth) return;
    renderBooks();
    toast(err.message, { type: 'no' });
  }
}

[$('#dash-read'), $('#v-livros')].forEach(root => root.addEventListener('click', e => {
  const b = e.target.closest('button[data-bk]');
  if (!b) return;
  const act = b.dataset.bk, id = +b.dataset.id, book = bkFind(id);
  if (act === 'new') bkOpenEdit(null);
  if (act === 'goal') bkOpenGoal();
  if (act === 'log' && book) bkOpenLog(book);
  if (act === 'edit' && book) bkOpenEdit(book);
  if (act === 'del') {
    if (BK.del !== id) { BK.del = id; BK.delLog = null; return renderBooks(); }
    bkDelete('/api/livros/' + id, 'Livro excluído.');
  }
  if (act === 'dellog') {
    if (BK.delLog !== id) { BK.delLog = id; BK.del = null; return renderBooks(); }
    bkDelete('/api/leituras/' + id, 'Registro excluído.');
  }
}));
['#bk-edit', '#bk-log', '#bk-goalm'].forEach(s => {
  const d = $(s);
  d.querySelector('[data-close]').onclick = () => d.close();
});

/* ---------- histórico ---------- */
function summary(r) {
  switch (r.ex) {
    case 'teste': return fmt(r.ppm) + ' ppm' + (r.comp != null ? ' · ' + Math.round(r.comp * 100) + '% · ' + fmt(r.ppm * r.comp) + ' efetivos' : '');
    case 'guia': return r.ppm + ' ppm · grupos de ' + r.n + ' · ' + r.words + ' palavras';
    case 'rsvp': return r.ppm + ' ppm nominais · ' + r.real + ' reais' + (r.ramp ? ' · progressivo' : '');
    case 'schulte': return r.n + ' × ' + r.n + ' em ' + sec(r.time) + ' · ' + r.errs + ' erro(s)';
    case 'flash': return r.mode + ' · ' + r.hits + '/10 · ' + r.dur + ' ms';
    case 'periferia': return r.hits + '/12 · alcance ' + r.maxD + '%';
    case 'busca': return r.n + ' alvos em ' + sec(r.time) + ' · ' + r.errs + ' erro(s)';
    case 'treino': return 'Módulo ' + r.mod + ' (' + ((TR_MODS[r.mod - 1] || {}).name || '') + ') · nível ' + r.lvl + ' · ' + clock(r.time * 1000) + ' · ' + r.bpm + ' bpm';
  }
  return '';
}

const FLM = { digitos: 'Dígitos', palavras: 'Palavras', frases: 'Frases' };
const EVO = [
  { ex: 'teste', val: r => r.comp != null ? Math.round(r.ppm * r.comp) : r.ppm, show: v => fmt(v) + ' ppm', low: false, what: 'velocidade efetiva', group: null },
  { ex: 'schulte', val: r => r.time, show: sec, low: true, what: 'tempo para completar a tabela', group: r => r.n + ' × ' + r.n },
  { ex: 'flash', val: r => r.best, show: v => 'nível ' + v, low: false, what: 'nível máximo com acerto', group: r => (FLM[r.mode] || r.mode) + ' · ' + r.dur + ' ms' },
  { ex: 'periferia', val: r => r.maxD, show: v => v + '%', low: false, what: 'maior afastamento com acerto', group: r => 'largura ' + (r.larg || 100) + '%' },
  { ex: 'busca', val: r => r.n ? r.time / r.n : null, show: sec, low: true, what: 'tempo médio por alvo', group: null },
  { ex: 'treino', val: r => r.bpm, show: v => v + ' bpm', low: false, what: 'ritmo do metrônomo', group: r => 'Módulo ' + r.mod + ' · nível ' + r.lvl }
];

function spark(v, low) {
  if (v.length < 2) return '<svg class="spark" aria-hidden="true"></svg>';
  const W = 200, H = 46, mn = Math.min(...v), mx = Math.max(...v), span = mx - mn || 1;
  const coords = v.map((x, i) => {
    let k = (x - mn) / span;
    if (low) k = 1 - k;
    return [4 + (W - 8) * i / (v.length - 1), 4 + (H - 10) * (1 - k)];
  });
  const pts = coords.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1));
  const area = '4,' + (H - 2) + ' ' + pts.join(' ') + ' ' + coords[coords.length - 1][0].toFixed(1) + ',' + (H - 2);
  return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><polygon points="' + area + '" fill="var(--accent-soft)"/><polyline points="' + pts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>';
}

function renderEvoCards(el, list, opts) {
  const o = Object.assign({ linkHeaders: true, hideEmpty: false }, opts);
  let count = 0;
  el.innerHTML = EVO.map(e => {
    let rs = list.filter(r => r.ex === e.ex && Number.isFinite(e.val(r)));
    if (!rs.length && o.hideEmpty) return '';
    const titleHtml = o.linkHeaders
      ? '<a href="#' + e.ex + '">' + EXN[e.ex] + '</a>'
      : esc(EXN[e.ex]);
    const head = g => '<div class="evo-h"><h3>' + titleHtml + '</h3>' + (g ? '<small>' + esc(g) + '</small>' : '') + '</div>';
    if (!rs.length) {
      count++;
      return '<div class="panel">' + head('') + '<p>Nenhuma sessão concluída ainda.</p></div>';
    }
    const g = e.group ? e.group(rs[rs.length - 1]) : '';
    if (e.group) rs = rs.filter(r => e.group(r) === g);
    const v = rs.map(e.val), last = v[v.length - 1], best = e.low ? Math.min(...v) : Math.max(...v);
    let delta = '';
    if (v.length >= 2) {
      const k = Math.min(3, Math.floor(v.length / 2)), avg = a => a.reduce((s, x) => s + x, 0) / a.length;
      const a = avg(v.slice(0, k)), b = avg(v.slice(-k));
      const p = a ? (b - a) / a : (b > a ? 1 : 0), good = e.low ? p < 0 : p > 0;
      delta = Math.abs(p) < 0.02
        ? ' · <span class="delta">estável</span>'
        : ' · <span class="delta ' + (good ? 'up' : 'down') + '">' + Math.round(Math.abs(p) * 100) + '% ' + (good ? 'melhor' : 'pior') + '</span>';
    }
    count++;
    return '<div class="panel">' + head(g) + '<b class="mono big">' + e.show(last) + '</b><small>' + e.what + ' na última sessão</small>' +
      spark(v.slice(-20), e.low) +
      '<small>' + v.length + ' ' + (v.length > 1 ? 'sessões' : 'sessão') + ' · melhor ' + e.show(best) + delta + '</small></div>';
  }).join('');
  return count;
}

function renderEvo() {
  renderEvoCards($('#hs-evo'), results, { linkHeaders: true, hideEmpty: false });
}

$('#hs-filter').innerHTML += Object.keys(EXN).map(k => '<option value="' + k + '">' + EXN[k] + '</option>').join('');
$('#hs-filter').onchange = () => renderHist();

function renderHist() {
  renderEvo();
  const f = $('#hs-filter').value;
  const filtered = results.filter(r => !f || r.ex === f);
  const rows = filtered.slice(-80).reverse();
  $('#hs-count').textContent = filtered.length + (filtered.length === 1 ? ' sessão' : ' sessões');
  $('#hs-table').innerHTML = '<tr><th>Data</th><th>Exercício</th><th>Resultado</th></tr>' + (rows.length
    ? rows.map(r =>
      '<tr><td class="mono">' + new Date(r.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) +
      '</td><td><span class="badge">' + esc(EXN[r.ex] || r.ex) + '</span></td><td>' + esc(summary(r)) + '</td></tr>'
    ).join('')
    : '<tr><td colspan="3">' + (f && results.length ? 'Nenhuma sessão deste exercício ainda.' : 'Nenhum resultado ainda. Cada exercício concluído entra aqui.') + '</td></tr>');
  $('#hs-confirm').hidden = true;
  $('#hs-clear').hidden = !results.length;
}

$('#hs-clear').onclick = () => { $('#hs-confirm').hidden = false; $('#hs-clear').hidden = true; };
$('#plan-reset').onclick = () => { $('#plan-reset').hidden = true; $('#plan-confirm').hidden = false; };
$('#plan-no').onclick = () => { $('#plan-confirm').hidden = true; $('#plan-reset').hidden = false; };
$('#plan-yes').onclick = async () => {
  try { await api('DELETE', '/api/resultados'); results = []; } catch (e) {}
  updateNavBadges();
  fillSelects();
  renderDash();
  toast('Plano reiniciado e histórico apagado.');
};
$('#hs-no').onclick = renderHist;
$('#hs-yes').onclick = async () => {
  try { await api('DELETE', '/api/resultados'); results = []; } catch (e) {}
  updateNavBadges();
  fillSelects();
  renderHist();
  toast('Histórico apagado.');
};

/* ---------- treinos: banco de palavras e módulos ---------- */
const TR_WORDS = ('tio pão fui sob má mar céu sol luz voz paz rei boi mel sal pé fé nó pó chá réu rua lua dia mão cão avó avô ovo uva asa ave sua teu meu vez vir ler ver dar ser ter ir rio fim bem mal mas nem sim não tal gás mês pai mãe lar par som tom dom fio giz nós sul boa lei cor dor oca gol mil pia bar ar ano ato bom luar véu chão cru nu já lá cá até pôr sem com bis tia fez diz paz trem ' +
'vida arte caça casa mesa bola gato rato sapo pato leão lago mato vaso fogo água ouro gelo neve vela sino roda sala cama copo faca sopa bolo doce café tela rede nave vale onda pena sono sede fome medo amor tudo nada cedo hoje onde aqui alto novo belo feio frio azul roxo rosa voar dedo pele boca olho ilha flor lobo urso foca gema mapa nota voto jogo rumo fala luta cena foto pipa cubo rima tema base meta data hora soma real pulo dado fita saco saia bota luva laço mola raro lido pura seda tatu ninho vila pico cova ' +
'nuvem pedra livro tigre cobra praia noite tarde leite peixe ideia dente nariz ponto sabor salto lápis ruído cinza carta vento chuva campo terra festa plano verde preto claro forte fraco longe perto sorte risco ritmo troca folha porta prato fruta banco barco carro ponte morro serra nação poema texto frase verso letra mundo tempo corpo braço perna sonho piano dança canto filho filha amigo aluno honra calma ordem cesta globo linha papel tinta vidro metal ferro cobre prata areia trigo milho arroz carne manga limão museu hotel aviso prazo nível valor preço custo lucro venda garfo fogão forno bolsa régua lento calmo homem manhã saúde verão pudim ' +
'oferta nenhum cabelo violão feijão queijo banana igreja escola janela parede cidade estado viagem imagem música poesia teatro cinema jardim árvore flores animal cavalo coelho girafa macaco abelha inseto planta colher panela toalha tapete quarto sapato camisa casaco chapéu caneta número módulo método padrão região origem futuro quente rápido grande bonito alegre triste sereno gentil astuto doente famoso antigo barato aberto branco marrom outono semana sábado minuto pessoa mulher doença médico estudo jornal emoção oceano cometa batata tomate cebola alface salada pincel escada tomada ' +
'projeto cadeira ciência pássaro semente espelho cozinha relógio mochila tesoura sistema pequeno ligeiro moderno fechado amarelo laranja dourado inverno domingo segundo vizinho criança família amizade remédio valente caminho momento governo empresa mercado produto serviço leitura escrita palavra notícia revista memória atenção alegria coragem verdade mentira justiça direito cultura planeta estrela galáxia energia exemplo desenho pintura cantora garagem armário lâmpada corrida estrada avenida cidadão morango abacaxi cenoura pimenta sorvete formiga pinguim teclado solução saudade sentido estação castelo muralha fazenda máquina martelo lembrar ' +
'corajoso sabonete banheiro borracha vermelho hospital aventura trabalho conversa pergunta resposta capítulo história tristeza natureza floresta montanha conceito chuveiro torneira biscoito elefante golfinho cachorro mosquito papagaio cobertor telefone mensagem internet programa problema objetivo processo educação primeiro terceiro distante profundo silêncio caminhão barragem colheita pesquisa invenção parafuso desenhar escrever aprender esquecer imaginar observar perceber gratidão biologia girassol orquídea melancia mexerica advogado bombeiro pescador generoso poderoso luminoso saboroso perigoso universo ' +
'liberdade escultura orquestra bicicleta motorista chocolate tartaruga borboleta geladeira resultado aeroporto plantação cientista paciência esperança confiança segurança linguagem gramática geografia filosofia sociedade população habitante montanhas cachoeira relâmpago primavera madrugada crocodilo andorinha margarida framboesa tangerina caminhada exercício movimento distância navegação professor estudante arquiteto sapateiro fotógrafo cuidadoso diferente excelente agradável delicioso televisão atividade atmosfera vegetação península invisível admirável submarino ' +
'astronomia computador descoberta ferramenta felicidade matemática literatura comunidade tempestade entardecer dinossauro velocidade transporte enfermeira engenheiro cozinheiro jardineiro costureira silencioso misterioso importante biblioteca calendário dicionário fotografia informação observação imaginação habilidade astronauta telescópio personagem celebração travessura continente hemisfério equilíbrio gigantesco cristalino incansável pensamento sentimento tecnologia democracia engenharia reciclagem passageiro geográfico matemático estratégia hipopótamo ' +
'arqueologia carpinteiro inteligente confortável comunicação microscópio laboratório temperatura agricultura alimentação aniversário brincadeira cordilheira arquipélago maravilhoso honestidade curiosidade compreensão experiência organização preocupação travesseiro enciclopédia criatividade apresentação documentário transparente inesquecível conhecimento movimentação oportunidade eletricidade independente responsável arquitetura meteorologia fotossíntese sustentável entendimento investigação planejamento aprendizagem espetacular significado perspectiva astronômico consequência universidade departamento instrumento equipamento apartamento restaurante supermercado aeronáutica helicóptero caminhoneiro fotográfico rinoceronte ornitorrinco arqueológico consideração demonstração comunicativo simplesmente naturalmente ' +
'corajosamente tranquilidade solidariedade paleontologia extraordinário desenvolvimento acontecimento administração transformação relacionamento comportamento surpreendente possibilidade probabilidade bibliotecário cinematográfico responsabilidade características constitucional internacional contemporâneo revolucionário aproveitamento reconhecimento funcionamento entretenimento aperfeiçoamento principalmente especialmente absolutamente imediatamente definitivamente interpretação representação participação extraterrestre biodiversidade meteorológico microrganismo infraestrutura multiplicação circunferência paralelepípedo descobrimento questionamento aproximadamente independência personalidade originalidade sensibilidade espiritualidade'
).split(/\s+/);

const TR_PAIRS = ['anos luz','olho azul','pé frio','céu azul','mar alto','sol forte','rio raso','pão doce','chá preto','café puro','boa noite','bom dia','dia útil','luz forte','voz baixa','mão leve','ar puro','mesa posta','casa nova','rua larga','gato preto','cão bravo','mel puro','sal grosso','ovo frito','lua cheia','lua nova','vento sul','noite fria','dia claro','vida boa','alma leve','sono leve','pele lisa','chão firme','nota alta','ponto final','sala cheia','cama macia','bolo quente','água fresca','água doce','fogo alto','ouro velho','vela acesa','roda gigante','ideia nova','flor rara','rosa branca','lobo mau','urso polar','peixe dourado','trem lento','mapa antigo','livro aberto','carta longa','vento frio','chuva fina','campo verde','terra firme','festa junina','plano novo','sorte grande','folha seca','porta aberta','prato fundo','fruta madura','banco vazio','barco veloz','carro novo','ponte velha','morro alto','texto curto','frase feita','mundo novo','tempo bom','corpo são','braço forte','sonho bom','piano velho','dança lenta','amigo fiel','papel branco','tinta fresca','vidro fino','areia branca','arroz doce','queijo fresco','limão verde','museu aberto','hotel antigo','escola pública','janela aberta','cadeira velha','parede branca','cidade grande','viagem longa','imagem nítida','música alta','teatro lotado','cinema mudo','jardim florido','árvore alta','cavalo branco','coelho branco','abelha rainha','planta nova','panela quente','toalha limpa','sapato novo','camisa listrada','casaco grosso','chapéu preto','relógio parado','caneta azul','número par','número ímpar','futuro próximo','cozinha ampla','criança feliz','família unida','amizade sincera','remédio amargo','caminho certo','momento único','mercado livre','trabalho duro','leitura rápida','palavra certa','notícia boa','revista nova','história antiga','memória curta','alegria pura','coragem rara','verdade dura','estrela cadente','energia solar','desenho animado','pintura antiga','escada rolante','estrada longa','morango maduro','sorvete gelado','chocolate quente','elefante cinza','tartaruga marinha','golfinho rosa','borboleta azul','cachorro manso','papagaio falante','telefone fixo','mensagem curta','problema sério','solução simples','silêncio total','saudade imensa','castelo antigo','fazenda grande','máquina nova','primavera florida','madrugada fria','exercício diário','movimento lento','professor dedicado','estudante atento','biblioteca pública','calendário escolar','dicionário grosso','fotografia antiga','universo infinito','temperatura alta','brincadeira boa','continente gelado','pensamento livre','sentimento profundo','conhecimento geral','oportunidade única','tecnologia nova','apartamento novo','restaurante cheio','supermercado aberto','montanha nevada','floresta densa','oceano calmo','planeta vermelho','natureza viva','cultura popular','justiça social','liberdade total','governo federal','ciência exata','poesia moderna','arte moderna','luz solar','mau humor','bom humor','pão fresco','vinho tinto','vinho branco','suco natural','copo cheio','boca seca','nariz frio','dente forte','pele morena','olho vivo','mão aberta','pé direito','voz rouca','rei justo','boi manso','mar calmo','céu limpo','sol nascente','rio doce','chá verde','suco gelado','fim de ano','pé de vento','dia santo','casa velha','rua escura','sal fino','mel claro','gol de placa','tio rico','avó querida','asa quebrada','ave rara','uva roxa','ovo cozido','lar doce','som alto','tom grave','fio dental','giz branco','cor viva','dor aguda','bar lotado','ano novo','gelo seco','neve fofa','sino de bronze','sopa quente','doce de leite','onda grande','rede social','nave espacial','lago azul','mato alto','vaso chinês','urso branco','foca filhote','pipa colorida','cubo mágico','base sólida','meta clara','hora certa','luva grossa','bota nova','saia longa','nuvem branca','pedra lisa','tigre feroz','cobra cega','praia deserta','noite estrelada','tarde quente','leite quente','dente de leite','nariz empinado','salto alto','lápis de cor','campo aberto','festa surpresa','risco calculado','ritmo lento','prato raso','banco de praça','carro antigo','serra gelada','poema curto','verso livre','letra bonita','corpo leve','perna longa','filho mais velho','aluno novo','ordem alfabética','globo terrestre','linha reta','metal pesado','ferro velho','prata pura','trigo maduro','milho verde','carne assada','manga madura','preço justo','custo alto','fogão a lenha','forno quente','bolsa nova','régua torta','homem forte','manhã fria','verão quente'];

const TR_MODS = [
  { n: 1, name: 'Palavras', desc: 'Palavras soltas, das curtas às longas.', levels: 10, cols: '5 ou 4 colunas' },
  { n: 2, name: 'Palavras e números', desc: 'Palavras misturadas a números de 1 a 4 dígitos.', levels: 5, cols: '4 colunas' },
  { n: 3, name: 'Números', desc: 'Só números, de 2 a 4 dígitos.', levels: 5, cols: '4 colunas' },
  { n: 4, name: 'Duplas de palavras', desc: 'Pares de palavras lidos como uma unidade.', levels: 10, cols: '2 colunas' }
];
const TR_ROWS = 20;
const trLen = w => [...w].length;
const TR_W = [...new Set(TR_WORDS.filter(Boolean))];
const trByLen = (a, b) => TR_W.filter(w => trLen(w) >= a && trLen(w) <= b);
const TR_M1 = [[1, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10], [11, 12], [13, 99]].map(r => trByLen(r[0], r[1]));
const TR_SM = trByLen(1, 4), TR_MD = trByLen(5, 7), TR_LG = trByLen(8, 12);
const TR_P = (() => {
  const p = [...new Set(TR_PAIRS)].filter(x => x.split(' ').length === 2).sort((a, b) => trLen(a) - trLen(b));
  return Array.from({ length: 10 }, (_, i) => p.slice(Math.floor(i * p.length / 10), Math.floor((i + 1) * p.length / 10)));
})();

function trBag(pool) {
  let b = [];
  return () => { if (!b.length) b = shuffle(pool); return b.pop(); };
}
const trWords = (...pools) => { const bags = pools.map(trBag); return () => bags[rand(bags.length)](); };
const trNum = d => String(d === 1 ? 1 + rand(9) : 10 ** (d - 1) + rand(9 * 10 ** (d - 1)));
const trNums = ds => () => trNum(ds[rand(ds.length)]);

function trSpec(mod, lvl) {
  if (mod === 1) { const w = trWords(TR_M1[lvl - 1]), c = lvl <= 5 ? 5 : 4; return { cols: c, row: () => Array.from({ length: c }, () => w()) }; }
  if (mod === 2) {
    const L = [[[TR_SM], [2]], [[TR_MD], [3]], [[TR_MD], [4]], [[TR_MD, TR_LG], [1, 2, 3, 4]], [[TR_LG], [4]]][lvl - 1];
    const w = trWords(...L[0]), n = trNums(L[1]);
    return { cols: 4, row: () => shuffle([w(), w(), n(), n()]) };
  }
  if (mod === 3) { const n = trNums([[2], [3], [4], [2, 3], [2, 3, 4]][lvl - 1]); return { cols: 4, row: () => [n(), n(), n(), n()] }; }
  const p = trWords(TR_P[lvl - 1]);
  return { cols: 2, row: () => [p(), p()] };
}

const TR = { mod: 0, lvl: 1, cols: 5, rows: [], run: false, t0: 0, acc: 0, tick: null };
const MT = { ctx: null, on: false, next: 0, int: null };
const trBpm = () => +$('#tr-bpm').value || 150;
function trSetBpm(v) {
  v = Math.round(Math.min(1000, Math.max(20, +v || 150)));
  $('#tr-bpm').value = v;
  $('#tr-bpm-r').value = v;
  store.set('tr_bpm', v);
  queuePrefsSync({ tr_bpm: v });
  syncFocusBar();
}
const clock = ms => {
  const s = ms / 1000, m = Math.floor(s / 60);
  return m + ':' + String(Math.floor(s % 60)).padStart(2, '0') + '.' + Math.floor(s * 10 % 10);
};
const TR_HINT = 'Atalhos: Espaço inicia/pausa o cronômetro · M liga/desliga o metrônomo · ↑ ↓ mudam 10 bpm · F modo foco.';
function trMsg(t) { $('#tr-msg').textContent = t || TR_HINT; }

function mtClick(t) {
  const c = MT.ctx, o = c.createOscillator(), g = c.createGain();
  o.type = 'square';
  o.frequency.value = 1200;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.2, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
  o.connect(g);
  g.connect(c.destination);
  o.start(t);
  o.stop(t + 0.03);
  setTimeout(() => {
    const b = $('#tr-beat'), grid = $('#tr-grid');
    b.classList.add('on');
    grid.classList.add('beat');
    const dur = Math.min(90, 24000 / trBpm());
    setTimeout(() => {
      b.classList.remove('on');
      grid.classList.remove('beat');
    }, dur);
  }, Math.max(0, (t - c.currentTime) * 1000));
}

function mtSched() {
  const now = MT.ctx.currentTime;
  if (MT.next < now - 0.05) MT.next = now + 0.02;
  while (MT.next < now + 0.12) {
    mtClick(MT.next);
    MT.next += 60 / trBpm();
  }
}

function mtStart() {
  if (MT.on) return;
  try {
    MT.ctx = MT.ctx || new (window.AudioContext || window.webkitAudioContext)();
    MT.ctx.resume();
  } catch (e) {
    trMsg('Este navegador não consegue tocar o metrônomo.');
    return;
  }
  MT.on = true;
  MT.next = MT.ctx.currentTime + 0.05;
  mtSched();
  MT.int = setInterval(mtSched, 25);
  trUi();
}

function mtStop() {
  clearInterval(MT.int);
  MT.on = false;
  if ($('#tr-metro')) trUi();
}

const trElapsed = () => TR.acc + (TR.run ? performance.now() - TR.t0 : 0);
function tmShow() {
  $('#tr-time').textContent = clock(trElapsed());
  syncFocusBar();
}

function tmToggle() {
  if (TR.run) {
    TR.acc += performance.now() - TR.t0;
    TR.run = false;
    clearInterval(TR.tick);
    setPlaying(false);
  } else {
    TR.run = true;
    TR.t0 = performance.now();
    TR.tick = setInterval(tmShow, 100);
    if (!MT.on) mtStart();
    setPlaying(true);
    trMsg();
  }
  tmShow();
  trUi();
}

function trFinish() {
  const ms = trElapsed();
  clearInterval(TR.tick);
  TR.run = false;
  TR.acc = 0;
  setPlaying(false);
  mtStop();
  tmShow();
  if (ms >= 1000) {
    const r = { mod: TR.mod, lvl: TR.lvl, time: +(ms / 1000).toFixed(1), bpm: trBpm() };
    logResult('treino', r);
    const txt = 'Treino salvo: ' + clock(ms) + ' a ' + r.bpm + ' bpm · Módulo ' + r.mod + ', nível ' + r.lvl + '.';
    trMsg(txt);
    toast(txt, { type: 'ok' });
  }
  trUi();
}

function trUi() {
  $('#tr-metro').innerHTML = MT.on ? IC.stop + 'Parar metrônomo' : IC.play + 'Metrônomo';
  $('#tr-metro').classList.toggle('on', MT.on);
  $('#tr-timer').innerHTML = TR.run ? IC.pause + 'Pausar' : TR.acc ? IC.play + 'Continuar' : IC.play + 'Iniciar';
  $('#tr-end').innerHTML = IC.stop + 'Encerrar';
  $('#tr-end').disabled = !(TR.run || TR.acc || MT.on);
  syncFocusBar();
}

let trCanvas;
function trFit() {
  const g = $('#tr-grid');
  if (cur !== 'treino' || $('#tr-run').hidden || !TR.rows.length) return;
  trCanvas = trCanvas || document.createElement('canvas').getContext('2d');
  trCanvas.font = '500 100px ' + getComputedStyle(g).fontFamily;
  let em = 0;
  TR.rows.forEach(r => r.forEach(t => { em = Math.max(em, trCanvas.measureText(t).width / 100); }));
  const fsW = (g.clientWidth / TR.cols) / (em + 1.4);
  const fsH = (innerHeight - (g.getBoundingClientRect().top + scrollY) - 18) / TR_ROWS / 1.5;
  g.style.fontSize = Math.max(11, Math.min(fsW, fsH, 34)).toFixed(1) + 'px';
}

function trGen() {
  const sp = trSpec(TR.mod, TR.lvl);
  TR.cols = sp.cols;
  TR.rows = Array.from({ length: TR_ROWS }, sp.row);
  const g = $('#tr-grid');
  g.style.gridTemplateColumns = 'repeat(' + sp.cols + ',minmax(0,1fr))';
  g.innerHTML = TR.rows.map((r, i) => r.map((t, j) => '<span class="' + (i % 2 ? 'alt' : '') + (j === sp.cols - 1 ? ' last' : '') + '">' + esc(t) + '</span>').join('')).join('');
  trFit();
}

function trLevel(l) {
  if (trElapsed() >= 1000) trFinish();
  TR.lvl = l;
  const s = store.get('tr_lvl', {});
  s[TR.mod] = l;
  store.set('tr_lvl', s);
  queuePrefsSync({ tr_lvl: s });
  $$('#tr-levels button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.l === l)));
  trGen();
}

function trOpen(mod) {
  const M = TR_MODS[mod - 1];
  TR.mod = mod;
  $('#tr-pick').hidden = true;
  $('#tr-run').hidden = false;
  document.body.classList.add('treino-run');
  $('#tr-title').textContent = 'Módulo ' + mod + ' · ' + M.name;
  $('#tr-levels').innerHTML = '<span>Nível</span>' + Array.from({ length: M.levels }, (_, i) => '<button type="button" data-l="' + (i + 1) + '" aria-pressed="false">' + (i + 1) + '</button>').join('');
  window.scrollTo(0, 0);
  trMsg();
  trUi();
  trLevel(Math.min(store.get('tr_lvl', {})[mod] || 1, M.levels));
  if (!store.get('tr_help', false)) { store.set('tr_help', true); queuePrefsSync({ tr_help: true }); trHelp(); }
}

function trHelp() { const d = $('#tr-help'); if (!d.open) d.showModal(); }
$$('[data-tr-help]').forEach(b => b.onclick = trHelp);
$('#tr-help').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };

function trLeave() {
  document.body.classList.remove('treino-run');
  if (trElapsed() >= 1000) trFinish();
  else { clearInterval(TR.tick); TR.run = false; TR.acc = 0; setPlaying(false); mtStop(); }
}

function trPick() {
  trLeave();
  $('#tr-run').hidden = true;
  $('#tr-pick').hidden = false;
  $('#tr-mods').innerHTML = TR_MODS.map(M => {
    const rs = results.filter(r => r.ex === 'treino' && r.mod === M.n);
    const tot = rs.reduce((s, r) => s + r.time, 0);
    const lastBpm = rs.length ? rs[rs.length - 1].bpm : null;
    return '<button type="button" class="tr-mod" data-m="' + M.n + '"><span class="n">Módulo ' + M.n + '</span><b>' + M.name + '</b><small>' + M.desc + '</small>' +
      '<span class="tags"><span>' + M.levels + ' níveis</span><span>' + M.cols + '</span>' +
      (rs.length ? '<span>' + rs.length + ' ' + (rs.length > 1 ? 'sessões' : 'sessão') + ' · ' + Math.round(tot / 60) + ' min · último ' + lastBpm + ' bpm</span>' : '') +
      '</span></button>';
  }).join('');
}

$('#tr-mods').onclick = e => { const b = e.target.closest('.tr-mod'); if (b) trOpen(+b.dataset.m); };
$('#tr-levels').onclick = e => { const b = e.target.closest('button'); if (b) trLevel(+b.dataset.l); };
$('#tr-back').onclick = trPick;
$('#tr-new').onclick = () => { if (trElapsed() >= 1000) trFinish(); trGen(); };
$('#tr-metro').onclick = () => MT.on ? mtStop() : mtStart();
$('#tr-timer').onclick = tmToggle;
$('#tr-end').onclick = trFinish;
$('#tr-bpm-r').oninput = e => trSetBpm(e.target.value);
$('#tr-bpm').onchange = e => trSetBpm(e.target.value);
$('#tr-minus').onclick = () => trSetBpm(trBpm() - 10);
$('#tr-plus').onclick = () => trSetBpm(trBpm() + 10);
trSetBpm(store.get('tr_bpm', 150));
if (document.fonts) document.fonts.ready.then(trFit);

/* ---------- controles, rotas e teclado ---------- */
function bindRange(id) {
  const r = $('#' + id), o = $('#' + id + '-o');
  const f = () => {
    o.textContent = r.value + ' ppm';
    if (id === 'gd-ppm') gdUpdateStat();
    if (id === 'rs-ppm') rsUpdateStat();
  };
  r.oninput = f;
  f();
}

function applyTargets() {
  const b = baseline();
  if (!b) {
    $('#gd-target').hidden = true;
    $('#rs-target').hidden = true;
    return;
  }
  $('#gd-ppm').value = b.guia;
  $('#rs-ppm').value = b.rsvp;
  bindRange('gd-ppm');
  bindRange('rs-ppm');

  const gBtn = $('#gd-target');
  gBtn.textContent = 'Alvo: ' + b.guia;
  gBtn.hidden = false;
  gBtn.onclick = e => { e.preventDefault(); $('#gd-ppm').value = b.guia; $('#gd-ppm').oninput(); };

  const rBtn = $('#rs-target');
  rBtn.textContent = 'Alvo: ' + b.rsvp;
  rBtn.hidden = false;
  rBtn.onclick = e => { e.preventDefault(); $('#rs-ppm').value = b.rsvp; $('#rs-ppm').oninput(); };
}

function stopAllExercises() {
  gdStop();
  rsStop();
  scStop();
  flStop();
  pfStop();
  bsStop();
  trLeave();
}

const VIEWS = ['inicio', 'fundamentos', 'teste', 'guia', 'rsvp', 'schulte', 'flash', 'periferia', 'busca', 'treino', 'livros', 'biblioteca', 'historico', 'usuarios'];
let cur = 'inicio';

function route() {
  let h = location.hash.slice(1);
  if (!VIEWS.includes(h)) h = 'inicio';
  if (h === 'usuarios' && (!USER || USER.role !== 'admin')) {
    h = 'inicio';
    history.replaceState(null, '', '#inicio');
  }
  cur = h;
  stopAllExercises();
  setFocus(false);
  openDrawer(false);
  $('#read-pop').hidden = true;

  VIEWS.forEach(v => $('#v-' + v).hidden = v !== h);
  $$('#nav .nav-link').forEach(a =>
    a.getAttribute('href') === '#' + h ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')
  );
  $('#mob-title').textContent = VIEW_TITLES[h] || 'Sacada';
  $('#mob-prefs').hidden = !READ_VIEWS.has(h);
  $('#mob-focus').hidden = !FOCUS_VIEWS.has(h);

  updateNavBadges();

  if (h === 'inicio') renderDash();
  if (h === 'historico') renderHist();
  if (h === 'livros') { BK.del = BK.delLog = null; renderBooks(); }
  if (h === 'teste') {
    fillSelects();
    if (pendingTest) { $('#ts-text').value = pendingTest; pendingTest = null; }
    tsReset();
    $('#ts-result').hidden = true;
  }
  if (h === 'guia') gdLoad();
  if (h === 'rsvp') rsLoad();
  if (h === 'schulte') scReady();
  if (h === 'flash') flReady();
  if (h === 'periferia') pfReady();
  if (h === 'busca') bsReady();
  if (h === 'treino') trPick();
  if (h === 'biblioteca') {
    LB.del = null;
    if (pendingLibTab) { setLibTab(pendingLibTab); pendingLibTab = null; }
    else if (!TEXTS.length) setLibTab(AI.configured ? 'gen' : 'add');
    else setLibTab(null);
    renderLib();
  }
  if (h === 'usuarios') {
    USR_DEL = null;
    loadUsers();
  }
  window.scrollTo(0, 0);
}

document.addEventListener('keydown', e => {
  if ($('dialog[open]')) return;
  if (e.code === 'Escape') {
    if (!$('#read-pop').hidden) { $('#read-pop').hidden = true; return; }
    if ($('#sidebar').classList.contains('open')) { openDrawer(false); return; }
    if (document.body.classList.contains('focus-mode')) { setFocus(false); return; }
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/INPUT|TEXTAREA|SELECT|BUTTON|A/.test(e.target.tagName)) return;

  if (e.code === 'KeyF' && FOCUS_VIEWS.has(cur)) {
    e.preventDefault();
    setFocus(!document.body.classList.contains('focus-mode'));
    return;
  }
  if (e.code === 'Space' && (cur === 'rsvp' || cur === 'guia')) {
    e.preventDefault();
    cur === 'rsvp' ? rsToggle() : gdToggle();
  }
  if (cur === 'guia' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
    e.preventDefault();
    const r = $('#gd-ppm');
    r.value = +r.value + (e.code === 'ArrowUp' ? 10 : -10);
    r.oninput();
  }
  if (cur === 'rsvp' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
    e.preventDefault();
    const r = $('#rs-ppm');
    r.value = +r.value + (e.code === 'ArrowUp' ? 10 : -10);
    r.oninput();
  }
  if (cur === 'rsvp' && !R.playing && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    rsSeek(e.code === 'ArrowRight' ? 5 : -5);
  }
  if (cur === 'periferia') {
    if (e.code === 'ArrowLeft') pfAnswer(true);
    if (e.code === 'ArrowRight') pfAnswer(false);
  }
  if (cur === 'treino' && !$('#tr-run').hidden) {
    if (e.code === 'Space') { e.preventDefault(); tmToggle(); }
    if (e.code === 'KeyM') MT.on ? mtStop() : mtStart();
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault();
      trSetBpm(trBpm() + (e.code === 'ArrowUp' ? 10 : -10));
    }
  }
});

let rz;
window.addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (cur === 'inicio') renderChart(results.filter(r => r.ex === 'teste'));
    if (UST_DATA && $('#usr-stats').open && UST_TAB === 'resumo') {
      renderTestChart($('#ust-chart'), $('#ust-chart-tip'), (UST_DATA.results || []).filter(r => r.ex === 'teste'), {
        gradId: 'ef-grad-usr',
        textTitles: UST_DATA.textTitles,
        emptyText: 'Este usuário ainda não realizou nenhum teste'
      });
    }
    trFit();
  }, 150);
});

window.addEventListener('hashchange', () => {
  route();
  checkAuth().then(r => { if (!r.ok) logout('Sessão expirada. Entre de novo.'); }).catch(() => {});
});

/* ---------- gestão de usuários (admin) & troca de senha ---------- */
function genPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  if (window.crypto && crypto.getRandomValues) {
    const arr = new Uint32Array(10);
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
  } else {
    for (let i = 0; i < 10; i++) out += chars[rand(chars.length)];
  }
  return out;
}

function userBadgesHtml(u) {
  const isMe = USER && u.id === USER.id;
  const roleB = '<span class="badge ' + (u.role === 'admin' ? 'admin' : '') + '">' + (u.role === 'admin' ? 'Admin' : 'Usuário') + '</span>';
  const stB = '<span class="badge ' + (u.active ? 'good' : 'off') + '">' + (u.active ? 'Ativo' : 'Desativado') + '</span>';
  return roleB + stB + (isMe ? '<span class="badge me">Você</span>' : '');
}

function renderUsers() {
  const total = USERS_LIST.length;
  const active = USERS_LIST.filter(u => u.active).length;
  const admins = USERS_LIST.filter(u => u.role === 'admin').length;
  $('#us-total').textContent = total;
  $('#us-active').textContent = active;
  $('#us-admins').textContent = admins;

  const q = ($('#usr-search').value || '').trim().toLowerCase();
  const list = USERS_LIST.filter(u => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  $('#usr-total-lbl').textContent = list.length + ' de ' + total + ' usuário(s)';

  const off = USR_BUSY ? ' disabled' : '';
  $('#usr-table').innerHTML =
    '<tr><th>Usuário</th><th>Perfil</th><th>Status</th><th>Uso</th><th>Ações</th></tr>' +
    (list.length ? list.map(u => {
      const isMe = USER && u.id === USER.id;
      const roleB = '<span class="badge ' + (u.role === 'admin' ? 'admin' : '') + '">' + (u.role === 'admin' ? 'Admin' : 'Usuário') + '</span>';
      const stB = '<span class="badge ' + (u.active ? 'good' : 'off') + '">' + (u.active ? 'Ativo' : 'Desativado') + '</span>';
      const lastTxt = u.lastLoginAt ? ' · último acesso ' + new Date(u.lastLoginAt).toLocaleDateString('pt-BR') : ' · nunca entrou';
      const otherBtns = isMe ? '' :
        '<button class="btn sm" type="button" data-uact="toggle"' + off + '>' + (u.active ? 'Desativar' : 'Ativar') + '</button>' +
        '<button class="btn sm danger" type="button" data-uact="del"' + off + '>' + (USR_DEL === u.id ? 'Confirmar' : 'Excluir') + '</button>';
      return '<tr>' +
        '<td><button type="button" class="link-title" data-uact="stats" data-uid="' + u.id + '">' + esc(u.name) + '</button> ' + (isMe ? '<span class="badge me">Você</span>' : '') + '<br><span class="note mono">' + esc(u.email) + '</span></td>' +
        '<td>' + roleB + '</td>' +
        '<td>' + stB + '</td>' +
        '<td class="note">' + (u.resultCount || 0) + ' sessões · ' + (u.textCount || 0) + ' textos' + lastTxt + '</td>' +
        '<td><div class="row acts" data-uid="' + u.id + '">' +
          '<button class="btn sm" type="button" data-uact="stats"' + off + '>Estatísticas</button>' +
          '<button class="btn sm" type="button" data-uact="edit"' + off + '>Editar</button>' +
          otherBtns +
        '</div></td></tr>';
    }).join('') : '<tr><td colspan="5">Nenhum usuário encontrado.</td></tr>');
}

function statCardHtml(label, value, sub, delta) {
  return '<div class="stat">' +
    '<div class="stat-top"><span class="label">' + esc(label) + '</span>' +
      (delta ? '<span class="stat-delta ' + delta.cls + '">' + esc(delta.text) + '</span>' : '') +
    '</div>' +
    '<b>' + esc(value) + '</b>' +
    '<small>' + esc(sub) + '</small>' +
  '</div>';
}

function bestExerciseMark(ex, rows) {
  if (!rows.length) return '–';
  if (ex === 'teste') {
    const withComp = rows.filter(r => r.comp != null);
    if (withComp.length) {
      const best = withComp.reduce((a, b) => (b.ppm * b.comp > a.ppm * a.comp ? b : a));
      return fmt(best.ppm * best.comp) + ' ef. (' + fmt(best.ppm) + ' ppm)';
    }
    return fmt(Math.max(...rows.map(r => Number(r.ppm) || 0))) + ' ppm';
  }
  if (ex === 'guia') return fmt(Math.max(...rows.map(r => Number(r.ppm) || 0))) + ' ppm';
  if (ex === 'rsvp') return fmt(Math.max(...rows.map(r => Number(r.real || r.ppm) || 0))) + ' ppm reais';
  if (ex === 'schulte') {
    const best = rows.reduce((a, b) => (b.time < a.time ? b : a));
    return sec(best.time) + ' (' + best.n + '×' + best.n + ')';
  }
  if (ex === 'flash') {
    const best = rows.reduce((a, b) => ((b.best || 0) > (a.best || 0) ? b : a));
    return 'nível ' + best.best + ' (' + best.hits + '/10)';
  }
  if (ex === 'periferia') {
    const best = rows.reduce((a, b) => ((b.maxD || 0) > (a.maxD || 0) ? b : a));
    return best.maxD + '% (' + best.hits + '/12)';
  }
  if (ex === 'busca') {
    const withN = rows.filter(r => r.n > 0);
    if (withN.length) {
      const best = withN.reduce((a, b) => ((b.time / b.n) < (a.time / a.n) ? b : a));
      return sec(best.time / best.n) + ' / alvo';
    }
    return sec(Math.min(...rows.map(r => Number(r.time) || 0)));
  }
  if (ex === 'treino') {
    const best = rows.reduce((a, b) => ((b.bpm || 0) > (a.bpm || 0) ? b : a));
    return best.bpm + ' bpm (M' + best.mod + ' N' + best.lvl + ')';
  }
  return '–';
}

function setUserStatsTab(tab) {
  UST_TAB = tab;
  $$('#ust-tabs button[data-utab]').forEach(btn => {
    btn.setAttribute('aria-selected', String(btn.dataset.utab === tab));
  });
  $('#ust-pane-resumo').hidden = tab !== 'resumo';
  $('#ust-pane-resultados').hidden = tab !== 'resultados';
  $('#ust-pane-textos').hidden = tab !== 'textos';
  if (tab === 'resumo' && UST_DATA) {
    renderTestChart($('#ust-chart'), $('#ust-chart-tip'), (UST_DATA.results || []).filter(r => r.ex === 'teste'), {
      gradId: 'ef-grad-usr',
      textTitles: UST_DATA.textTitles,
      emptyText: 'Este usuário ainda não realizou nenhum teste'
    });
  }
}

function renderUserStatsResults() {
  if (!UST_DATA) return;
  const list = UST_DATA.results || [];
  const f = $('#ust-filter').value;
  const filtered = list.filter(r => !f || r.ex === f);
  const rows = filtered.slice(-150).reverse();
  $('#ust-res-count').textContent = filtered.length > 150
    ? 'Mostrando 150 de ' + filtered.length + ' sessões'
    : filtered.length + (filtered.length === 1 ? ' sessão' : ' sessões');
  const titles = UST_DATA.textTitles || {};
  $('#ust-res-table').innerHTML =
    '<tr><th>Data</th><th>Exercício</th><th>Resultado</th></tr>' +
    (rows.length ? rows.map(r => {
      const txtTitle = (r.ex === 'teste' && r.text && titles[r.text])
        ? '<br><span class="note">' + esc(titles[r.text]) + '</span>'
        : '';
      return '<tr>' +
        '<td class="mono">' + new Date(r.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</td>' +
        '<td><span class="badge">' + esc(EXN[r.ex] || r.ex) + '</span></td>' +
        '<td>' + esc(summary(r)) + txtTitle + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="3">' + (list.length ? 'Nenhuma sessão neste exercício.' : 'Nenhum resultado registrado para este usuário.') + '</td></tr>');
}

function renderUserStats(data) {
  const u = data.user;
  const list = data.results || [];
  const texts = data.texts || [];
  const tests = list.filter(r => r.ex === 'teste');
  const testsComp = tests.filter(r => r.comp != null);
  const b = computeBaseline(list);
  const st = computeStreak(list);

  $('#ust-title').textContent = u.name;
  $('#ust-badges').innerHTML = userBadgesHtml(u);
  const createdStr = u.createdAt ? new Date(u.createdAt).toLocaleDateString('pt-BR') : '–';
  const loginStr = u.lastLoginAt
    ? new Date(u.lastLoginAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'nunca entrou';
  $('#ust-meta').textContent = u.email + ' · cadastrado em ' + createdStr + ' · último acesso: ' + loginStr;

  $('#ust-tab-res').textContent = 'Resultados (' + list.length + ')';
  $('#ust-tab-txt').textContent = 'Textos (' + texts.length + ')';
  $('#ust-plan').textContent = b
    ? 'Semana ' + (b.week + 1) + ' de 4 · Alvos: Guia ' + b.guia + ' ppm · RSVP ' + b.rsvp + ' ppm'
    : 'Plano ainda não iniciado';

  const prev = tests.length >= 2 ? tests[tests.length - 2] : null;
  const curEf = b && b.last.comp != null ? b.last.ppm * b.last.comp : null;
  const prevEf = prev && prev.comp != null ? prev.ppm * prev.comp : null;
  const avgPpm = tests.length ? tests.reduce((s, r) => s + r.ppm, 0) / tests.length : null;
  const bestPpm = tests.length ? Math.max(...tests.map(r => r.ppm)) : null;
  const avgComp = testsComp.length ? testsComp.reduce((s, r) => s + r.comp, 0) / testsComp.length : null;
  const bestEf = testsComp.length ? Math.max(...testsComp.map(r => r.ppm * r.comp)) : null;

  const now = Date.now();
  const todayKey = dayKey(now);
  const todayN = list.filter(r => dayKey(r.t) === todayKey).length;
  const last7 = list.filter(r => r.t >= now - 7 * 864e5).length;
  const last30 = list.filter(r => r.t >= now - 30 * 864e5).length;

  $('#ust-kpis-read').innerHTML =
    statCardHtml(
      'Velocidade base',
      b ? fmt(b.last.ppm) : '–',
      tests.length ? 'média ' + fmt(avgPpm) + ' · melhor ' + fmt(bestPpm) + ' ppm' : 'nenhum teste ainda',
      deltaInfo(b ? b.last.ppm : null, prev ? prev.ppm : null, '')
    ) +
    statCardHtml(
      'Compreensão',
      b && b.last.comp != null ? Math.round(b.last.comp * 100) + '%' : '–',
      testsComp.length ? 'média ' + Math.round(avgComp * 100) + '% em ' + testsComp.length + (testsComp.length === 1 ? ' teste' : ' testes') : 'sem questionários respondidos',
      null
    ) +
    statCardHtml(
      'Velocidade efetiva',
      curEf != null ? fmt(curEf) : '–',
      bestEf != null ? 'melhor ' + fmt(bestEf) + ' ppm · ' + tests.length + (tests.length === 1 ? ' teste' : ' testes') : 'ppm × compreensão',
      deltaInfo(curEf, prevEf, '')
    ) +
    statCardHtml(
      'Sequência',
      String(st.streak),
      st.activeDays + (st.activeDays === 1 ? ' dia ativo' : ' dias ativos') + ' · ' + last7 + ' em 7d',
      null
    );

  const byEx = new Map();
  list.forEach(r => {
    if (!byEx.has(r.ex)) byEx.set(r.ex, []);
    byEx.get(r.ex).push(r);
  });
  const practiced = [...byEx.entries()]
    .map(([ex, rows]) => ({ ex, rows, count: rows.length, last: rows[rows.length - 1] }))
    .sort((a, b2) => b2.count - a.count || b2.last.t - a.last.t);
  const topEx = practiced[0] || null;
  const iaTexts = texts.filter(t => t.source === 'ia').length;
  const manTexts = texts.length - iaTexts;
  const lastAct = list.length ? list[list.length - 1] : null;
  const firstAct = list.length ? list[0] : null;

  $('#ust-kpis-use').innerHTML =
    statCardHtml(
      'Sessões totais',
      fmt(list.length),
      'hoje: ' + todayN + ' · 7d: ' + last7 + ' · 30d: ' + last30,
      null
    ) +
    statCardHtml(
      'Exercício mais usado',
      topEx ? (EXN[topEx.ex] || topEx.ex) : '–',
      topEx ? topEx.count + (topEx.count === 1 ? ' sessão' : ' sessões') + ' (' + Math.round(100 * topEx.count / list.length) + '%)' : 'nenhum exercício ainda',
      null
    ) +
    statCardHtml(
      'Textos próprios',
      fmt(texts.length),
      texts.length ? iaTexts + ' por IA · ' + manTexts + ' ' + (manTexts === 1 ? 'manual' : 'manuais') : 'nenhum texto próprio',
      null
    ) +
    statCardHtml(
      'Última atividade',
      lastAct ? new Date(lastAct.t).toLocaleDateString('pt-BR') : '–',
      lastAct
        ? new Date(lastAct.t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · início em ' + new Date(firstAct.t).toLocaleDateString('pt-BR')
        : 'nenhuma sessão registrada',
      null
    );

  $('#ust-usage').innerHTML =
    '<tr><th>Exercício</th><th>Sessões</th><th>Participação</th><th>Melhor marca</th><th>Última sessão</th></tr>' +
    (practiced.length ? practiced.map(item => {
      const pct = Math.round(100 * item.count / list.length);
      return '<tr>' +
        '<td><span class="badge">' + esc(EXN[item.ex] || item.ex) + '</span></td>' +
        '<td class="mono">' + item.count + '</td>' +
        '<td><div class="ust-bar-cell"><div class="ust-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div><span class="note mono">' + pct + '%</span></div></td>' +
        '<td class="mono">' + esc(bestExerciseMark(item.ex, item.rows)) + '</td>' +
        '<td><span class="mono">' + new Date(item.last.t).toLocaleDateString('pt-BR') + '</span><br><span class="note">' + esc(summary(item.last)) + '</span></td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="5">Nenhuma sessão registrada ainda.</td></tr>');

  const unused = Object.keys(EXN).filter(k => !byEx.has(k)).map(k => EXN[k]);
  if (list.length && unused.length) {
    $('#ust-unused').textContent = 'Ainda não praticados: ' + unused.join(', ') + '.';
    $('#ust-unused').hidden = false;
  } else {
    $('#ust-unused').hidden = true;
  }

  const evoCount = renderEvoCards($('#ust-evo'), list, { linkHeaders: false, hideEmpty: true });
  $('#ust-evo-sec').hidden = evoCount === 0;

  const filterEl = $('#ust-filter');
  filterEl.innerHTML = '<option value="">Todos (' + list.length + ')</option>' +
    Object.keys(EXN).filter(k => byEx.has(k)).map(k => '<option value="' + k + '">' + esc(EXN[k]) + ' (' + byEx.get(k).length + ')</option>').join('');
  filterEl.value = '';
  renderUserStatsResults();

  const totalWords = texts.reduce((s, t) => s + (t.words || 0), 0);
  $('#ust-texts-meta').textContent = texts.length ? texts.length + (texts.length === 1 ? ' texto' : ' textos') + ' · ' + fmt(totalWords) + ' palavras' : '';
  $('#ust-texts-table').innerHTML =
    '<tr><th>Título</th><th>Origem</th><th>Palavras</th><th>Questionário</th><th>Criado em</th></tr>' +
    (texts.length ? texts.map(t => {
      const quizB = t.quizCount
        ? '<span class="badge good">' + t.quizCount + ' perguntas</span>'
        : '<span class="badge bad">Sem questionário</span>';
      const metaParts = [];
      if (t.meta && t.meta.tipo) metaParts.push(t.meta.tipo);
      if (t.meta && t.meta.nivel) metaParts.push(t.meta.nivel);
      const sub = metaParts.length ? '<br><span class="note">' + esc(metaParts.join(' · ')) + '</span>' : '';
      return '<tr>' +
        '<td><b>' + esc(t.title) + '</b>' + sub + '</td>' +
        '<td>' + esc(SRC[t.source] || t.source || '–') + '</td>' +
        '<td class="mono">' + fmt(t.words || 0) + '</td>' +
        '<td>' + quizB + '</td>' +
        '<td class="mono">' + (t.createdAt ? new Date(t.createdAt).toLocaleDateString('pt-BR') : '–') + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="5">Este usuário ainda não cadastrou nem gerou textos próprios.</td></tr>');

  setUserStatsTab('resumo');
}

async function openUserStats(u) {
  const reqId = ++UST_REQ;
  UST_DATA = null;
  UST_TAB = 'resumo';

  $('#ust-title').textContent = u.name;
  $('#ust-badges').innerHTML = userBadgesHtml(u);
  $('#ust-meta').textContent = u.email;
  $('#ust-edit-btn').dataset.uid = String(u.id);
  $('#ust-loading').hidden = false;
  $('#ust-err').hidden = true;
  $('#ust-content').hidden = true;
  $('#usr-stats').showModal();

  try {
    const data = await api('GET', '/api/admin/users/' + u.id + '/stats');
    if (reqId !== UST_REQ || !$('#usr-stats').open) return;
    UST_DATA = data;
    $('#ust-loading').hidden = true;
    $('#ust-content').hidden = false;
    renderUserStats(data);
  } catch (err) {
    if (reqId !== UST_REQ) return;
    $('#ust-loading').hidden = true;
    $('#ust-err').textContent = err.message;
    $('#ust-err').hidden = false;
  }
}

function openUserEdit(u) {
  if (!u) return;
  $('#ue-id').value = u.id;
  $('#ue-name').value = u.name;
  $('#ue-email').value = u.email;
  $('#ue-role').value = u.role;
  $('#ue-role').disabled = USER && u.id === USER.id;
  $('#ue-pass').value = '';
  $('#ue-msg').textContent = '';
  $('#usr-edit').showModal();
}

async function loadUsers() {
  if (!USER || USER.role !== 'admin') return;
  try {
    USERS_LIST = await api('GET', '/api/admin/users');
    renderUsers();
  } catch (e) {
    toast(e.message, { type: 'no' });
  }
}

$('#usr-open-new').onclick = () => {
  const box = $('#usr-create');
  box.hidden = !box.hidden;
  $('#un-msg').textContent = '';
  if (!box.hidden) $('#un-name').focus();
};
$('#usr-close-new').onclick = () => { $('#usr-create').hidden = true; };
$('#un-gen').onclick = () => { $('#un-pass').value = genPassword(); };
$('#usr-search').oninput = renderUsers;

$('#usr-new-form').onsubmit = async e => {
  e.preventDefault();
  if (USR_BUSY) return;
  USR_BUSY = true;
  const msg = $('#un-msg'), btn = $('#un-submit');
  btn.disabled = true;
  msg.textContent = '';
  try {
    await api('POST', '/api/admin/users', {
      name: $('#un-name').value,
      email: $('#un-email').value,
      password: $('#un-pass').value,
      role: $('#un-role').value
    });
    $('#usr-new-form').reset();
    $('#usr-create').hidden = true;
    await loadUsers();
    toast('Usuário cadastrado com sucesso.', { type: 'ok' });
  } catch (err) {
    msg.textContent = err.message;
    msg.className = 'fb no';
  } finally {
    USR_BUSY = false;
    btn.disabled = false;
    renderUsers();
  }
};

$('#usr-table').onclick = async e => {
  const b = e.target.closest('button[data-uact]');
  if (!b) return;
  const id = +(b.dataset.uid || b.parentElement.dataset.uid);
  const act = b.dataset.uact;
  const u = USERS_LIST.find(x => x.id === id);
  if (!u) return;

  if (act === 'stats') {
    openUserStats(u);
    return;
  }
  if (USR_BUSY) return;

  if (act === 'edit') {
    openUserEdit(u);
    return;
  }
  if (act === 'toggle') {
    USR_BUSY = true;
    USR_DEL = null;
    renderUsers();
    try {
      await api('PATCH', '/api/admin/users/' + id, { active: !u.active });
      await loadUsers();
      toast(u.active ? 'Usuário desativado.' : 'Usuário reativado.', { type: 'ok' });
    } catch (err) {
      toast(err.message, { type: 'no' });
    } finally {
      USR_BUSY = false;
      renderUsers();
    }
    return;
  }
  if (act === 'del') {
    if (USR_DEL !== id) { USR_DEL = id; return renderUsers(); }
    USR_BUSY = true;
    USR_DEL = null;
    renderUsers();
    try {
      await api('DELETE', '/api/admin/users/' + id);
      await loadUsers();
      toast('Usuário excluído.', { type: 'ok' });
    } catch (err) {
      toast(err.message, { type: 'no' });
    } finally {
      USR_BUSY = false;
      renderUsers();
    }
  }
};

$('#ue-cancel').onclick = () => $('#usr-edit').close();
$('#usr-edit').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };

$('#ust-tabs').onclick = e => {
  const b = e.target.closest('button[data-utab]');
  if (b) setUserStatsTab(b.dataset.utab);
};
$('#ust-filter').onchange = renderUserStatsResults;
$('#ust-close').onclick = () => $('#usr-stats').close();
$('#usr-stats').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };
$('#ust-edit-btn').onclick = () => {
  const id = +$('#ust-edit-btn').dataset.uid;
  const u = (UST_DATA && UST_DATA.user && UST_DATA.user.id === id) ? UST_DATA.user : USERS_LIST.find(x => x.id === id);
  if (!u) return;
  $('#usr-stats').close();
  openUserEdit(u);
};
$('#usr-edit-form').onsubmit = async e => {
  e.preventDefault();
  const id = +$('#ue-id').value;
  const btn = $('#ue-submit'), msg = $('#ue-msg');
  btn.disabled = true;
  msg.textContent = '';
  try {
    const payload = {
      name: $('#ue-name').value,
      email: $('#ue-email').value
    };
    if (!$('#ue-role').disabled) payload.role = $('#ue-role').value;
    if ($('#ue-pass').value) payload.password = $('#ue-pass').value;
    const r = await api('PATCH', '/api/admin/users/' + id, payload);
    $('#usr-edit').close();
    if (USER && r.user && r.user.id === USER.id) applyUser(r.user);
    await loadUsers();
    toast('Usuário atualizado.', { type: 'ok' });
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
};

$('#open-pw').onclick = () => {
  $('#pw-form').reset();
  $('#pw-msg').textContent = '';
  $('#pw-modal').showModal();
  $('#pw-cur').focus();
};
$('#pw-cancel').onclick = () => $('#pw-modal').close();
$('#pw-modal').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };
$('#pw-form').onsubmit = async e => {
  e.preventDefault();
  const msg = $('#pw-msg'), btn = $('#pw-submit');
  msg.textContent = '';
  if ($('#pw-new').value !== $('#pw-conf').value) {
    msg.textContent = 'A confirmação da nova senha não confere.';
    return;
  }
  btn.disabled = true;
  try {
    const r = await api('POST', '/api/me/password', {
      senhaAtual: $('#pw-cur').value,
      novaSenha: $('#pw-new').value
    });
    if (r.token) AUTH.set(r.token);
    $('#pw-modal').close();
    toast('Senha alterada com sucesso.', { type: 'ok' });
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
};

/* ---------- inicialização ---------- */
async function start() {
  $('#boot-err').hidden = true;
  try {
    [AI, results] = await Promise.all([
      api('GET', '/api/status'), api('GET', '/api/resultados'), loadTexts(),
      loadBooks().catch(e => { if (e.auth) throw e; }) // sem os livros, o resto do app segue funcionando
    ]);
  } catch (e) {
    if (e.auth) return;
    const b = $('#boot-err');
    b.textContent = 'Não foi possível carregar seus dados. Verifique a conexão e recarregue a página.';
    b.hidden = false;
  }
  document.body.classList.remove('locked');
  fillSelects();
  bindRange('gd-ppm');
  bindRange('rs-ppm');
  applyTargets();
  route();
  hideSplash();
  ntSync();
}

$('#lg-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#lg-btn'), msg = $('#lg-msg');
  btn.disabled = true;
  btn.innerHTML = IC.spin + 'Entrando…';
  msg.textContent = '';
  try {
    const r = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: $('#lg-email').value, senha: $('#lg-pass').value })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      msg.textContent = d.error || 'Erro ' + r.status + ' no servidor.';
      $('#lg-pass').select();
      return;
    }
    AUTH.set(d.token || '');
    $('#lg-pass').value = '';
    if (d.user) applyUser(d.user);
    showSplash();
    await start();
  } catch (err) {
    hideSplash();
    msg.textContent = 'O servidor não respondeu.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Entrar';
  }
};

$('#logout').onclick = () => { ntForget(); logout(''); };

/* ---------- aplicativo instalável (PWA) ---------- */
const PWA = { prompt: null, reload: false, checked: 0 };
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  PWA.prompt = e;
  $('#pwa-install').hidden = false;
});
window.addEventListener('appinstalled', () => {
  PWA.prompt = null;
  $('#pwa-install').hidden = true;
  toast('Sacada instalado. Abra pelo ícone do aplicativo.', { type: 'ok' });
});
if (IS_IOS && !STANDALONE) $('#pwa-install').hidden = false;
$('#pwa-install').onclick = async () => {
  if (!PWA.prompt) { openDrawer(false); $('#pwa-ios').showModal(); return; }
  const p = PWA.prompt;
  PWA.prompt = null; // o navegador só aceita usar o convite uma vez
  $('#pwa-install').hidden = true;
  p.prompt();
};

function offerUpdate(worker) {
  toast('Há uma versão nova do Sacada.', {
    actionLabel: 'Atualizar', sticky: true,
    onAction: () => { PWA.reload = true; worker.postMessage('atualizar'); }
  });
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (PWA.reload) location.reload(); });
  navigator.serviceWorker.register('/sw.js').then(reg => {
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w); });
    });
    // o app instalado pode ficar dias aberto: procura versão nova ao voltar para ele, no máximo a cada hora
    PWA.checked = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - PWA.checked < 36e5) return;
      PWA.checked = Date.now();
      reg.update().catch(() => {});
    });
  }).catch(() => {});
}

/* ---------- lembretes por notificação ---------- */
const ntPrefs = () => (USER && USER.prefs && USER.prefs.notif) || {};
const ntAnyOn = n => !!((n.leitura && n.leitura.on) || (n.treino && n.treino.on));
const ntTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
function ntSupport() {
  if (IS_IOS && !STANDALONE) return 'No iPhone e no iPad, instale o app primeiro (menu, Instalar app) e ative os lembretes por ele.';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'Este navegador não recebe notificações, ou o site não está em HTTPS.';
  if (Notification.permission === 'denied') return 'As notificações do Sacada estão bloqueadas. Libere nas configurações do navegador ou do aparelho e volte aqui.';
  return '';
}
async function ntSub() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
const ntB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* Inscreve este aparelho (a permissão já precisa estar concedida). */
async function ntSubscribe() {
  const { publicKey } = await api('GET', '/api/push');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // inscrição feita com outra chave do servidor não serve mais
  if (sub && sub.options.applicationServerKey && ntB64(sub.options.applicationServerKey) !== publicKey) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  await api('POST', '/api/push/aparelho', sub.toJSON());
  store.set('push_off', false);
  return sub;
}

/* Ao abrir: renova a inscrição de quem já autorizou e, no app instalado, faz o convite uma única vez. */
async function ntSync() {
  if (!USER || ntSupport()) return;
  const n = ntPrefs();
  if (Notification.permission === 'granted') {
    if (!ntAnyOn(n) || store.get('push_off', false)) return;
    try {
      await ntSubscribe();
      if (n.tz !== ntTz()) queuePrefsSync({ notif: { tz: ntTz() } });
    } catch (e) { /* tenta de novo na próxima abertura */ }
  } else if (STANDALONE && !store.get('push_ask', false)) {
    store.set('push_ask', true);
    toast('Quer receber lembretes de leitura e treino?', { actionLabel: 'Ativar', sticky: true, onAction: () => ntOpen(true) });
  }
}

/* Ao sair da conta, este aparelho deixa de receber os lembretes dela. */
async function ntForget() {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, authHeaders());
  try {
    const sub = await ntSub();
    if (sub) await fetch('/api/push/aparelho', { method: 'DELETE', headers, body: JSON.stringify({ endpoint: sub.endpoint }) });
  } catch (e) {}
}

async function ntState() {
  const why = ntSupport();
  let on = false;
  try { on = !why && Notification.permission === 'granted' && !store.get('push_off', false) && !!(await ntSub()); } catch (e) {}
  $('#nt-state').textContent = why || (on ? 'Este aparelho está recebendo notificações.' : 'Ao salvar, o navegador vai pedir sua autorização para este aparelho.');
  $('#nt-test').hidden = $('#nt-off').hidden = !on;
}
function ntOpen(suggest) {
  const n = ntPrefs();
  $('#nt-leitura').checked = suggest === true || !!(n.leitura && n.leitura.on);
  $('#nt-treino').checked = suggest === true || !!(n.treino && n.treino.on);
  $('#nt-leitura-t').value = (n.leitura && n.leitura.time) || '21:00';
  $('#nt-treino-t').value = (n.treino && n.treino.time) || '19:00';
  $('#nt-msg').textContent = '';
  openDrawer(false);
  ntState();
  $('#notif').showModal();
}
$('#open-notif').onclick = () => ntOpen();
$('#nt-cancel').onclick = () => $('#notif').close();
$('#nt-form').onsubmit = async e => {
  e.preventDefault();
  const btn = $('#nt-save'), msg = $('#nt-msg');
  if (btn.disabled) return;
  const notif = {
    tz: ntTz(),
    leitura: { on: $('#nt-leitura').checked, time: $('#nt-leitura-t').value },
    treino: { on: $('#nt-treino').checked, time: $('#nt-treino-t').value }
  };
  btn.disabled = true;
  msg.textContent = '';
  try {
    if (ntAnyOn(notif)) {
      const why = ntSupport();
      if (why) throw new Error(why);
      // precisa ser a primeira espera: o navegador só mostra o pedido logo após o toque
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error(perm === 'denied' ? ntSupport() : 'Para receber os lembretes, toque em Salvar de novo e permita as notificações.');
      try { await ntSubscribe(); }
      catch (err) {
        if (err.auth) return;
        throw err instanceof DOMException ? new Error('O navegador não conseguiu ativar as notificações neste aparelho. Verifique a conexão e tente de novo.') : err;
      }
    }
    const r = await api('PATCH', '/api/me/prefs', { notif });
    if (USER) USER.prefs = r.prefs;
    $('#notif').close();
    toast(ntAnyOn(notif) ? 'Lembretes salvos.' : 'Lembretes desligados.', { type: 'ok' });
  } catch (err) {
    msg.textContent = err.message;
    ntState();
  } finally { btn.disabled = false; }
};
$('#nt-test').onclick = async () => {
  $('#nt-msg').textContent = '';
  $('#nt-test').disabled = true;
  try {
    const sub = await ntSubscribe();
    await api('POST', '/api/push/teste', { endpoint: sub.endpoint });
    $('#nt-state').textContent = 'Teste enviado. A notificação deve chegar em alguns segundos.';
  } catch (err) { $('#nt-msg').textContent = err.message; }
  finally { $('#nt-test').disabled = false; }
};
$('#nt-off').onclick = async () => {
  $('#nt-msg').textContent = '';
  try {
    const sub = await ntSub();
    if (sub) {
      await api('DELETE', '/api/push/aparelho', { endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    store.set('push_off', true);
  } catch (err) { $('#nt-msg').textContent = err.message; }
  ntState();
};
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && typeof e.data.ir === 'string' && !$('dialog[open]')) location.hash = e.data.ir || '#inicio';
  });
}

const syncOnline = () => { $('#off-bar').hidden = navigator.onLine; };
window.addEventListener('offline', syncOnline);
window.addEventListener('online', () => {
  syncOnline();
  if (!$('#sp-fail').hidden) boot();
});
syncOnline();

let booting = false;
async function boot() {
  if (booting) return;
  clearTimeout(SP.retry);
  booting = true;
  try {
    if (!AUTH.get()) return logout('');
    const res = await checkAuth();
    if (res.ok) await start();
    else logout('Sessão expirada. Entre de novo.');
  } catch (e) {
    failSplash();
    // o aviso "online" do navegador nem sempre chega: continua tentando em silêncio
    clearTimeout(SP.retry);
    SP.retry = setTimeout(boot, 5000);
  } finally { booting = false; }
}
$('#sp-retry').onclick = () => { showSplash(); boot(); };
boot();
