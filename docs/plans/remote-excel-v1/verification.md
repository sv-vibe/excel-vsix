# Verification evidence — 2026-10-14

## Completed checks

- `npm run verify`: exit 0. Strict TypeScript, ESLint, 90 tests across six files,
  dependency contracts, negative fixtures and documentation checks passed.
- `npm run check:architecture`: production graph passed; all six negative fixtures
  rejected forbidden dependencies, including type-only and dynamic imports and a cycle.
- `npm run test:integration`: passed in Linux and Windows desktop VS Code with
  isolated test profiles. Verified command URI routing, independent copies for
  matching filenames, source immutability, plain paths and file URI strings,
  default custom editor selection, one launch and disposal of its own tab.
  The test injects an Excel launcher; it does not launch Excel itself.
- A second Windows VS Code integration run used an actual WSL workspace and its
  installed WSL resolver. Both string forms read the real remote fixture. Bytes
  matched, successive copies differed, and editing the host copy left the remote
  source unchanged. This run exited 0.
- Native Windows build plus `node scripts/windows-smoke.mjs --workbooks` (the
  steps in `npm run test:windows -- --workbooks`): exit 0. Real Excel discovery and
  launch passed. Excel opened both `report.xlsx` fixtures simultaneously under
  distinct copied names. Automation read `FOLDER_A` and `FOLDER_B`, saved edits to
  each local copy, confirmed original source hashes were unchanged, and closed
  only the verified test session. Cleanup completed with no errors.
- `npm run package`: exit 0, generated the version 0.1.0 VSIX with the corrected
  runtime. Archive inspection confirmed the runtime, UI extension manifest and
  included documentation; tests, dependencies and local evidence are excluded.
  Isolated Windows VS Code CLI installation of this VSIX also passed; the installed
  version and UI manifest matched. Its temporary profile was removed.
  The artifact is regenerated after final evidence updates.

The unit tests include no-argument prompting, multi-root selection, trust and host
guards, cancellation, source identity across authorities/folders, repeated opens,
filename safety, URI escapes, configured Excel and registry/process failures.
These interactions are not all automated through the visible VS Code UI.

## Reproduction and corrections

Independent review reproduced a cancellation gap during asynchronous Excel discovery.
Three regression tests failed before the fix. The launcher now receives the job
signal and checks it before discovery and immediately before spawning. Cancellation
after process creation still never kills Excel. All three regression paths passed
after the fix; full verification and native integration were rerun.

Real integration exposed host-local storage using the `vscode-userdata` scheme
and disposal of a custom editor before its resolver completed. Both were corrected
and regression-tested; the final Windows, Linux and WSL runs passed without the
original storage failure or disposed-webview error.

Windows policy rejected a smoke script executed directly from a network checkout.
The harness now stages its authored script locally and preflights it before launch,
without changing execution policy. Excel was not registered in the COM running
object table, so inspection uses a verified owned Excel window as a fallback.
The full workbook scenario then passed, including cleanup.

The integration harness stages bundled code locally to support network checkouts.
WSL launch uses the workspace folder URI. An attempted automatic Linux VS Code
update failed its checksum; that run failed and was not used as evidence. The
successful Linux rerun explicitly selected the previously verified cached binary.

## Coverage limits

Real Remote SSH and Dev Container sessions were unavailable and remain acceptance
gaps. Their shared URI-based read path is covered by readonly-provider integration
and unit tests, but this is not an end-to-end claim for those environments.
The real Excel scenario used `.xlsx`; `.xls`, `.xlsm`, and `.xlsb` are routed by
the same byte-preserving logic but were not opened as native format fixtures.

The fresh independent review returned **ship** after the cancellation fix; see
[review.md](review.md). The architecture record was reconciled with the complete
task file inventory and executed checks. Its acceptance validator passed.
Machine-specific paths and verbose logs remain in ignored local evidence, not
tracked documentation.
