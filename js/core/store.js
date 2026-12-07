// Everything YOU decide lives here, in localStorage — never in the data files.
// Data files describe what Claude, GPT and the registry recorded; this store holds your marks.

const KEY = 'mq-playtest-command-center-v2';
const LEGACY_KEY = 'mq-playtest-command-center-v1';

export const blank = () => ({
  v: 2,
  active: null,          // build id; null = follow builds.json "current"
  view: 'overview',
  res: {},               // { buildId: { testId: { status, note, at } } }
  log: [],               // playtest log entries
  issues: [],            // your observations
  issueMeta: {},         // status overrides for seeded observations
  dec: {},               // { decisionId: { col, at } } board moves
  customDec: [],
  itemVal: {},           // { changeId: { status: validated|rejected|unvalidated, at } }
  gptNote: {},           // { changeId: text }
  buildNote: {},         // { buildId: { gpt: text, director: text } }
  verdict: {},           // { buildId: { value, at } }
  verify: {},            // { roadmapItemId | 'gate-N': { at } }
  handoffDone: {},
  cmp: { a: null, b: null },
  ui: { testD: 'all', testS: 'all', testQ: '', obsTab: 'all', logB: 'all', epi: 'all', branchF: 'curated', track: 'genesis', msF: 'all', ledgerEra: 'all', ckPendingOnly: false, logType: 'all', logQ: '', sysF: 'all', progressMode: 'release', mycoStage: 'G1', mycoMilestone: 'G1D.5' },
  repo: null             // optional override { owner, name }
});

function migrate(d) {
  if (!d || typeof d !== 'object') return blank();
  const s = Object.assign(blank(), d);
  s.ui = Object.assign(blank().ui, d.ui || {});
  if (d.v === 1) {
    // v1 was the single-file command center: same field names, different build ids.
    s.buildNote = {};
    Object.entries(d.buildGpt || {}).forEach(([b, t]) => { s.buildNote[b] = { gpt: t }; });
    s.active = null;
  }
  s.v = 2;
  return s;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY);
    return raw ? migrate(JSON.parse(raw)) : blank();
  } catch { return blank(); }
}

export const S = load();
let listeners = [];
export const onChange = (fn) => listeners.push(fn);

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); return true; }
  catch { return false; }
}
/** Mutate, persist, notify. */
export function commit(mutator, { render = true } = {}) {
  mutator(S);
  save();
  if (render) listeners.forEach((fn) => fn());
}

export function replaceAll(obj) {
  const next = migrate(obj);
  Object.keys(S).forEach((k) => delete S[k]);
  Object.assign(S, next);
  save();
  listeners.forEach((fn) => fn());
}

export const getRes = (b, t) => (S.res[b] && S.res[b][t]) || { status: 'pending', note: '', at: null };
export function setRes(b, t, patch) {
  S.res[b] = S.res[b] || {};
  S.res[b][t] = Object.assign(getRes(b, t), patch);
}
