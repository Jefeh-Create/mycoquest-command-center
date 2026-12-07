import { copyText, esc, stamp, toast, webSvg } from '../core/util.js';
import { D } from '../core/data.js';

export const offices = [
  ['claude', 'Claude Code', 'Implementation', 'Build slices, benchmarks and handoffs.'],
  ['codex', 'Codex', 'Independent review', 'Review a pinned change and record findings.'],
  ['gemini', 'Gemini', 'Research', 'Gather sources and propose experiments.'],
  ['copilot', 'GitHub Copilot', 'Engineering support', 'Prepare bounded implementation assignments.'],
  ['gpt', 'GPT', 'Design & critique', 'Draft directives and review design trade-offs.']
];

let workspace;
let token;
let loadError;
let selectedTaskId;

const base = '/api/workspaces/undergrowth';
const selectedTaskKey = 'mycohub.undergrowth.selected-task';
const legacyG1D4Sha = '230d0a572e098f58c711957ed6ab01076eedf07d';
const g1d5Sha = '370c438c19c3c40674e6ee1ffa4afe11e37e1d50';
const label = (value) => ({
  'awaiting-approval': 'Awaiting approval',
  'awaiting-response': 'Awaiting independent QA',
  'needs-disposition': 'Needs director disposition',
  'fix-first': 'Fix before playtest',
  'permission-required': 'Human permission required',
  'sent': 'Handoff recorded',
  'pass': 'Pass',
  'accepted': 'Accepted',
  'revision-requested': 'Revision requested',
  'rejected': 'Rejected',
  'approved-awaiting-dispatch': 'Approved · awaiting dispatch',
  'needs-approval': 'Revision needs approval',
  'manually-dispatched': 'Manually dispatched · awaiting Claudius acknowledgement',
  'acknowledged': 'Acknowledged by Claudius',
  'dispatch-failed': 'Dispatch failed'
}[value] || value.replaceAll('-', ' '));
export const agentName = (id) => offices.find(([key]) => key === id)?.[1] || id;
export const taskTitle = (task) => task.candidate === legacyG1D4Sha
  ? 'G1D.4 · historical MycoHub label: G1D.5'
  : task.candidate === g1d5Sha ? 'G1D.5 Functional Anatomy' : task.title;
export const taskLabel = (value) => label(value);
export const latestQa = (task) => task.history.filter((event) => event.kind === 'qa').at(-1);

