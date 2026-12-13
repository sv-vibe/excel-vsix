# Remote Excel Opener acceptance plan

Baseline: `main` at `38e57559f19f259ce3e5f92676881c1d09433188`. This replaces the original implementation checklist. The architecture record and the October review and test evidence describe the original delivery.

| Feature and decision | Acceptance check |
| --- | --- |
| [Default editor, commands, URI resolution and provider reads](0001-read-workbooks-in-their-workspace.md) | Open an Explorer URI, a relative path in a multi-root window and an escaped file URI. Check the source authority, cancellation and disposal of the owned panel. |
| [Independent copies, retention and shared in-flight requests](0002-retain-independent-copies.md) | Open the same URI concurrently, then reopen it. Open same-named books from two folders. Compare local names, bytes and source hashes after saving local changes. |
| [Desktop placement, discovery and process handoff](0003-launch-excel-on-the-ui-host.md) | Exercise trust and platform checks, configured and registry Excel, missing executables and cancellation before spawn. Inspect the built UI extension manifest. |

Run `npm run verify` for unit, dependency and documentation contracts, then `npm run test:integration` for the real VS Code host with an injected launcher. On Windows with Excel, `npm run test:windows -- --workbooks` exercises both XLSX workbooks. Use `npm run package` to build the local VSIX. Track live SSH, WSL and Dev Container host results individually.

The [dated verification](verification.md) records real WSL and Windows XLSX runs. Its remaining gaps include live SSH and Dev Containers and native opening of XLS, XLSM and XLSB fixtures. The [v1 architecture record](architecture.json) and [independent review](review.md) preserve the design and evidence for that delivery.

## Concurrent opens

[InFlightOpens](../../../src/application/in-flight.ts) owns the source-keyed jobs and
per-caller cancellation. A final cancellation frees the key immediately. Late settlement
of an abandoned operation cannot remove a newer job. [OpenWorkbookService](../../../src/application/open.ts)
owns the read, copy and launch sequence. Both stay inside the application layer.
