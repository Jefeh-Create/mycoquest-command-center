// Shell: loads data, renders navigation and header, routes views, and wires every interaction.

import { esc, icon, stamp, ago, copyText, toast, nowIso, day, localDay } from './core/util.js';
import { S, commit, onChange, setRes, save } from './core/store.js';
import { D, loadAll, reloadGit, activeBuild, decisions, issues, onGitHub } from './core/data.js';
import { counts } from './core/components.js';
import * as now from './views/now.js';
import * as git from './views/git.js';
import * as orient from './views/orient.js';
import * as domains from './views/domains.js';
import * as record from './views/record.js';
import * as tracker from './tracker.js';
import * as hub from './views/workspace.js';

// Hosted copy (e.g. GitHub Pages): no local server, so hide the controls that need one.
const PUBLIC = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const HUB = Boolean(document.querySelector('meta[name="mycohub-local"]'));
if (PUBLIC) document.documentElement.classList.add('public');
if (HUB) {
  document.documentElement.classList.add('mycohub');
  const brand = document.querySelector('.brand');
  brand.href = '#hub-home';
  brand.setAttribute('aria-label', 'MycoHub by CreatEXP, Command Center');
  brand.querySelector('.brand-txt').innerHTML = '<b>MycoHub</b><small>CreatEXP · MycoQuest.UnderGrowth</small>';
  document.querySelector('.footer').textContent = 'MycoHub by CreatEXP · UnderGrowth workspace';
}

const VIEWS = { ...orient.views, ...now.views, ...git.views, ...tracker.views, ...domains.views, ...record.views,
  ...(HUB ? hub.views : {}) };
const ACTIONS = { ...now.actions, ...git.actions, ...tracker.actions, ...record.actions, ...hub.actions };
const FORMS = { ...now.forms, ...record.forms };

const ARCHIVE_NAV = [
  ['I', 'Orient', [['studio', 'Studio & identity', 'mushroom'], ['pillars', 'Research pillars', 'pillar'], ['timeline', 'The chronicle', 'timeline']]],
  ['II', 'This build', [['overview', 'Command center', 'gauge'], ['build', 'Build dossier', 'dossier'], ['checklist', 'Director checklist', 'checklist'], ['tests', 'Tests & expected', 'flask'], ['regression', 'Regression checks', 'regression'], ['observations', 'Observations', 'obs']]],
  ['III', 'Builds & Git', [['ledger', 'Build ledger', 'lineage'], ['branches', 'Branch map', 'branch'], ['compare', 'Compare builds', 'compare']]],
  ['IV', 'Progress', [['tracker', 'Development Tracker', 'ledger'], ['systems', 'Systems atlas', 'atlas']]],
  ['V', 'Domains', [['d-anatomy', 'Fungal anatomy', 'anatomy'], ['d-morphology', 'Morphology', 'morphology'], ['d-locomotion', 'Locomotion', 'locomotion'], ['d-combat', 'Combat', 'combat'], ['d-editor', 'Editor behaviour', 'editor'], ['d-save', 'Save integrity', 'save']]],
  ['VI', 'Record', [['log', 'Playtest log', 'log'], ['decisions', 'Decision board', 'board'], ['openq', 'Open questions', 'question'], ['handoffs', 'Handoffs', 'handoff']]],
  ['VII', 'Workspace', [['data', 'Data & export', 'data']]]
];
const HUB_NAV = [
  ['', 'Director’s Command Center', [['hub-home', 'Command Center', 'gauge'], ['hub-directives', 'Directives', 'handoff'],
    ['hub-tasks', 'Tasks & evidence', 'checklist'], ['hub-desk', 'Director’s Desk', 'board']]],
  ['', 'Agent offices', hub.offices.map(([id, name]) => ['office-' + id, name, 'dossier'])]
];
const ARCHIVE_ENTRY = ['', 'Development archive', [['overview', 'MycoQuest Development Archive', 'atlas']]];
const inHubOffice = (view) => HUB && (view.startsWith('hub-') || view.startsWith('office-'));
const NAV = HUB ? [...HUB_NAV, ...ARCHIVE_NAV] : ARCHIVE_NAV;
const TITLES = Object.fromEntries(NAV.flatMap((g) => g[2].map(([id, label]) => [id, label])));
if (HUB) TITLES.overview = 'MycoQuest Development Archive';

