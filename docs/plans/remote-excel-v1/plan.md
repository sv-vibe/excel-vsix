# Remote Excel Opener implementation plan

The user approved this design and requested implementation. The initially empty
directory has no existing workflow or changes to preserve.

## Requirements

Windows desktop VS Code opens .xlsx, .xls, .xlsm, and .xlsb files from SSH, WSL,
and Dev Containers in host Excel. Opening downloads a byte-identical local copy;
Excel saves never change the source. No folder watchers or upload capability.
Matching names in different folders/hosts must open simultaneously, with distinct
local filenames and contents. Local inputs also use copies. Retain completed copies.

`remoteExcel.open` accepts a VS Code URI, plain path, file URI string, or no argument
(prompt). In remote windows both string forms target the remote filesystem.
Relative paths use the active editor's workspace root, the single root, or a
multi-root picker. Preserve the scheme/authority; decode file URI escapes once.
The Explorer supplies the exact original URI. File URI non-local authorities,
queries/fragments, and malformed escapes are errors. Plain paths are literal.

Register a default readonly custom editor, respecting existing associations,
plus Open Excel and Open Copies Folder commands. Require trust and Windows.
Resolve EXCEL.EXE from the application-scoped override or Windows App Paths;
spawn with argument arrays and no shell. Never change Excel security settings or
kill the user's Excel processes. Close only the launcher's own temporary editor.

## Architecture and interfaces

See [architecture.json](architecture.json). Composition owns UI lifetimes; input
adapter owns URI resolution; application consumes SourceReader, CopyStore, and
ExcelLauncher ports. Source owns remote reads, copies owns local writes, Excel
owns registry/process effects. Adapters must not depend on each other. Application
has no VS Code, Node IO, or concrete adapter imports. Dependency-cruiser enforces
these rules, with negative fixtures proving the contracts reject violations.

SourceReader.read(source, signal) returns {bytes, basename}; CopyStore.create takes
{source, basename, bytes} and returns a local path; ExcelLauncher.launch(localPath, signal)
resolves when the OS accepts process creation, not proof of workbook rendering.
Unique copies use sanitized stem + source hash + UUID + original extension.

## Tasks and dependencies

- [x] 1. Establish package, strict tooling, architecture record, ports and tests.
- [x] 2. Parent: application deduplication/cancellation and copy adapter, test-first.
- [x] 3. Delegate: Windows Excel adapter and tests (depends only on ports).
- [x] 4. Delegate: path/URI input adapter and tests (depends only on ports).
- [x] 5. Parent: source adapter and editor/command integration after adapters exist.
- [x] 6. Verify unit, import, lint, type, docs, integration and Windows behavior;
  package VSIX. Verify real same-name workbooks and remote-source immutability.
- [x] 7. Fresh independent review; fix findings, reconcile evidence/architecture,
  validate acceptance, and make a task-scoped Conventional Commit.

## Acceptance

Run npm run verify, npm run test:integration, npm run test:windows -- --workbooks and npm run
package. Test byte preservation, same names across folders/authorities, repeat and
concurrent opens, Unicode/invalid Windows names, path and file URI normalization,
multi-root resolution, cancellation, trust, configuration and process failures.
Actual Windows Excel must open folder-a/report.xlsx and folder-b/report.xlsx
together with distinct values, no name-conflict dialog, and unchanged remote files
after saving local copies. Exercise WSL, SSH, and Dev Containers; unavailable
checks remain acceptance gaps, never passing claims.

Record dated portable evidence here, machine-specific evidence in ignored .local/.
README is Russian; remaining documentation English. VSIX artifacts are permitted
by AGENTS.md. No Marketplace publication, GitHub Release objects, pushes or tags.
