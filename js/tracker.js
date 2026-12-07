// Release Progression & R&D Matrix (data/roadmap.json) and the Systems Atlas (data/systems.json).
//
// Two numbers are always kept apart:
//   BUILT    — derived from what Claude's reports say exists (item.state), never typed in.
//   VERIFIED — your own checkbox per item, stored in localStorage (S.verify).

import { esc, md, icon, stamp, pct, nowIso, ago } from './core/util.js';
import { S, commit } from './core/store.js';
import { D, decisionById } from './core/data.js';
import { chip, epiChip, pageHead, decisionRefs } from './core/components.js';
import { pathLink } from './core/gh.js';
import { agentName, candidateRecordHref, getWorkspace, latestQa, qaEvidenceReference,
  qaReportUrl, taskLabel, taskTitle } from './views/workspace.js';

const STATE_LABEL = { built: 'Built', partial: 'Partly built', 'not-started': 'Not started', blocked: 'Blocked', deferred: 'Deferred' };
const STATE_CLS = { built: 'pass', partial: 'amber', 'not-started': 'pending', blocked: 'fail', deferred: 'historical' };
const MS_CLS = { done: 'done', active: 'live', next: 'amber', planned: 'pending' };
const MS_LABEL = { done: 'Done', active: 'Active', next: 'Next', planned: 'Planned' };
const G1D5_SHA = '370c438c19c3c40674e6ee1ffa4afe11e37e1d50';
const G1D5_HANDOFF_SHA = '0cf4c63d5271b993c8373902c7bf3b9866271d0d';
const G1D5_BRANCH = 'auto/g1d5-gait-bank-lash-20261206';
const G1D5_ENGINEERING_RESULT = 'Claudius (engineering report): 789 passed, 0 failed';
const GIT_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function gitSnapshotStatus(generatedAt, now = Date.now()) {
  const timestamp = Date.parse(generatedAt || '');
  if (!Number.isFinite(timestamp)) return { stale: true, ageMs: null };
  const ageMs = Math.max(0, now - timestamp);
  return { stale: ageMs > GIT_STALE_AFTER_MS, ageMs };
}

function weight(state) {
  const w = D.roadmap.stateWeights || {};
  return state in w ? w[state] : state === 'built' ? 1 : state === 'partial' ? 0.5 : 0;
}

/** Readiness for a list of items: deferred items are excluded from the denominator. */
export function readiness(items) {
  const counted = items.filter((i) => weight(i.state) !== null);
  const n = counted.length || 1;
  const built = counted.reduce((s, i) => s + weight(i.state), 0) / n;
  const verified = counted.filter((i) => S.verify[i.id]).length / n;
  return {
    built, verified, total: counted.length,
    blocked: items.filter((i) => i.state === 'blocked').length,
    deferred: items.filter((i) => i.state === 'deferred').length,
    notStarted: items.filter((i) => i.state === 'not-started').length
  };
}

function meter(label, v, cls) {
  return `<div class="meter"><div class="lab"><span>${label}</span><span>${pct(v)}</span></div><div class="bar"><i class="${cls}" style="width:${v * 100}%"></i></div></div>`;
}

function readout(r, label) {
  return `<div class="readout" aria-live="polite"><span class="dim">${esc(label)} ▸</span> BUILT <b>${pct(r.built)}</b><span class="sep">·</span>VERIFIED BY YOU <b>${pct(r.verified)}</b><span class="sep">·</span>BLOCKED <b>${r.blocked}</b><span class="sep">·</span>DEFERRED <b>${r.deferred}</b><span class="sep">·</span>ITEMS <b>${r.total}</b></div>`;
}

function buildChips(ids = []) {
  return ids.map((id) => D.buildById[id] ? `<button class="chip" style="cursor:pointer;background:none" data-act="open-build" data-id="${esc(id)}">${esc(D.short[id])}</button>` : '').join('');
}

