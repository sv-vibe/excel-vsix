# Give Excel a fresh local workbook it can keep

Excel can reject two open workbooks with identical filenames even when they live in different directories. Each completed copy therefore has a unique directory **and** a unique basename. The copy store preserves the bytes and extension, sanitizes and shortens the stem, and adds a source hash and UUID. Reopening after an earlier job finishes creates another copy. Edits stay on the desktop, and Open Copies Folder lets the user recover or remove retained files.

Simultaneous callers for the same serialized source URI share one read, copy and launch. Each caller can cancel independently. Once the last caller cancels, the service aborts the job. The copy store cleans up its own incomplete write. A completed copy can survive a launch failure, and cancelling a request after handoff leaves Excel under the user's control.

[Open service](https://github.com/sv-vibe/excel-vsix/blob/38e57559f19f259ce3e5f92676881c1d09433188/src/application/open.ts) · [Copy store](https://github.com/sv-vibe/excel-vsix/blob/38e57559f19f259ce3e5f92676881c1d09433188/src/adapters/copies.ts) · [Concurrency tests](https://github.com/sv-vibe/excel-vsix/blob/38e57559f19f259ce3e5f92676881c1d09433188/tests/open.test.ts) · [Filename and storage tests](https://github.com/sv-vibe/excel-vsix/blob/38e57559f19f259ce3e5f92676881c1d09433188/tests/copies.test.ts)
