# Remote Excel Opener

**English** · [Русский](./README.ru.md) · [Latviešu](./README.lv.md)

Open a workbook from Remote SSH, WSL or Dev Containers in Excel on Windows. **Saving in Excel changes only the local copy.**

## Installation

Install desktop VS Code 1.100+ and Excel on Windows. In a trusted workspace, choose **Extensions: Install from VSIX…** and install the extension locally on Windows. Select an `.xlsx`, `.xls`, `.xlsm` or `.xlsb` file in Explorer. If another editor opens, use **Open With… → Configure default editor… → Open in Excel**. CSV associations stay unchanged.

## Commands

- **Remote Excel: Open Excel** (`remoteExcel.open`) — enter a path or a `file://` URI. In a remote window, `/home/user/report.xlsx` and `file:///home/user/report.xlsx` both address the remote machine. Relative paths start at the active workspace folder. In a local window use `C:\reports\report.xlsx`.
- **Remote Excel: Open Copies Folder** (`remoteExcel.openCopiesFolder`) — find previous copies. Each open creates a unique name. Close the workbook before deleting a copy. Use **Save As** for permanent storage.

### keybindings.json

```json
{
  "key": "ctrl+alt+e",
  "command": "remoteExcel.open",
  "args": "/home/user/reports/report.xlsx"
}
```

If Excel is missing, set `remoteExcel.executablePath` to the absolute path of `EXCEL.EXE` in local user settings. Check **Output → Remote Excel** for the source and copy paths. External files are not copied. Renaming can affect formulas and macros.

## Build and test

Node.js ≥ 22.15 · npm · `artifacts/remote-excel-opener-0.1.0.vsix`

```sh
npm ci
npm run verify
npm run test:integration
npm run test:windows
npm run package
```