function milestone(ms) {
  const r = readiness(ms.items);
  const deps = (ms.depends || []).map((d) => chip('after ' + d)).join('');
  const dec = ms.decision ? ms.decision.split(/,\s*/).map((id) => { const d = decisionById(id); return d ? `<span class="chip" title="${esc(d.t)}">${esc(id)}</span>` : chip(id); }).join('') : '';
  return `<article class="specimen-plate ms ${ms.status}">
    <div class="ms-id">${esc(ms.id)}</div>
    <div>
      <div class="row"><h3 class="grow">${esc(ms.name)}</h3>${chip(MS_LABEL[ms.status] || ms.status, MS_CLS[ms.status])}${dec}${deps}</div>
      ${ms.playtest ? `<p class="small muted" style="margin-top:6px">${icon('eye')} ${md(ms.playtest)}</p>` : ''}
      <div class="ms-items">${ms.items.map((it) => {
        const v = S.verify[it.id];
        return `<div class="it">
          <span class="statedot ${it.state}" title="${esc(STATE_LABEL[it.state])}"></span>
          <div><div class="small">${esc(it.t)}</div>
            <div class="row" style="margin-top:4px">${chip(STATE_LABEL[it.state], STATE_CLS[it.state])}${buildChips(it.builds)}${it.note ? `<span class="tiny dim">${md(it.note)}</span>` : ''}</div></div>
          <label class="check" title="${v ? 'Verified by you ' + esc(stamp(v.at)) : 'Tick only after you have checked it in play'}"><input type="checkbox" data-verify="${esc(it.id)}" ${v ? 'checked' : ''} ${it.state === 'not-started' || it.state === 'deferred' ? 'disabled' : ''}> verified</label>
        </div>`;
      }).join('')}</div>
    </div>
    <div class="stack-sm">
      ${meter('Built (Claude-reported)', r.built, 'h')}
      ${meter('Verified by you', r.verified, 'p')}
      <div class="tiny dim">${r.total} items · ${r.notStarted} not started${r.blocked ? ` · ${r.blocked} blocked` : ''}${r.deferred ? ` · ${r.deferred} deferred` : ''}</div>
      ${ms.builds?.length ? `<div class="row" style="gap:5px">${buildChips(ms.builds.slice(-4))}${ms.builds.length > 4 ? `<span class="tiny dim">+${ms.builds.length - 4}</span>` : ''}</div>` : ''}
    </div>
  </article>`;
}

function progressTabs(mode) {
  return `<div class="tabs" aria-label="Development tracker view">
    <button class="${mode === 'release' ? 'on' : ''}" data-act="ui" data-k="progressMode" data-v="release">Release progression</button>
    <button class="${mode === 'mycogenesis' ? 'on' : ''}" data-act="ui" data-k="progressMode" data-v="mycogenesis">Project MycoGenesis</button>
  </div>`;
}