/* ------------------------------------------------------------------ rendering */
function badges() {
  const b = activeBuild();
  const ck = counts(b.id, (t) => t.ck && t.ck[b.id] != null);
  return {
    checklist: [ck.pending, ck.pending > 0],
    decisions: [decisions().filter((d) => d.col === 'awaiting').length, true],
    branches: [D.builds.filter((x) => x.git && !onGitHub(x)).length, false],
    observations: [issues().filter((i) => i.status === 'open').length, false]
  };
}

function renderNav() {
  const bd = badges();
  const groups = !HUB ? NAV : inHubOffice(S.view) ? [...HUB_NAV, ARCHIVE_ENTRY] :
    [['', 'MycoHub', [['hub-home', 'Director’s Command Center', 'gauge']]], ...ARCHIVE_NAV];
  document.getElementById('nav').innerHTML = `<div class="specimen-plate side-plate plate-corner">${groups.map(([num, label, items]) => `<div class="grp">${num ? `<i>${num}</i>` : ''}${esc(label)}</div>${items.map(([id, l, ic]) => `<a href="#${id}" class="${S.view === id ? 'on' : ''}"${S.view === id ? ' aria-current="page"' : ''}>${icon(ic)}${esc(HUB && id === 'overview' ? TITLES.overview : l)}${bd[id] ? `<span class="n ${bd[id][1] && bd[id][0] ? 'hot' : ''}">${bd[id][0]}</span>` : ''}</a>`).join('')}`).join('')}</div>`;
}

