# Working on this repo

## Branching

There is no `dev` branch. Work lands on `main`.

- **By default, commit straight to `main`.**
- **Only when the operator asks for a branch**, create a feature branch off
  `main` (e.g. `feat/<name>`), do the work there, and merge it back into
  `main` when told to.
- Do not reintroduce a long-lived integration branch without being asked.

## Committing

- Commit only when asked. Push only when asked.
- Run the checks first and report the real result:

```bash
.venv\Scripts\python.exe -m pytest -q
cd frontend; npx tsc -b; npm test; npx eslint src
```

- ESLint has a standing baseline of pre-existing errors. Compare against it
  rather than treating a non-zero count as a regression; only new errors matter.
- Say what was left out or is still failing. Do not report a task complete on a
  suite that did not pass.

## Releasing

Versions are semantic (`major.minor.patch`); the current one is in `VERSION`.

- As work lands on `main`, add a line under `## [Unreleased]` in
  `CHANGELOG.md` (Added / Changed / Fixed). Do this in the same commit as the
  change.
- To cut a release, run the checks, then
  `scripts
elease.ps1 -Bump patch|minor|major` (or `-Version x.y.z`). It
  refuses a dirty tree or an empty Unreleased section, writes the version into
  `VERSION`, `backend/main.py` and `frontend/package.json`, dates the
  changelog, commits `release: vX.Y.Z` and tags `vX.Y.Z`.
- It pushes only with `-Push`. Push only when asked, as for any commit.
  With `-Push` it also creates the GitHub Release page from that version's
  changelog section (`scripts/publish-release.ps1`, needs `gh` signed in);
  `-Bundle` attaches the DUT-only zip, `-RigBundle` the full rig app as
  `TestConsole-Rig-<version>.zip` (for PCs without admin rights; it cannot
  update itself), and `-Installer` the app-only
  `TestConsole-Update-<version>.exe` that installed copies update themselves
  from (Settings > Updates); a release without it is one they can see but
  not install. A pushed tag alone is not a Release.
- `backend/tests/test_version.py` fails if the three version strings drift.

## Running the app

Use the **"Backend"** launch config (no `--reload`) or a terminal:

```bash
.venv\Scripts\uvicorn.exe backend.main:app --timeout-graceful-shutdown 3 --port 8000
```

```bash
cd frontend; npm run dev
```

`--reload` spawns the worker under the base interpreter rather than the venv,
which loses the instrument wrappers and makes VISA fail with
`VI_ERROR_LIBRARY_NFOUND`. The interpreter must be spelled out — a bare
`python` picks up whichever is first on PATH.

**Backend changes need a restart.** Without `--reload` nothing is picked up
until the process is restarted, and a stale process is the usual explanation for
a route answering 404/405/422 or an instrument failing to enumerate.

## The rig

Hardware is attached and live. Treat anything that moves the trombone, keys the
PA, or drives the RF switch as a real-world action:

- Do not start a run, transmit, or move the motor without being asked to.
- Read-only checks — status endpoints, discovery, reading a workbook — are fine.
- Instrument sessions are exclusive. Two callers on one VISA session desync it,
  which is why every instrument route goes through its per-instrument bus.

## Conventions worth keeping

- Comments explain **why**, especially where the code looks odd — most of them
  record a specific failure that shaped it. Do not delete one without knowing
  what it was protecting against.
- A page is one file per test under `frontend/src/tests/<id>/`, composed from
  the shared kit in `frontend/src/ui/`. Prefer extending the kit over inventing
  a local variant.
- Constants that must agree across the stack (settle floor, sweep ranges, path
  loss) are defined once per side with each pointing at the other.