function mycoGenesisView() {
  const track = D.roadmap.tracks.find((item) => item.id === 'genesis');
  if (!track) return '<div class="empty">The director-recorded Genesis stages are unavailable.</div>';
  const stages = track.milestones;
  const stage = stages.find((item) => item.id === S.ui.mycoStage) ||
    stages.find((item) => item.id === 'G1') || stages[0];
  const tasks = getWorkspace()?.tasks || [];
  const candidate = tasks.find((task) => task.candidate === G1D5_SHA);
  const candidateMilestone = {
    id: 'G1D.5',
    t: 'Functional Anatomy · pinned candidate handoff',
    state: candidate ? candidate.state : 'awaiting-response',
    builds: []
  };
  const items = stage.id === 'G1' ? [...stage.items, candidateMilestone] : stage.items;
  const selectedId = items.some((item) => item.id === S.ui.mycoMilestone)
    ? S.ui.mycoMilestone : stage.id === 'G1' ? 'G1D.5' : items[0]?.id;
  const selected = items.find((item) => item.id === selectedId);
  const sourceScope = stage.id === 'G1'
    ? stage.items.find((item) => item.id === 'G1.5') : null;
  const readinessSummary = readiness(stage.items);
  const snapshot = gitSnapshotStatus(D.git.generatedAt);
  const snapshotRef = (D.git.refs || []).find((ref) =>
    ref.branch === G1D5_BRANCH || (ref.sha && G1D5_SHA.startsWith(ref.sha)));
  const decisionIds = (stage.decision || '').split(/,\s*/).filter(Boolean);
  const isCandidateMilestone = selected?.id === 'G1D.5';

  const stagesMarkup = stages.map((item) => `<button type="button"
    class="myco-stage ${item.id === stage.id ? 'on' : ''}" data-act="myco-stage"
    data-stage="${esc(item.id)}" aria-pressed="${item.id === stage.id}">
    <span>${esc(item.id)}</span><small>${esc(MS_LABEL[item.status] || item.status)}</small>
  </button>`).join('');
  const timelineMarkup = items.map((item) => {
    const active = item.id === selectedId;
    const status = item.id === 'G1D.5'
      ? candidate ? taskLabel(candidate.state) : 'Registration pending'
      : STATE_LABEL[item.state] || item.state;
    return `<button type="button" class="myco-milestone ${active ? 'on' : ''}"
      data-act="myco-milestone" data-milestone="${esc(item.id)}" aria-pressed="${active}">
      <span>${esc(item.id)}</span><small>${esc(item.t)}</small><em>${esc(status)}</em>
    </button>`;
  }).join('');

  const decisionMarkup = decisionIds.length
    ? decisionIds.map((id) => {
      const decision = decisionById(id);
      return decision
        ? `<a class="chip" href="#decisions" title="${esc(decision.t)}">${esc(id)}</a>`
        : chip(id);
    }).join('')
    : '<span class="dim">No linked roadmap decisions</span>';
  const candidateMarkup = isCandidateMilestone ? (() => {
    const qa = candidate ? latestQa(candidate) : null;
    const reportUrl = candidate && qa ? qaReportUrl(candidate, qa) : null;
    const branch = candidate?.branch || G1D5_BRANCH;
    const handoffSha = candidate?.handoffSha || G1D5_HANDOFF_SHA;
    const branchState = candidate?.branchState || 'local-only';
    const engineeringResult = candidate?.engineeringResult || G1D5_ENGINEERING_RESULT;
    const qaStatus = qa
      ? `${taskLabel(qa.outcome)} · ${agentName(qa.attributedTo)}`
      : candidate?.state === 'awaiting-response' ? 'Awaiting independent QA' : 'Not recorded';
    const evidence = candidate?.evidence?.length
      ? candidate.evidence.map((ref) => `<li>${esc(ref)}</li>`).join('')
      : `<li>docs/handoff.md@${G1D5_HANDOFF_SHA}</li><li>${esc(engineeringResult)}</li>`;
    const linkedBuilds = sourceScope?.builds?.length ? buildChips(sourceScope.builds) : '';
    const hasCuratedBuild = D.builds.some((build) =>
      build.sha && G1D5_SHA.startsWith(build.sha));
    const handoffEvidence = candidate?.source || `docs/handoff.md@${handoffSha}`;
    return `<section class="specimen-plate myco-detail">
      <div class="row"><div><div class="eyebrow res">Pinned handoff milestone</div>
        <h2>${esc(candidate ? taskTitle(candidate) : 'G1D.5 Functional Anatomy')}</h2></div>
        ${chip(candidate ? taskLabel(candidate.state) : 'Registration pending',
          candidate?.state === 'needs-disposition' ? 'amber' : 'pending')}
      </div>
      <p class="myco-scope"><b>Director-recorded stage:</b> ${esc(stage.id)} · ${esc(stage.name)}
        (${esc(MS_LABEL[stage.status] || stage.status)}). This stage is governed by the director’s roadmap; a commit or automated test result does not advance it.</p>
      <p class="myco-scope"><b>Director-recorded scope (G1.5):</b> ${esc(sourceScope?.t || selected.t)}</p>
      ${candidate?.scope ? `<p class="myco-scope"><b>Candidate scope:</b> ${esc(candidate.scope)}</p>` : ''}
      <dl class="hub-references">
        <dt>Candidate SHA</dt><dd><code>${G1D5_SHA}</code></dd>
        <dt>Handoff SHA</dt><dd><code>${handoffSha}</code></dd>
        <dt>Handoff reference</dt><dd>${esc(handoffEvidence)}</dd>
        <dt>UnderGrowth branch</dt><dd><code>${esc(branch)}</code> · ${esc(branchState === 'local-only' ? 'Local only' : branchState)}</dd>
        <dt>Engineering result</dt><dd>${esc(engineeringResult)}</dd>
        <dt>Independent QA</dt><dd>${esc(qaStatus)}${qa ? ` · ${qaEvidenceReference(candidate, qa)}` : ''}</dd>
        <dt>Director playtest</dt><dd>${candidate?.playtest ? esc(candidate.playtest) : 'Pending'}</dd>
        <dt>G1 roadmap decisions</dt><dd>${decisionMarkup}</dd>
        <dt>G1D.5 authorization</dt><dd>Unconfirmed · no confirmed registry authorization recorded</dd>
      </dl>
      <div class="myco-evidence-grid">
        <section><h3>Linked builds</h3>${linkedBuilds || '<p class="dim">No linked build records for this milestone.</p>'}
          ${hasCuratedBuild ? '' : '<p class="tiny dim">The candidate SHA has no curated build-ledger entry yet.</p>'}</section>
        <section><h3>Handoff evidence</h3><ul>${evidence}</ul>
          ${qa ? `<p>QA report: ${reportUrl ? qaEvidenceReference(candidate, qa) : 'Report URL needed'}</p>` : '<p class="dim">No independent QA report is recorded for this candidate.</p>'}</section>
      </div>
      <section class="myco-blockers"><h3>Open blockers and next action</h3><ul>
        ${candidate ? '' : '<li>Candidate registration is not yet present in this workspace; verify Claudius’s registration before independent QA.</li>'}
        ${!qa ? '<li>Independent Codex QA is pending.</li>' : ''}
        ${qa?.outcome === 'fix-first' ? '<li>Independent QA requires fixes before playtest.</li>' : ''}
        ${qa?.outcome === 'inconclusive' ? '<li>Independent QA was inconclusive; resolve the recorded questions.</li>' : ''}
        ${candidate?.state === 'needs-disposition' ? '<li>Director disposition is required.</li>' : ''}
        <li>Director playtest is pending.</li><li>G1D.5 authorization remains unconfirmed.</li>
      </ul></section>
      ${candidate ? `<div class="row myco-record-links">
        <a class="btn pri" href="${esc(candidateRecordHref(candidate, 'hub-desk'))}">Open this candidate in Director’s Desk</a>
        <a class="btn" href="${esc(candidateRecordHref(candidate, 'hub-tasks'))}">Open in Tasks</a>
      </div>` : `<p role="status">No candidate record link is available until the exact SHA is registered.</p>`}
    </section>`;
  })() : `<section class="specimen-plate myco-detail">
    <div class="eyebrow res">${esc(stage.id)} · ${esc(MS_LABEL[stage.status] || stage.status)}</div>
    <h2>${esc(selected?.t || stage.name)}</h2>
    ${selected?.note ? `<p>${md(selected.note)}</p>` : ''}
    ${stage.playtest ? `<p class="small muted">${icon('eye')} ${md(stage.playtest)}</p>` : ''}
    ${selected?.builds?.length ? `<div class="row">${buildChips(selected.builds)}</div>` : '<p class="dim">No linked builds are recorded for this milestone item.</p>'}
    <p class="myco-scope"><b>Director stage progress:</b> ${esc(stage.id)} remains ${esc(MS_LABEL[stage.status] || stage.status)} in the roadmap. Its recorded items, not commit or automated-test counts, determine progress.</p>
  </section>`;

  return `<div class="stack">
    ${pageHead('Progress', 'Development Tracker · Project MycoGenesis',
      'Select a director-recorded stage and milestone. Engineering results, independent QA, director playtest and authorization remain separate records.') }
    ${progressTabs('mycogenesis')}
    <section class="specimen-plate plate-corner myco-tracker-head">
      <div class="row"><div><div class="eyebrow res">Project MycoGenesis</div>
        <h2>${esc(stage.id)} · ${esc(stage.name)}</h2></div>
        ${chip(MS_LABEL[stage.status] || stage.status, MS_CLS[stage.status])}
      </div>
      <p>${md(stage.note || '')}</p>
      <div class="myco-stage-readout">${readout(readinessSummary, 'DIRECTOR-RECORDED ' + stage.id)}</div>
      <nav class="myco-stage-timeline" aria-label="Select development stage">${stagesMarkup}</nav>
    </section>
    <nav class="myco-milestone-timeline" aria-label="Select milestone within ${esc(stage.id)}">${timelineMarkup}</nav>
    ${candidateMarkup}
    <section class="specimen-plate myco-snapshot" aria-label="Git snapshot status">
      <h2>Git snapshot</h2>
      <p><b>${D.git.generatedAt ? esc(stamp(D.git.generatedAt)) : 'Timestamp unavailable'}</b>
        · ${snapshot.stale ? 'Stale snapshot (older than 24 hours or undated)' : `Updated ${esc(ago(D.git.generatedAt))}`}</p>
      <p>${snapshotRef ? 'Candidate branch is present in the snapshot.' :
        `No ${esc(G1D5_BRANCH)} reference is present in this snapshot; handoff reports it as local-only.`}</p>
      ${snapshot.stale ? '<p role="status">Refresh the Git snapshot before relying on its branch inventory.</p>' : ''}
    </section>
  </div>`;
}