function renderHeader() {
  const sel = document.getElementById('buildSel');
  if (HUB) {
    const currentOffice = inHubOffice(S.view);
    sel.closest('.field-inline').hidden = currentOffice;
    document.getElementById('syncStrip').innerHTML = currentOffice
      ? '<span>UnderGrowth · Director’s workspace</span><a href="#overview">Development archive →</a>'
      : `<span>UnderGrowth · MycoQuest Development Archive</span><a href="#hub-home">Director’s Command Center →</a>
        ${D.git.generatedAt ? `<span>Git snapshot <b>${esc(stamp(D.git.generatedAt))}</b></span>` : ''}`;
    if (currentOffice) return;
  }
  const cur = activeBuild();
  const mark = (b) => (b.lifecycle === 'in-progress' ? '● ' : b.lifecycle.startsWith('awaiting') ? '◐ ' : '');
  sel.innerHTML = D.meta.eras.slice().reverse().map((era) => {
    const list = D.builds.filter((b) => b.era === era.id).slice().reverse();
    return list.length ? `<optgroup label="${esc(era.name)}">${list.map((b) => `<option value="${b.id}" ${b.id === cur.id ? 'selected' : ''}>${mark(b)}${esc(b.name)}${onGitHub(b) ? '' : ' · local'}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const g = D.git;
  if (HUB) return;
  const refs = g.refs || [];
  const pushed = refs.filter((r) => r.state === 'pushed').length;
  const local = refs.filter((r) => r.state === 'local-only').length;
  const building = D.builds.find((b) => b.lifecycle === 'in-progress');
  document.getElementById('syncStrip').innerHTML = `
    <span><span class="dot ${g.generatedAt ? '' : 'warn'}"></span>${g.generatedAt ? `${PUBLIC ? 'Updated' : 'Git synced'} <b>${esc(ago(g.generatedAt))}</b>` : '<b>Git not synced</b> — run Open Command Center.cmd'}</span>
    ${PUBLIC
      ? `<button class="btn sm ghost" data-act="sync-git" title="Get the newest update published from Jefeh's PC (also checks by itself every 2 minutes)">${icon('loop')} Refresh</button>`
      : `<button class="btn sm ghost" data-act="sync-git" title="Re-read the game repository and update the public site (needs tools/serve.py)">${icon('loop')} Sync Git</button>`}
    ${refs.length ? `<span><b>${pushed}</b> branches on GitHub · <b>${local}</b> only on this PC</span>` : ''}
    ${building ? `<span>Being built: <a href="#build" data-act="open-build" data-id="${esc(building.id)}">${esc(building.name)}</a></span>` : ''}
    <span class="grow"></span><span>Today ${esc(day(localDay()))}</span>`;
}

let lastView = null;
function render(keepScroll = true) {
  if (!VIEWS[S.view]) S.view = 'overview';
  const y = window.scrollY;
  renderNav(); renderHeader();
  const main = document.getElementById('main');
  let html;
  try { html = VIEWS[S.view](); }
  catch (e) { console.error(e); html = `<div class="banner">${icon('warn')}<div>This view failed to render: ${esc(e.message)}. Check the data files for a typo.</div></div>`; }
  main.innerHTML = `<div class="${lastView !== S.view ? 'page-turn' : ''}">${html}</div>`;
  document.title = `${TITLES[S.view] || 'Command center'} · ${HUB ? 'MycoHub by CreatEXP' : 'MycoQuest Playtest Command Center'}`;
  if (lastView !== S.view) { window.scrollTo(0, 0); lastView = S.view; } else if (keepScroll) window.scrollTo(0, y);
  if (S.view === 'tracker' && S.ui.progressMode === 'mycogenesis') {
    const rail = main.querySelector('.myco-milestone-timeline');
    const selected = rail?.querySelector('.myco-milestone.on');
    if (rail && selected) {
      const railRect = rail.getBoundingClientRect();
      const selectedRect = selected.getBoundingClientRect();
      rail.scrollLeft += selectedRect.left - railRect.left - (rail.clientWidth - selected.clientWidth) / 2;
    }
  }
}
onChange(() => render(true));

function closeNav() {
  document.getElementById('nav')?.classList.remove('open');
  document.getElementById('navToggle')?.setAttribute('aria-expanded', 'false');
}

function go(view, focusId) {
  closeNav();
  S.view = view; save();
  if (location.hash.slice(1) !== view) history.pushState(null, '', `#${view}`);
  render(false);
  if (focusId) requestAnimationFrame(() => { const el = document.getElementById(`t-${focusId}`); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.style.boxShadow = '0 0 0 2px var(--amber-500)'; setTimeout(() => (el.style.boxShadow = ''), 1600); } });
}
window.addEventListener('popstate', () => { const v = location.hash.slice(1); closeNav(); if (VIEWS[v]) { S.view = v; render(false); } });
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS[v] && v !== S.view) go(v); });

/* ------------------------------------------------------------------ events */
const COMMON = {
  'open-build'(el, e) { e.preventDefault(); commit((s) => { s.active = el.dataset.id; }, { render: false }); go('build'); },
  'set-build'(el, e) { e.preventDefault(); commit((s) => { s.active = el.dataset.id; }); toast(`Active build: ${D.buildById[el.dataset.id]?.name}`); },
  'goto-test'(el, e) { e.preventDefault(); go(el.dataset.v, el.dataset.id); },
  ui(el) { commit((s) => { s.ui[el.dataset.k] = el.dataset.v; }); },
  async copy(el) { toast((await copyText(el.dataset.v)) ? 'Copied' : 'Copy failed'); },
  async 'sync-git'(el) {
    if (el.disabled) return;
    if (PUBLIC) return refreshPublic(false);
    document.querySelectorAll('[data-act="sync-git"]').forEach((b) => { b.disabled = true; });
    toast('Syncing git…', 6000);
    try {
      const r = await fetch('/__sync', { method: 'POST', cache: 'no-store' });
      let j = null;
      try { j = await r.json(); } catch { /* not our server */ }
      if (!j) toast('This server cannot sync. Start the site with Open Command Center.cmd or python tools/serve.py.', 5000);
      else if (!j.ok) toast(`Sync failed: ${j.message}`, 5000);
      else { await reloadGit(); toast(j.message || 'Git refreshed', 3000); }
    } catch (e) {
      toast(`Could not sync (${e.message}). Use python tools/serve.py, or run tools/sync_git.py by hand.`, 5000);
    }
    render(true);
  }
};

