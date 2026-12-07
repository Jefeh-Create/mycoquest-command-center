# MycoHub Phase 1

From the integration worktree run `python local/server.py`, then open
[MycoHub](http://127.0.0.1:8792/). The MycoQuest Development Archive is part
of the same interface and reads the checked-in Command Center snapshot. Its
Git branch, build and decision views provide source references. Existing marks
belong to the browser origin used to create them. Use the archive’s export and import controls
when you choose to transfer those marks.

Draft directives in the director’s workspace or the recipient’s office. Review
the recipient, scope, candidate SHA and evidence, then approve the exact
revision from the Command Center or its detail. Edits create a new append-only
revision and require fresh approval. Copying a packet does not dispatch it.
After sending it manually, record the dispatch to create one idempotent dispatch
ID; the status remains awaiting Claudius acknowledgement until his handoff is
filed. No supported UnderGrowth runner intake is configured. Legacy directive
and dispatch records remain readable. In the same office, file returned
research, reviews and implementation reports and link them to the originating
directive when applicable. Office correspondence stays in SQLite with its
source reference and filing time.
Use the archive for the versioned project history and the Director’s Desk
for incoming evidence and the pinned pilot disposition. Candidate authorization,
directive approval and candidate acceptance are separate records; acceptance
continues to require passing independent QA.

When Claudius returns a fix for an approved directive, register it as a new
candidate and select the approved directive revision. MycoHub records a
separate handoff candidate awaiting independent QA; it does not copy QA from
the bug-containing candidate.

The pilot concerns UnderGrowth's December 5 creator and habitat work at
`1c1e3dcd32e1f1066de7b0c74d22c2154619b10a`. The morning briefing and
Codex read-only findings from `night-2026-12-05_051244-1f555fec` are
summarized in the workspace configuration. The review said fix first.
This workflow starts in Draft. Record the historical handoff and QA in Tasks.
Then record your disposition and rationale in Director’s Desk. A correction
adds another history entry. A task approval wait remains visible until its
manual handoff and independent QA are recorded. Provider execution and
scheduling are not configured in MycoHub.

The service binds to loopback and creates the database in
`%LOCALAPPDATA%\CreatEXP\MycoHub\phase1.sqlite3`. Local access assumes
the workstation operator is the director. QA attribution comes from the
workspace configuration. The task history is a local operational record.
GitHub Pages continues to serve the static application on its existing pipeline.

Create a new backup with `python local/server.py --backup <new-file>`.
To restore, stop the service, retain a copy of the current database, and replace
the database with the backed-up file. Restart and check the task and its history.

Run verification from the worktree with:

```powershell
$env:PYTHONPATH = 'local'
python -B -m unittest discover -s local/tests -v
```