export const views = {
  tracker() {
    const mode = S.ui.progressMode || 'release';
    if (mode === 'mycogenesis') return mycoGenesisView();
    const tracks = D.roadmap.tracks || [];
    const track = tracks.find((t) => t.id === S.ui.track) || tracks[0];
    if (!track) return '<div class="empty">data/roadmap.json has no tracks.</div>';
    const f = S.ui.msF;
    const shown = track.milestones.filter((m) => f === 'all' || m.status === f);
    const all = track.milestones.flatMap((m) => m.items);
    const r = readiness(all);
    const gate = D.roadmap.gate || { criteria: [] };
    const gv = gate.criteria.filter((c) => S.verify['gate-' + c[0]]).length;
    return `<div class="stack">
      ${pageHead('Progress', 'Release progression & R&D matrix', 'What Claude reports as built is measured separately from what you have verified in play. Completion is computed from item states in <code>data/roadmap.json</code> — never typed in.')}
      ${progressTabs('release')}
      <div class="specimen-plate plate-corner living-breath">
        <div class="row"><div class="tabs">${tracks.map((t) => `<button class="${t.id === track.id ? 'on' : ''}" data-act="ui" data-k="track" data-v="${t.id}">${esc(t.name)}</button>`).join('')}</div><span class="grow"></span>${epiChip(track.epi)}${track.decision ? chip(track.decision) : ''}</div>
        <p class="small muted" style="margin-top:10px">${md(track.note || '')}</p>
        <div style="margin-top:12px">${readout(r, track.name.toUpperCase())}</div>
        <div class="grid g2" style="margin-top:12px">${meter('Built (Claude-reported)', r.built, 'h')}${meter('Verified by you', r.verified, 'p')}</div>
      </div>
      <div class="tabs">${['all', 'done', 'active', 'next', 'planned'].map((k) => `<button class="${f === k ? 'on' : ''}" data-act="ui" data-k="msF" data-v="${k}">${k === 'all' ? 'All milestones' : MS_LABEL[k]}</button>`).join('')}</div>
      ${shown.map(milestone).join('') || '<div class="empty">No milestones with that status.</div>'}

      <div class="specimen-plate"><div class="row"><h3 class="grow">Core Mechanics Quality Gate</h3>${chip('D-413', 'approved')}<span class="readout">VERIFIED BY YOU <b>${gv}</b> / ${gate.criteria.length}</span></div>
        <p class="small muted" style="margin-top:6px">${md(gate._doc || '')} <b>Verified</b> needs technical evidence <i>and</i> your gameplay judgement.</p>
        <div class="gate-grid" style="margin-top:12px">${gate.criteria.map(([n, t, st, stage]) => {
          const cls = st === 'Not implemented' ? 'pending' : st.startsWith('Implemented') ? 'claude' : 'amber';
          const v = S.verify['gate-' + n];
          return `<div class="gate-cell"><div class="row top"><span class="no">${n}</span><span class="small grow">${esc(t)}</span></div>
            <div class="row" style="margin-top:8px">${chip(st, cls)}${chip('stage ' + stage)}<span class="grow"></span><label class="check"><input type="checkbox" data-verify="gate-${n}" ${v ? 'checked' : ''}> verified</label></div></div>`;
        }).join('')}</div></div>
    </div>`;
  },

  systems() {
    const layers = [['adventure', 'Adventure'], ['laboratory', 'Laboratory'], ['shared', 'Shared engine'], ['tooling', 'Tooling']];
    const SCLS = { operational: 'pass', prototype: 'claude', frozen: 'historical', direction: 'open', 'not-started': 'pending' };
    const sf = S.ui.sysF || 'all';
    return `<div class="stack">
      ${pageHead('Progress', 'Systems atlas', 'Every game system in the Godot project: what exists in code today, where it lives, which decisions govern it, and its main risk. Paths open on GitHub at the newest pushed branch.')}
      <div class="tabs">${[['all', 'All']].concat(Object.keys(SCLS).map((k) => [k, k.replace('-', ' ')])).map(([k, l]) => `<button class="${sf === k ? 'on' : ''}" data-act="ui" data-k="sysF" data-v="${k}">${esc(l)} · ${D.systems.filter((s) => k === 'all' || s.status === k).length}</button>`).join('')}</div>
      ${layers.map(([k, label]) => {
        const list = D.systems.filter((s) => s.layer === k && (sf === 'all' || s.status === sf));
        if (!list.length) return '';
        return `<section><div class="section-title"><h3>${label}</h3><span class="tiny dim">${list.length} systems</span></div><div class="grid g2">${list.map((s) => `
          <article class="specimen-plate tight">
            <div class="row"><h4 class="grow">${esc(s.name)}</h4>${chip(s.status.replace('-', ' '), SCLS[s.status])}${epiChip(s.epi)}</div>
            <p class="small muted" style="margin-top:6px">${md(s.summary)}</p>
            ${s.paths?.length ? `<div class="gitline" style="margin-top:8px">${s.paths.map(pathLink).join('<span class="dim">·</span>')}</div>` : ''}
            <div class="row" style="margin-top:8px">${s.since && D.buildById[s.since] ? `<span class="tiny dim">since</span>${buildChips([s.since])}` : ''}${(s.gate || []).map((g) => chip('gate ' + g)).join('')}</div>
            ${s.risk ? `<div class="ev" style="margin-bottom:0">${md(s.risk)}</div>` : ''}
            <details style="margin-top:6px"><summary class="tiny">Governing decisions (${s.decisions.length})</summary>${decisionRefs(s.decisions)}</details>
          </article>`).join('')}</div></section>`;
      }).join('')}
    </div>`;
  }
};

export const actions = {
  'myco-stage'(button) {
    const track = D.roadmap.tracks.find((item) => item.id === 'genesis');
    const stage = track?.milestones.find((item) => item.id === button.dataset.stage);
    if (!stage) return;
    commit((state) => {
      state.ui.mycoStage = stage.id;
      state.ui.mycoMilestone = stage.id === 'G1' ? 'G1D.5' : stage.items[0]?.id;
    });
  },
  'myco-milestone'(button) {
    commit((state) => { state.ui.mycoMilestone = button.dataset.milestone; });
  }
};
export const changes = {
  verify(el) { commit((s) => { if (el.checked) s.verify[el.dataset.verify] = { at: nowIso() }; else delete s.verify[el.dataset.verify]; }); }
};