document.addEventListener('click', (e) => {
  if (e.target.closest('#navToggle')) {
    const nav = document.getElementById('nav'), open = nav.classList.toggle('open');
    document.getElementById('navToggle').setAttribute('aria-expanded', String(open));
    return;
  }
  if (e.target.closest('#nav a')) closeNav();
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = COMMON[el.dataset.act] || ACTIONS[el.dataset.act];
  if (fn) fn(el, e);
});
document.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('g[data-act]');
  if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); COMMON[el.dataset.act]?.(el, e); }
});

document.addEventListener('change', (e) => {
  const t = e.target, ds = t.dataset;
  if (ds.hubTask !== undefined) return hub.selectTask(t.value, () => render(true));
  if (t.id === 'buildSel') return commit((s) => { s.active = t.value; });
  if (t.id === 'imp' && t.files?.[0]) return record.importFile(t.files[0]);
  if (saveText(t)) return toast('Saved');
  if (ds.verdict !== undefined) {
    const b = ds.verdict;
    if (!t.value) return commit((s) => { delete s.verdict[b]; });
    if (confirm(`Record YOUR verdict on ${D.buildById[b]?.name}: “${t.value}”?\n\nThis marks the build as director-decided in this workspace.`)) return commit((s) => { s.verdict[b] = { value: t.value, at: nowIso() }; });
    return render(true);
  }
  if (ds.uiCheck) return commit((s) => { s.ui[ds.uiCheck] = t.checked; });
  if (ds.ui) return commit((s) => { s.ui[ds.ui] = t.value; });
  if (ds.cmp) return commit((s) => { s.cmp[ds.cmp] = t.value; });
  if (ds.hd) return commit((s) => { s.handoffDone[ds.hd] = t.checked; });
  if (ds.verify) return tracker.changes.verify(t);
  if (ds.move && t.value) {
    const col = t.value, id = ds.move;
    if (col === 'confirmed' && !confirm(`Confirm ${id} as YOUR decision?\n\nThis records you as the one who approved it.`)) return render(true);
    commit((s) => { s.dec[id] = { col, at: nowIso() }; });
    return toast(`${id} → ${col}`);
  }
});

/** Persist a note-style textarea without re-rendering (so focus and caret are never disturbed). */
function saveText(t) {
  const ds = t.dataset;
  if (ds.note) { const [b, id] = ds.note.split('|'); commit(() => setRes(b, id, { note: t.value }), { render: false }); return true; }
  if (ds.gptitem) { commit((s) => { s.gptNote[ds.gptitem] = t.value; }, { render: false }); return true; }
  if (ds.buildnote) { const [b, k] = ds.buildnote.split('|'); commit((s) => { s.buildNote[b] = { ...(s.buildNote[b] || {}), [k]: t.value }; }, { render: false }); return true; }
  return false;
}
const textTimers = new Map();
let liveTimer;
document.addEventListener('input', (e) => {
  const t = e.target;
  const ds = t.dataset;
  const textKey = ds.note || ds.gptitem || ds.buildnote;
  if (textKey) {
    // Debounced save while typing; the `change` event on blur still saves immediately.
    clearTimeout(textTimers.get(textKey));
    textTimers.set(textKey, setTimeout(() => { textTimers.delete(textKey); saveText(t); }, 500));
    return;
  }
  if (!ds.uiLive) return;
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    const pos = t.selectionStart;
    commit((s) => { s.ui[ds.uiLive] = t.value; });
    const n = document.querySelector(`[data-ui-live="${ds.uiLive}"]`);
    if (n) { n.focus(); if (typeof pos === 'number') { try { n.setSelectionRange(pos, pos); } catch { /* input type has no selection */ } } }
  }, 220);
});

