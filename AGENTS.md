# Project instructions

Build a Windows desktop VS Code UI extension. Remote files are read only; Excel
always receives an independent local copy. Keep application logic independent of
VS Code, filesystem access, and process spawning; effects belong to adapters.

Run `npm run verify`, `npm run test:integration`, Windows smoke checks, and
`npm run package` before completion. Record unavailable environments as acceptance
gaps. Maintain the architecture record beside the implementation plan, including
dependency checks and independent review. Keep README.md in Russian and other
documentation in English. Keep machine-specific details out of tracked files.

## Release artifact exception

For this project, `.vsix` packages are explicitly permitted release artifacts and
may be built and distributed as authorized by the task. This overrides the generic
release-asset restriction for `.vsix` files only. GitHub Release objects,
Marketplace publication, and other package or asset publication remain prohibited
without explicit authorization. Do not commit generated VSIX files.

There is no automated release workflow. Finish with verified local VSIX output and
a task-scoped Conventional Commit; do not invent pushes or version tags.
