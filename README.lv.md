# Remote Excel Opener

[English](./README.md) · [Русский](./README.ru.md) · **Latviešu**

Atveriet darbgrāmatu no Remote SSH, WSL vai Dev Containers programmā Excel savā Windows datorā. **Saglabājot izmaiņas programmā Excel, mainās tikai vietējā kopija.**

Instalēšana

Windows datorā instalējiet VS Code darbvirsmas versiju 1.100 vai jaunāku un Excel. Uzticamā darbvietā izvēlieties **Extensions: Install from VSIX…** un instalējiet paplašinājumu lokāli. Failu pārlūkā atlasiet `.xlsx`, `.xls`, `.xlsm` vai `.xlsb` failu. Ja atveras cits redaktors, izvēlieties **Open With… → Configure default editor… → Open in Excel**. CSV failu iestatījumi nemainās.

Komandas

- **Remote Excel: Open Excel** (`remoteExcel.open`) — ievadiet ceļu vai `file://` URI. Attālinātajā logā gan `/home/user/report.xlsx`, gan `file:///home/user/report.xlsx` norāda uz attālo datoru. Relatīvos ceļus skaita no aktīvās darbvietas mapes. Vietējā logā izmantojiet `C:\reports\report.xlsx`.
- **Remote Excel: Open Copies Folder** (`remoteExcel.openCopiesFolder`) — atrodiet iepriekšējās kopijas. Katrai kopijai ir savs nosaukums. Pirms dzēšanas aizveriet darbgrāmatu. Pastāvīgai glabāšanai izmantojiet **Save As**.

### keybindings.json

```json
{
  "key": "ctrl+alt+e",
  "command": "remoteExcel.open",
  "args": "/home/user/reports/report.xlsx"
}
```

Ja Excel nav atrasts, lokālajos lietotāja iestatījumos norādiet pilnu ceļu uz `EXCEL.EXE` parametrā `remoteExcel.executablePath`. Sākotnējo ceļu un kopiju skatiet **Output → Remote Excel**. Saistītie faili netiek kopēti. Nosaukuma maiņa var ietekmēt formulas un makro.

Būvēšana un pārbaude

Node.js ≥ 22.15 · npm · `artifacts/remote-excel-opener-0.1.0.vsix`

```sh
npm ci
npm run verify
npm run test:integration
npm run test:windows
npm run package
```