document.addEventListener('submit', (e) => {
  if (HUB && e.target.matches('form[data-hub-form]')) {
    e.preventDefault();
    return hub.submit(e.target, () => render(true));
  }
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const fn = FORMS[f.dataset.form];
  if (fn) { fn(Object.fromEntries(new FormData(f))); }
});

/* ------------------------------------------------------------------ palette (/ or Ctrl+K) */
let palIndex = [], palSel = 0;
function buildIndex() {
  const ix = [];
  NAV.forEach((g) => g[2].forEach(([id]) => ix.push({ k: 'view', t: TITLES[id], go: () => go(id) })));
  D.builds.slice().reverse().forEach((b) => ix.push({ k: 'build', t: `${b.name} · ${b.branch}`, s: b.summary, go: () => { commit((s) => { s.active = b.id; }, { render: false }); go('build'); } }));
  // Reset the Tests filters first, so the target card can never be hidden by an active filter.
  D.tests.forEach((t) => ix.push({ k: 'test', t: `${t.id} · ${t.t}`, s: t.exp, go: () => { commit((s) => { s.ui.testD = 'all'; s.ui.testS = 'all'; s.ui.testQ = ''; }, { render: false }); go('tests', t.id); } }));
  D.domainOrder.forEach((k) => { const d = D.domains[k]; if (d) ix.push({ k: 'domain', t: d.name, s: d.intro, go: () => go(`d-${k}`) }); });
  (D.roadmap.tracks || []).forEach((tr) => (tr.milestones || []).forEach((m) => ix.push({ k: 'milestone', t: `${m.id} · ${m.name}`, s: `${tr.name} ${m.playtest || ''}`, go: () => { commit((s) => { s.ui.track = tr.id; s.ui.msF = 'all'; }, { render: false }); go('tracker'); } })));
  D.timeline.forEach((e) => ix.push({ k: 'chronicle', t: e.t, s: `${e.d} ${e.b || ''}`, go: () => go('timeline') }));
  decisions().forEach((d) => ix.push({ k: 'decision', t: `${d.id} · ${d.t}`, go: () => go('decisions') }));
  D.systems.forEach((s) => ix.push({ k: 'system', t: s.name, s: s.summary, go: () => go('systems') }));
  issues().forEach((i) => ix.push({ k: 'observe', t: i.t, s: i.detail, go: () => go('observations') }));
  return ix;
}
let palReturn = null;
function openPalette() {
  palReturn = document.activeElement;
  palIndex = buildIndex(); palSel = 0;
  document.getElementById('palBack').classList.add('open');
  const inp = document.getElementById('palInput'); inp.value = ''; drawPalette(''); inp.focus();
}
function closePalette(restoreFocus = true) {
  document.getElementById('palBack').classList.remove('open');
  if (restoreFocus && palReturn && palReturn.isConnected) palReturn.focus({ preventScroll: true });
  else if (!restoreFocus) document.getElementById('main')?.focus({ preventScroll: true });
  palReturn = null;
}
const scrollActive = () => document.querySelector('#palList li.on')?.scrollIntoView({ block: 'nearest' });
let palHits = [];
function drawPalette(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  palHits = (terms.length ? palIndex.filter((i) => terms.every((w) => (i.t + ' ' + (i.s || '') + ' ' + i.k).toLowerCase().includes(w))) : palIndex.filter((i) => i.k === 'view' || i.k === 'build')).slice(0, 40);
  palSel = Math.min(palSel, Math.max(0, palHits.length - 1));
  document.getElementById('palList').innerHTML = palHits.map((h, i) => `<li class="${i === palSel ? 'on' : ''}" data-i="${i}" role="option" aria-selected="${i === palSel}"><span class="k">${esc(h.k)}</span><span class="tx">${esc(h.t)}</span></li>`).join('') || '<li><span class="tx dim">No matches</span></li>';
}
function choose(i) { const h = palHits[i]; if (h) { closePalette(false); h.go(); } }