export function qaReportUrl(task, qa) {
  const reference = qa?.evidence || qa?.source;
  if (qa?.kind !== 'qa' || qa.candidate !== task.candidate
      || !Number.isInteger(qa.revision) || typeof reference !== 'string') return null;
  try {
    const url = new URL(reference);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const reportCandidate = ['candidate', 'candidateSha', 'sha', 'commit']
      .map((key) => url.searchParams.get(key)).find(Boolean);
    const reportRevision = url.searchParams.get('qaRevision');
    if ((reportCandidate && reportCandidate !== task.candidate)
        || (reportRevision && reportRevision !== String(qa.revision))) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function qaEvidenceReference(task, qa) {
  const reference = qa?.evidence || qa?.source || 'Not recorded';
  const url = qaReportUrl(task, qa);
  return url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"
        data-qa-candidate="${esc(qa.candidate)}" data-qa-revision="${qa.revision}">${esc(reference)}</a>`
    : esc(reference);
}

export const candidateRecordHref = (task, view = 'hub-desk') =>
  `?candidate=${encodeURIComponent(task.id)}#${view}`;

function directiveWorkflow(id) {
  return workspace.directiveWorkflows?.find((item) => item.id === id);
}

function currentDirectiveRevision(workflow) {
  return workflow?.revisions.find((item) => item.revision === workflow.currentRevision);
}

function evidenceList(references) {
  if (!references?.length) return '<span class="dim">No evidence references recorded.</span>';
  return `<ul class="hub-directive-evidence">${references.map((reference) => {
    try {
      const url = new URL(reference);
      if (['http:', 'https:'].includes(url.protocol)) {
        return `<li><a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(reference)}</a></li>`;
      }
    } catch { /* Non-URL references remain readable text. */ }
    return `<li>${esc(reference)}</li>`;
  }).join('')}</ul>`;
}

function directiveApprovalForm(id, revision) {
  return `<form data-hub-form="approve-directive" class="hub-action-form">
    <input type="hidden" name="directiveId" value="${id}">
    <input type="hidden" name="revision" value="${revision}">
    <button class="btn pri" type="submit">Approve directive</button>
  </form>`;
}

function directiveDispatchForm(id, revision) {
  return `<form data-hub-form="dispatch-directive" class="hub-action-form">
    <input type="hidden" name="directiveId" value="${id}">
    <input type="hidden" name="revision" value="${revision}">
    <button class="btn" type="submit">Record manual dispatch</button>
  </form>`;
}

function directiveEditForm(entry, revision) {
  return `<details class="hub-revision-editor"><summary>Create a new directive revision</summary>
    <p class="dim">The current revision and its approval remain in history. This revision needs fresh approval.</p>
    <form data-hub-form="edit-directive" class="hub-form">
      <input type="hidden" name="directiveId" value="${entry.id}">
      <input type="hidden" name="revision" value="${revision.revision}">
      <label>Recipient<select name="agent" required>
        ${offices.map(([id, name]) => `<option value="${id}"${revision.agent === id ? ' selected' : ''}>${name}</option>`).join('')}
      </select></label>
      <label>Directive title<input name="title" required maxlength="160" value="${esc(revision.title)}"></label>
      <label>Scope<textarea name="scope" required maxlength="4000" rows="3">${esc(revision.scope)}</textarea></label>
      <label>Candidate SHA (if applicable)<input name="candidateSha" maxlength="40" pattern="[a-f0-9]{40}" value="${esc(revision.candidate_sha || '')}"></label>
      <label>Evidence references<textarea name="evidence" maxlength="3000" rows="3">${esc((revision.evidence || []).join('\n'))}</textarea></label>
      <label>Directive instructions<textarea name="body" required maxlength="12000" rows="7">${esc(revision.body)}</textarea></label>
      <label>Source<input name="source" maxlength="500" value="${esc(revision.source || '')}"></label>
      <button class="btn pri" type="submit">Save new revision</button>
    </form>
  </details>`;
}

function candidateQaSummary(task) {
  const qa = latestQa(task);
  if (!qa) return task.state === 'awaiting-response' ? 'Awaiting independent QA' : 'No QA recorded';
  return `${label(qa.outcome)} · ${agentName(qa.attributedTo)} · ${stamp(qa.recorded)} · ${qaEvidenceReference(task, qa)}`;
}

function directiveHistory(entry, workflow, revision) {
  const history = workflow.revisions.map((item) => ({
    recorded: item.recorded, markup: `<li><strong>Revision ${item.revision} filed</strong>
      · ${esc(item.actor === 'director' ? 'Director' : item.actor)} · ${esc(stamp(item.recorded))}</li>`
  }));
  for (const event of workflow.events) {
    const actor = event.actor === 'director' ? 'Director' : event.actor === 'claude' ? 'Claudius' : agentName(event.actor);
    let text;
    if (event.kind === 'approved') text = `Approved by ${actor} · revision ${event.revision}`;
    else if (event.kind === 'manual-dispatch') text =
      `Manually dispatched by ${actor} · revision ${event.revision} · dispatch ID ${event.dispatch_id} · awaiting Claudius acknowledgement`;
    else if (event.kind === 'acknowledged') text = `Acknowledged by ${actor} · revision ${event.revision}`;
    else if (event.kind === 'engineering-handoff') {
      const task = workspace.tasks.find((candidate) => candidate.id === event.candidate_id);
      text = `Claudius handoff · ${task?.candidate || event.detail} · awaiting independent QA`;
    } else text = `Dispatch failed · ${event.detail}`;
    history.push({recorded: event.recorded, markup: `<li><strong>${esc(text)}</strong>
      · ${esc(stamp(event.recorded))}</li>`});
  }
  for (const receipt of workflow.legacyDispatches || []) {
    history.push({recorded: receipt.recorded, markup: `<li><strong>Legacy manual dispatch record</strong>
      · ${esc(stamp(receipt.recorded))} · ${esc(receipt.source || receipt.body)}</li>`});
  }
  const baseCandidate = workspace.tasks.find((task) => task.candidate === revision.candidate_sha);
  if (baseCandidate) {
    history.push({recorded: '', markup: `<li><strong>Bug-containing candidate</strong>
      · <a href="${esc(candidateRecordHref(baseCandidate))}">${esc(taskTitle(baseCandidate))}</a>
      · <code>${esc(baseCandidate.candidate)}</code>
      · Independent QA: ${candidateQaSummary(baseCandidate)}</li>`});
  }
  const linkedCandidates = workspace.tasks.filter((task) =>
    task.directiveId === entry.id && task.directiveRevision === revision.revision);
  for (const candidate of linkedCandidates) {
    history.push({recorded: candidate.history[0]?.recorded || '', markup: `<li><strong>Engineering handoff</strong>
      · Claudius · <a href="${esc(candidateRecordHref(candidate))}">${esc(taskTitle(candidate))}</a>
      · <code>${esc(candidate.candidate)}</code> · Independent QA: ${candidateQaSummary(candidate)}</li>`});
  }
  history.sort((a, b) => (a.recorded || '').localeCompare(b.recorded || ''));
  return `<ol class="hub-directive-history">${history.map((item) => item.markup).join('') || '<li>Draft filed; no approval or dispatch yet.</li>'}</ol>`;
}

function directiveActions(entry, workflow, revision) {
  const controls = [];
  controls.push(`<button class="btn res sm" type="button" data-act="hub-copy-packet" data-id="${entry.id}">Copy directive packet</button>`);
  if (workflow.status === 'draft' || workflow.status === 'needs-approval') {
    controls.push(directiveApprovalForm(entry.id, revision.revision));
  } else if (workflow.status === 'approved-awaiting-dispatch') {
    controls.push(directiveDispatchForm(entry.id, revision.revision));
  }
  return `<div class="row hub-directive-actions">${controls.join('')}
    <span class="tiny dim">Copying the packet does not dispatch it. Approval does not accept or authorize a candidate.</span>
  </div>`;
}

function directiveDetails(entry, expanded = false) {
  const workflow = directiveWorkflow(entry.id);
  const revision = currentDirectiveRevision(workflow);
  if (!workflow || !revision) return '';
  return `<details class="hub-directive-detail"${expanded ? ' open' : ''}>
    <summary><span><strong>${esc(revision.title)}</strong>
      <small>${esc(agentName(revision.agent))} · revision ${revision.revision} · ${esc(label(workflow.status))}</small></span></summary>
    <div class="hub-directive-content">
      <dl class="hub-references">
        <dt>Recipient</dt><dd>${esc(agentName(revision.agent))}</dd>
        <dt>Scope</dt><dd>${esc(revision.scope)}</dd>
        <dt>Candidate SHA</dt><dd>${revision.candidate_sha ? `<code>${esc(revision.candidate_sha)}</code>` : 'Not linked'}</dd>
        <dt>Evidence</dt><dd>${evidenceList(revision.evidence)}</dd>
        <dt>Dispatch mode</dt><dd>Manual packet; no supported UnderGrowth runner intake is available.</dd>
      </dl>
      <h4>Directive instructions</h4><div class="hub-prose">${esc(revision.body)}</div>
      ${revision.source ? `<p class="hub-meta">Source · ${esc(revision.source)}</p>` : ''}
      ${directiveActions(entry, workflow, revision)}
      <h4>Approval, dispatch, engineering handoff, and QA history</h4>
      ${directiveHistory(entry, workflow, revision)}
      ${directiveEditForm(entry, revision)}
    </div>
  </details>`;
}

function directiveHomeCard(entry) {
  const workflow = directiveWorkflow(entry.id);
  const revision = currentDirectiveRevision(workflow);
  if (!workflow || !revision) return '';
  return `<article class="hub-directive-card">
    <div class="row"><strong>${esc(revision.title)}</strong><span class="chip ${workflow.status === 'approved-awaiting-dispatch' ? 'amber' : 'pending'}">${esc(label(workflow.status))}</span></div>
    <p><b>Recipient:</b> ${esc(agentName(revision.agent))}</p>
    <p><b>Scope:</b> ${esc(revision.scope)}</p>
    <p><b>Candidate SHA:</b> ${revision.candidate_sha ? `<code>${esc(revision.candidate_sha)}</code>` : 'Not linked'}</p>
    <div><b>Evidence:</b> ${evidenceList(revision.evidence)}</div>
    <p class="tiny dim">Revision ${revision.revision} · Manual dispatch path · approval does not accept the candidate.</p>
    ${directiveActions(entry, workflow, revision)}
    <a class="small" href="#hub-directives">Open directive detail →</a>
  </article>`;
}

export function getWorkspace() {
  return workspace || null;
}

function queueStatus(task, qa) {
  if (task.state === 'awaiting-response' && !qa) return 'Awaiting independent QA';
  return label(task.state);
}

function rememberTaskSelection(id, updateUrl = false) {
  selectedTaskId = id;
  localStorage.setItem(selectedTaskKey, id);
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set('candidate', id);
    history.replaceState(null, '', url);
  }
}

async function request(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export async function load() {
  try {
    ({ token } = await request('/api/session'));
    workspace = await request(base);
    const requestedTask = new URLSearchParams(location.search).get('candidate');
    const storedTask = localStorage.getItem(selectedTaskKey);
    const preferredTask = [requestedTask, storedTask]
      .find((id) => workspace.tasks.some((task) => task.id === id));
    selectedTaskId = preferredTask || workspace.tasks[0]?.id;
    if (selectedTaskId) localStorage.setItem(selectedTaskKey, selectedTaskId);
    loadError = null;
  } catch (error) {
    loadError = error.message;
  }
}

function page(eyebrow, title, description) {
  return `<div class="pagehead"><div><div class="eyebrow">${eyebrow}</div>
    <h1>${title}</h1><p>${description}</p></div></div>`;
}

function screen(render) {
  return () => loadError
    ? `<div class="banner" role="alert">MycoHub could not load its records. ${esc(loadError)}</div>`
    : workspace ? render() : '<p role="status">Loading MycoHub…</p>';
}

function home() {
  const builds = D.builds || [];
  const current = D.buildById[D.currentId] || builds.at(-1);
  const entries = workspace.correspondence;
  const activeDirectives = entries.filter((entry) => entry.kind === 'directive' &&
    ['draft', 'needs-approval', 'approved-awaiting-dispatch', 'dispatch-failed']
      .includes(directiveWorkflow(entry.id)?.status));
  return `<div class="hub-stack">
    <section class="hero hub-hero">
      ${webSvg()}
      <span class="eyebrow res">CreatEXP · UnderGrowth workspace</span>
      <h1>Director’s Command Center</h1>
      <p class="tag">Discover life. Understand life. Evolve life. Restore the fungal realm.</p>
      <div class="row hub-hero-actions">
        <a class="btn pri" href="#hub-directives">Draft a directive</a>
        <a class="btn" href="#hub-desk">Director’s Desk</a>
        <a class="btn" href="#tracker">Development Tracker</a>
      </div>
    </section>
    <section class="specimen-plate plate-corner hub-plate hub-decision-queue" aria-labelledby="hub-decision-heading">
      <div class="eyebrow res">Director’s Command Center</div><h2 id="hub-decision-heading">Needs your decision</h2>
      <div class="hub-directive-queue"><h3>Directive approvals and dispatch</h3>
        ${activeDirectives.length ? activeDirectives.map(directiveHomeCard).join('') :
          '<p class="dim">No directive approvals or dispatch actions are pending.</p>'}
      </div>
      <h3>Pilot candidate decisions</h3>
      <ul class="hub-rows">${workspace.tasks.map((candidate) => {
        const qa = latestQa(candidate);
        const reportUrl = qaReportUrl(candidate, qa);
        const qaStatus = qa
          ? `Latest QA: ${label(qa.outcome)} · ${agentName(qa.attributedTo)}`
          : candidate.state === 'awaiting-response' ? 'Independent QA pending' : 'Latest QA: Not recorded';
        const status = `${queueStatus(candidate, qa)} · ${qaStatus}`;
        const isG1D5 = candidate.candidate === g1d5Sha;
        const handoffSha = candidate.handoffSha || (isG1D5 ? '0cf4c63d5271b993c8373902c7bf3b9866271d0d' : null);
        const branch = candidate.branch || (isG1D5 ? 'auto/g1d5-gait-bank-lash-20261206' : null);
        const branchState = candidate.branchState || (isG1D5 ? 'local-only' : null);
        const nextAction = candidate.state === 'awaiting-response' ? 'Next: independent Codex QA' :
          candidate.state === 'needs-disposition' ? 'Next: director disposition' :
            candidate.state === 'accepted' ? 'Next: director playtest' :
              candidate.state === 'revision-requested' ? 'Next: revised candidate handoff' :
                candidate.state === 'rejected' ? 'Next: director review' : 'Next: review candidate handoff';
        return `<li><div class="hub-candidate-row">
          <a class="hub-candidate-main" href="${esc(candidateRecordHref(candidate))}"
            data-candidate-link="${esc(candidate.id)}">
            <span><strong>${esc(taskTitle(candidate))}</strong><small>${esc(status)}</small>
              <small class="hub-candidate-details">Candidate SHA <code>${esc(candidate.candidate)}</code>
                ${handoffSha ? ` · Handoff SHA <code>${esc(handoffSha)}</code>` : ''}
                ${branch ? ` · ${esc(branch)} (${esc(branchState === 'local-only' ? 'Local only' : branchState)})` : ''}
                · ${esc(nextAction)}</small></span>
            <span class="hub-office-meta">Open candidate →</span>
          </a>
          ${reportUrl
            ? `<a class="hub-candidate-report" href="${esc(reportUrl)}" target="_blank" rel="noopener noreferrer"
                data-qa-candidate="${esc(qa.candidate)}" data-qa-revision="${qa.revision}">Open QA report ↗</a>`
            : `<span class="hub-candidate-report-needed">${qa ? 'QA report URL needed' : 'No QA report yet'}</span>`}
        </div></li>`;
      }).join('')}</ul>
    </section>
    <section class="specimen-plate plate-corner hub-plate">
        <div class="eyebrow">MycoQuest Development Archive</div><h2>${esc(current?.name || 'Build catalogue')}</h2>
        <div class="hub-meta"><span>${builds.length} build records</span><span>${D.git.generatedAt ? 'Snapshot ' + esc(stamp(D.git.generatedAt)) : 'Snapshot undated'}</span></div>
        <p>Build dossiers, playtest checklists, decision history and Git references.</p>
        <div class="row"><a href="#overview">Open development archive →</a>
          <a href="#branches">Git branches</a><a href="#decisions">Decision register</a></div>
    </section>
    <section class="specimen-plate plate-corner hub-plate">
      <div class="eyebrow res">Agent offices</div><h2>Assignments and returns</h2>
      <ul class="hub-rows">${offices.map(([id, name, role, description]) => {
        const count = entries.filter((entry) => entry.agent === id).length;
        return `<li><a href="#office-${id}"><span><strong>${name}</strong><small>${description}</small></span>
          <span class="hub-office-meta"><span>${role}</span><span>${count} filed</span><span aria-hidden="true">→</span></span></a></li>`;
      }).join('')}</ul>
    </section>
  </div>`;
}

function directiveForm(agent = '') {
  return `<form data-hub-form="directive" class="hub-form">
    ${agent ? `<input type="hidden" name="agent" value="${agent}">` :
      `<label>Recipient<select name="agent" required><option value="">Choose an agent</option>
        ${offices.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>`}
    <label>Directive title<input name="title" required maxlength="160"></label>
    <label>Scope<textarea name="scope" required maxlength="4000" rows="3"></textarea></label>
    <label>Candidate SHA (if applicable)<input name="candidateSha" maxlength="40" pattern="[a-f0-9]{40}"></label>
    <label>Evidence references<textarea name="evidence" maxlength="3000" rows="3"
      placeholder="One reference per line"></textarea></label>
    <label>Directive instructions<textarea name="body" required maxlength="12000" rows="7"></textarea></label>
    <label>Commit, decision ID or evidence reference<input name="source" maxlength="500"></label>
    <button class="btn pri" type="submit">File directive</button>
  </form>`;
}

function returnForm(agent, records) {
  const directives = records.filter((entry) => entry.kind === 'directive');
  return `<form data-hub-form="return" class="hub-form">
    <input type="hidden" name="agent" value="${agent}">
    <label>Return type<select name="kind" required><option value="">Choose a type</option>
      <option value="research">Research</option><option value="review">Review</option>
      <option value="implementation">Implementation report</option></select></label>
    <label>Related directive<select name="parent"><option value="">Independent return</option>
      ${directives.map((entry) => `<option value="${entry.id}">${esc(entry.title)}</option>`).join('')}</select></label>
    <label>Title<input name="title" required maxlength="160"></label>
    <label>Returned text<textarea name="body" required maxlength="12000" rows="7"></textarea></label>
    <label>Source, commit or evidence reference<input name="source" maxlength="500"></label>
    <button class="btn pri" type="submit">File return</button>
  </form>`;
}

function ledger(records) {
  if (!records.length) return '<p class="dim">No correspondence filed.</p>';
  return `<ul class="hub-file-list">${records.map((entry) => entry.kind === 'directive'
    ? `<li>${directiveDetails(entry)}</li>`
    : `<li><details><summary><span><strong>${esc(entry.title)}</strong>
        <small>${esc(agentName(entry.agent))} · ${esc(label(entry.kind))} · ${esc(stamp(entry.recorded))}</small></span></summary>
        ${entry.parent ? `<p class="hub-meta">In reply to ${esc(workspace.correspondence.find((item) => item.id === entry.parent)?.title || 'directive')}</p>` : ''}
        ${entry.source ? `<p class="hub-meta">Evidence · ${esc(entry.source)}</p>` : ''}
        <div class="hub-prose">${esc(entry.body)}</div>
      </details></li>`).join('')}</ul>`;
}

function directives() {
  const records = workspace.correspondence.filter((entry) => entry.kind === 'directive');
  return `<div class="hub-stack">${page('Director’s Command Center', 'Directives', 'Review the exact revision, approve it, then record manual dispatch and acknowledgement.')}
    <div class="hub-spread"><section class="specimen-plate plate-corner hub-plate"><h2>New directive</h2>${directiveForm()}</section>
    <section class="specimen-plate hub-plate"><h2>Filed directives</h2>${ledger(records)}</section></div></div>`;
}

function office(agent) {
  const [, name, role, description] = offices.find(([id]) => id === agent);
  const records = workspace.correspondence.filter((entry) => entry.kind !== 'dispatch' &&
    (entry.kind === 'directive' ? directiveWorkflow(entry.id)?.agent === agent : entry.agent === agent));
  return `<div class="hub-stack">${page(role, name, description)}
    <section class="specimen-plate plate-corner hub-plate"><h2>Correspondence</h2>${ledger(records)}</section>
    <div class="hub-spread"><section class="specimen-plate plate-corner hub-plate"><h2>Draft for ${name}</h2>${directiveForm(agent)}</section>
    <section class="specimen-plate plate-corner hub-plate"><h2>File a return</h2>${returnForm(agent, records)}</section></div></div>`;
}

function candidateSelector(task) {
  if (workspace.tasks.length < 2) return '';
  return `<label class="hub-candidate-select">Pilot candidate<select data-hub-task>
    ${workspace.tasks.map((item) => `<option value="${esc(item.id)}"${item.id === task.id ? ' selected' : ''}>${esc(taskTitle(item))}</option>`).join('')}
  </select></label>`;
}

function candidateRegistrationForm() {
  const approvedRevisions = workspace.directiveWorkflows.flatMap((workflow) =>
    workflow.revisions.filter((revision) => workflow.events.some((event) =>
      event.kind === 'approved' && event.revision === revision.revision))
      .map((revision) => ({workflow, revision})));
  return `<section class="specimen-plate plate-corner hub-plate">
    <h2>Register another pilot candidate</h2>
    <p class="dim">Add a pinned commit and its handoff and evidence references. Existing candidates and histories remain unchanged.</p>
    <form data-hub-form="candidate" class="hub-form">
      <label>Candidate ID<input name="id" required maxlength="80" pattern="[a-z0-9\\-]+" placeholder="g1d5-functional-anatomy"></label>
      <label>Candidate title<input name="title" required maxlength="160" placeholder="G1D.5 functional anatomy"></label>
      <label>Approved directive revision (optional)<select name="approvedDirective">
        <option value="">Independent candidate</option>
        ${approvedRevisions.map(({workflow, revision}) => `<option value="${workflow.id}:${revision.revision}">
          ${esc(revision.title)} · revision ${revision.revision} · ${esc(revision.candidate_sha || 'no original candidate')}</option>`).join('')}
      </select></label>
      <label>Exact candidate commit SHA<input name="candidate" required maxlength="40" pattern="[a-f0-9]{40}"></label>
      <label>Baseline commit SHA<input name="baseline" required maxlength="40" pattern="[a-f0-9]{40}"></label>
      <label>Handoff commit SHA<input name="handoffSha" maxlength="40" pattern="[a-f0-9]{40}"></label>
      <label>Claude handoff reference<input name="source" required maxlength="500" placeholder="docs/handoff.md#G1D.5"></label>
      <label>Evidence references<textarea name="evidence" required maxlength="3000" rows="4" placeholder="One reference per line"></textarea></label>
      <label>Director-recorded scope<textarea name="scope" maxlength="4000" rows="3"></textarea></label>
      <label>UnderGrowth branch<input name="branch" maxlength="200"></label>
      <label>Branch status<select name="branchState"><option value="">Not recorded</option><option value="local-only">Local only</option><option value="remote">Remote</option></select></label>
      <label>Engineering result<textarea name="engineeringResult" maxlength="500" rows="2"></textarea></label>
      <button class="btn pri" type="submit">Register pilot candidate</button>
    </form>
  </section>`;
}

function taskControls(task, desk) {
  const dispositions = ['needs-disposition', 'accepted', 'revision-requested', 'rejected'];
  if (desk && !dispositions.includes(task.state)) return '<p><a href="#hub-tasks">Record handoff and independent QA in Tasks →</a></p>';
  if (!desk && dispositions.includes(task.state)) return '<p><a href="#hub-desk">Open Director’s Desk →</a></p>';
  const qa = latestQa(task);
  const qaPassed = qa?.outcome === 'pass';
  const handoff = ['draft', 'awaiting-approval'].includes(task.state);
  const kind = desk ? 'disposition' : handoff ? 'handoff' : 'qa';
  const title = desk ? (task.state === 'needs-disposition' ? 'Record disposition' : 'Amend disposition') :
    handoff ? 'Record manual handoff' : 'Record independent QA';
  const outcomes = desk ? [...(qaPassed ? [['accepted','Accept']] : []),
    ['revision-requested','Request revision'], ['rejected','Reject']] :
    handoff ? [['sent','Handoff recorded'], ['permission-required','Human permission required']] :
    [['pass','Pass'], ['fix-first','Fix before playtest'], ['inconclusive','Inconclusive']];
  return `<form data-hub-form="task" class="hub-form">
    <input type="hidden" name="kind" value="${kind}">
    <label>Outcome<select name="outcome" required><option value="">Choose outcome</option>
    ${outcomes.map(([id, text]) => `<option value="${id}">${text}</option>`).join('')}</select></label>
    ${desk && !qaPassed ? '<p class="dim">Acceptance requires a passing independent QA result.</p>' : ''}
    <label>${desk ? 'Director rationale' : 'Evidence and limitations'}
    <textarea name="note" required maxlength="4000" rows="5">${esc(desk ? '' : handoff ? task.handoff : '')}</textarea></label>
    ${kind === 'qa' ? `<label>QA evidence reference<input name="evidence" required maxlength="500" value="${esc(task.source)}"></label>` : ''}
    <button class="btn pri" type="submit">${title}</button></form>`;
}

function qaSummary(task) {
  const qa = latestQa(task);
  const reportUrl = qaReportUrl(task, qa);
  return `<section class="hub-qa-summary" aria-label="Latest independent QA">
    <h3>Latest recorded independent QA</h3>
    <dl class="hub-references">
      <dt>Outcome</dt><dd>${qa ? esc(label(qa.outcome)) : 'No QA recorded'}</dd>
      <dt>Reviewer</dt><dd>${qa ? esc(agentName(qa.attributedTo)) : esc(agentName(task.reviewer))} ${qa ? '' : '(designated)'}</dd>
      <dt>QA evidence reference</dt><dd>${qaEvidenceReference(task, qa)}</dd>
      ${qa ? `<dt>QA report</dt><dd>${reportUrl ? 'Linked' : 'Report URL needed'}</dd>` : ''}
      <dt>Exact candidate SHA</dt><dd><code>${esc(task.candidate)}</code></dd>
    </dl>
    ${task.evidence?.length ? `<h4>Candidate handoff evidence</h4><ul>${task.evidence.map((ref) => `<li>${esc(ref)}</li>`).join('')}</ul>` : ''}
    ${qa ? `<p>${esc(qa.note)}</p>` : ''}
  </section>`;
}

function pilot(desk) {
  const task = workspace.tasks.find((item) => item.id === selectedTaskId) || workspace.tasks[0];
  const reviews = workspace.correspondence.filter((entry) => !['directive', 'dispatch'].includes(entry.kind));
  return `<div class="hub-stack">${page('UnderGrowth pilot candidates', desk ? 'Director’s Desk' : 'Tasks',
    desk ? 'Review evidence and record your disposition for the pinned candidate.' : 'Record the handoff and independent QA for this candidate.')}
    ${candidateSelector(task)}
    <div class="hub-spread">
      <section class="specimen-plate plate-corner hub-plate">
        <div class="eyebrow res">${esc(label(task.state))}</div><h2>${esc(taskTitle(task))}</h2>
        <dl class="hub-references"><dt>Candidate</dt><dd><code>${esc(task.candidate)}</code></dd>
        <dt>Baseline</dt><dd><code>${esc(task.baseline)}</code></dd>
        ${task.handoffSha ? `<dt>Handoff SHA</dt><dd><code>${esc(task.handoffSha)}</code></dd>` : ''}
        <dt>Handoff / run receipt</dt><dd><code>${esc(task.source)}</code></dd>
        ${task.branch ? `<dt>Branch</dt><dd><code>${esc(task.branch)}</code></dd>` : ''}
        ${task.branchState ? `<dt>Branch status</dt><dd>${esc(task.branchState === 'local-only' ? 'Local only' : task.branchState)}</dd>` : ''}
        ${task.engineeringResult ? `<dt>Engineering result</dt><dd>${esc(task.engineeringResult)}</dd>` : ''}
        <dt>Engineering / independent QA</dt><dd>${esc(agentName(task.author))} / ${esc(agentName(task.reviewer))}</dd></dl>
        ${desk ? qaSummary(task) : ''}
        <details><summary>Historical review material (not latest QA)</summary><p>${esc(task.review || 'No historical review material recorded.')}</p>
          ${task.reviewDigest ? `<code>${esc(task.reviewDigest)}</code>` : ''}</details>
        ${taskControls(task, desk)}
      </section>
      <section class="specimen-plate hub-plate"><h2>Task history</h2>
        ${task.history.length ? `<ol class="hub-file-list">${task.history.map((event) => `<li><strong>${esc(label(event.outcome))}</strong>
          <div class="hub-meta">${esc(agentName(event.attributedTo))} · ${esc(stamp(event.recorded))}</div><p>${esc(event.note)}</p></li>`).join('')}</ol>` : '<p class="dim">No workflow records entered.</p>'}
      </section>
    </div>
    ${desk ? `<section class="specimen-plate hub-plate"><h2>Agent returns</h2>${ledger(reviews)}</section>` : ''}
    ${desk ? '' : candidateRegistrationForm()}
  </div>`;
}

export const views = {
  'hub-home': screen(home), 'hub-directives': screen(directives),
  'hub-tasks': screen(() => pilot(false)), 'hub-desk': screen(() => pilot(true)),
  ...Object.fromEntries(offices.map(([id]) => ['office-' + id, screen(() => office(id))]))
};

export async function submit(form, render) {
  const button = form.querySelector('button[type="submit"]');
  const formView = location.hash;
  const payload = Object.fromEntries(new FormData(form));
  let url = base + '/correspondence';
  if (form.dataset.hubForm === 'candidate') {
    url = base + '/candidates';
    payload.evidence = payload.evidence.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (payload.approvedDirective) {
      const match = /^([1-9]\d*):([1-9]\d*)$/.exec(payload.approvedDirective);
      if (!match) {
        toast('Choose a valid approved directive revision', 6500);
        return;
      }
      payload.directiveId = Number(match[1]);
      payload.directiveRevision = Number(match[2]);
    }
    delete payload.approvedDirective;
  } else if (form.dataset.hubForm === 'task') {
    const task = workspace.tasks.find((item) => item.id === selectedTaskId) || workspace.tasks[0];
    url = base + '/tasks/' + encodeURIComponent(task.id) + '/records';
    Object.assign(payload, {candidate: task.candidate, revision: task.revision});
  } else if (form.dataset.hubForm === 'directive') {
    payload.kind = 'directive';
    payload.evidence = payload.evidence.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    payload.candidateSha = payload.candidateSha || null;
  } else if (form.dataset.hubForm === 'edit-directive') {
    const directive = workspace.correspondence.find((entry) => entry.id === Number(payload.directiveId));
    if (!directive) {
      toast('Directive not found. Reload and try again.', 6500);
      return;
    }
    url = `${base}/directives/${directive.id}/revisions`;
    payload.revision = Number(payload.revision);
    payload.evidence = payload.evidence.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    payload.candidateSha = payload.candidateSha || null;
  } else if (form.dataset.hubForm === 'approve-directive') {
    const directive = workspace.correspondence.find((entry) => entry.id === Number(payload.directiveId));
    const workflow = directiveWorkflow(Number(payload.directiveId));
    const revision = currentDirectiveRevision(workflow);
    if (!directive || !revision || revision.revision !== Number(payload.revision)) {
      toast('Directive revision changed. Reload before approving.', 6500);
      return;
    }
    if (!confirm(`Approve directive revision ${revision.revision} for ${agentName(revision.agent)}?\nCandidate: ${revision.candidate_sha || 'not linked'}\nScope: ${revision.scope}\nEvidence: ${(revision.evidence || []).join(', ') || 'none'}\n\nThis approves the directive only; it does not dispatch or accept a candidate.`)) return;
    url = `${base}/directives/${directive.id}/approve`;
    payload.revision = Number(payload.revision);
  } else if (form.dataset.hubForm === 'dispatch-directive') {
    const directive = workspace.correspondence.find((entry) => entry.id === Number(payload.directiveId));
    const workflow = directiveWorkflow(Number(payload.directiveId));
    const revision = currentDirectiveRevision(workflow);
    if (!directive || !revision || revision.revision !== Number(payload.revision)) {
      toast('Directive revision changed. Reload before recording dispatch.', 6500);
      return;
    }
    if (!confirm(`Have you manually sent directive revision ${revision.revision} to ${agentName(revision.agent)}?\n\nThis records a manual dispatch ID; it does not record Claudius acknowledgement.`)) return;
    url = `${base}/directives/${directive.id}/dispatch`;
    payload.revision = Number(payload.revision);
  } else {
    payload.parent = payload.parent ? Number(payload.parent) : null;
  }
  button.disabled = true;
  try {
    await request(url, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-MycoHub-Session': token},
      body: JSON.stringify(payload)});
    workspace = await request(base);
    if (form.dataset.hubForm === 'candidate') rememberTaskSelection(payload.id, true);
    if (formView === location.hash && form.isConnected) {
      render();
      document.querySelector('#main').focus({preventScroll: true});
    }
    toast('Filed in MycoHub');
  } catch (error) {
    toast(error.message, 6500);
  } finally {
    button.disabled = false;
  }
}

export function selectTask(id, render) {
  if (workspace?.tasks.some((task) => task.id === id)) {
    rememberTaskSelection(id, true);
    render();
  }
}

export const actions = {
  async 'hub-copy-packet'(button) {
    const entry = workspace.correspondence.find((record) => record.id === Number(button.dataset.id));
    const workflow = entry && directiveWorkflow(entry.id);
    const revision = currentDirectiveRevision(workflow);
    if (!entry || !revision) return;
    const packet = `# ${revision.title}\nMycoHub · ${workspace.name} · Directive #${entry.id} · Revision ${revision.revision}\nFor ${agentName(revision.agent)}\nCandidate SHA: ${revision.candidate_sha || 'Not linked'}\nScope: ${revision.scope}\nEvidence:\n${(revision.evidence || []).map((reference) => '- ' + reference).join('\n') || '- None recorded'}\nSource: ${revision.source || 'Not recorded'}\n\n${revision.body}\n`;
    toast(await copyText(packet) ? 'Directive packet copied' : 'Clipboard unavailable');
  }
};