document.addEventListener('keydown', (e) => {
  const open = document.getElementById('palBack').classList.contains('open');
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (!open && ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); openPalette(); return; }
  if (!open) { if (e.key === 'Escape') closeNav(); return; }
  if (e.key === 'Escape') closePalette();
  else if (e.key === 'ArrowDown') { e.preventDefault(); palSel = Math.min(palSel + 1, palHits.length - 1); drawPalette(document.getElementById('palInput').value); scrollActive(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palSel = Math.max(palSel - 1, 0); drawPalette(document.getElementById('palInput').value); scrollActive(); }
  else if (e.key === 'Enter') { e.preventDefault(); choose(palSel); }
});

/* ------------------------------------------------------------------ boot */
/* Hosted copy: re-download the newest published data (Jefeh's PC publishes it). */
let lastPublished = null;
async function refreshPublic(quiet) {
  document.querySelectorAll('[data-act="sync-git"]').forEach((b) => { b.disabled = true; });
  if (!quiet) toast('Checking for updates…', 4000);
  try {
    await loadAll();
    if (D.errors.length) throw new Error(D.errors[0]);
    const at = D.git.generatedAt;
    const changed = at !== lastPublished;
    lastPublished = at;
    if (!quiet) toast(at ? `Up to date. Last update from Jefeh's PC: ${ago(at)}.` : 'Up to date.', 4000);
    if (changed || !quiet) render(true);
  } catch (e) {
    if (!quiet) toast(`Could not refresh (${e.message}). Try again in a minute.`, 5000);
  }
  document.querySelectorAll('[data-act="sync-git"]').forEach((b) => { b.disabled = false; });
}

async function boot() {
  await Promise.all([loadAll(), ...(HUB ? [hub.load()] : [])]);
  if (D.errors.length) {
    document.getElementById('main').innerHTML = `<div class="banner">${icon('warn')}<div><b>Some data files could not be loaded.</b><br>${D.errors.map(esc).join('<br>')}<br><br>Open the site with <b>Open Command Center.cmd</b> (it serves the folder locally). Browsers block reading data files from a double-clicked HTML page.</div></div>`;
    return;
  }
  if (S.active && !D.buildById[S.active]) S.active = null;
  const hash = location.hash.slice(1);
  const v = HUB ? ({workspace: 'hub-home', tasks: 'hub-tasks', desk: 'hub-desk'}[hash] ||
    hash || (location.pathname === '/index.html' ? 'overview' : 'hub-home')) : hash;
  if (VIEWS[v]) S.view = v;
  document.getElementById('searchBtn').addEventListener('click', openPalette);
  document.getElementById('palInput').addEventListener('input', (e) => { palSel = 0; drawPalette(e.target.value); });
  document.getElementById('palList').addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) choose(+li.dataset.i); });
  document.getElementById('palBack').addEventListener('click', (e) => { if (e.target.id === 'palBack') closePalette(); });
  document.getElementById('palClose').addEventListener('click', () => closePalette());
  render(false);
  if (PUBLIC) {
    lastPublished = D.git.generatedAt;
    setInterval(() => { if (!document.hidden) refreshPublic(true); }, 2 * 60 * 1000);  // follow along live
  }
}
boot();
