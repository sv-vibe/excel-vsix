param([Parameter(Mandatory=$true)][string]$Manifest, [switch]$CleanupOnly, [switch]$Preflight)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
if ($Preflight) {
  @{ preflight = $true } | ConvertTo-Json -Compress
  exit 0
}
$configuration = Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json
$errors = New-Object 'System.Collections.Generic.List[string]'
$passed = New-Object 'System.Collections.Generic.List[string]'
$application = $null
$ownedProcessId = $null
$cleanupComplete = $false
$ownedApplication = $false
$books = New-Object 'System.Collections.Generic.List[object]'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class ExcelSmokeWindow {
  private delegate bool WindowCallback(IntPtr hwnd, IntPtr parameter);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
  [DllImport("user32.dll")]
  private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
  [DllImport("user32.dll")]
  private static extern bool EnumChildWindows(IntPtr parent, WindowCallback callback, IntPtr parameter);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int capacity);
  [DllImport("oleacc.dll")]
  private static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint objectId, ref Guid interfaceId,
    [MarshalAs(UnmanagedType.Interface)] out object nativeObject);

  public static object GetNativeModel(uint expectedProcessId) {
    var children = new List<IntPtr>();
    EnumWindows(delegate(IntPtr top, IntPtr unused) {
      uint processId;
      GetWindowThreadProcessId(top, out processId);
      if (processId == expectedProcessId) {
        EnumChildWindows(top, delegate(IntPtr child, IntPtr parameter) {
          uint childProcessId;
          GetWindowThreadProcessId(child, out childProcessId);
          var name = new StringBuilder(256);
          GetClassName(child, name, name.Capacity);
          if (childProcessId == expectedProcessId && name.ToString() == "EXCEL7") children.Add(child);
          return true;
        }, IntPtr.Zero);
      }
      return true;
    }, IntPtr.Zero);
    foreach (var child in children) {
      var dispatch = new Guid("00020400-0000-0000-C000-000000000046");
      object native;
      // OBJID_NATIVEOM obtains Excel's object model from an existing EXCEL7 window.
      int result = AccessibleObjectFromWindow(child, 0xFFFFFFF0, ref dispatch, out native);
      if (result >= 0 && native != null) return native;
    }
    return null;
  }
}
'@

function Release-Com($value) {
  if ($null -ne $value -and [Runtime.InteropServices.Marshal]::IsComObject($value)) {
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($value)
  }
}

try {
  $deadline = (Get-Date).AddSeconds(90)
  do {
    try { $application = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') }
    catch [Runtime.InteropServices.COMException] {
      # Excel can omit ROT registration. Query native windows only after verifying process ownership.
      foreach ($candidateProcess in @(Get-Process EXCEL -ErrorAction SilentlyContinue)) {
        if ($candidateProcess.Path -ine $configuration.executable -or $candidateProcess.StartTime.ToUniversalTime() -lt [DateTime]::Parse($configuration.startedAt).ToUniversalTime()) { continue }
        $nativeModel = [ExcelSmokeWindow]::GetNativeModel([uint32]$candidateProcess.Id)
        if ($null -ne $nativeModel) {
          try { $application = $nativeModel.Application }
          finally { Release-Com $nativeModel }
          if ($null -ne $application) { break }
        }
      }
      if ($null -eq $application) { Start-Sleep -Milliseconds 500 }
    }
  } while ($null -eq $application -and (Get-Date) -lt $deadline)
  if ($null -eq $application) { throw 'Could not attach to verified launched Excel through ROT or EXCEL7 native object model; no process will be killed.' }

  [uint32]$excelProcessId = 0
  [void][ExcelSmokeWindow]::GetWindowThreadProcessId([IntPtr]$application.Hwnd, [ref]$excelProcessId)
  $process = Get-Process -Id $excelProcessId
  if ($process.Path -ine $configuration.executable -or $process.StartTime.ToUniversalTime() -lt [DateTime]::Parse($configuration.startedAt).ToUniversalTime()) {
    throw 'Excel session ownership could not be established; it will not be quit.'
  }
  $ownedProcessId = $excelProcessId

  foreach ($case in $configuration.cases) {
    $book = $null
    do {
      $workbooks = $application.Workbooks
      try {
        for ($index = 1; $index -le $workbooks.Count; $index++) {
          $candidate = $workbooks.Item($index)
          if ($candidate.FullName -ieq $case.localPath) { $book = $candidate; break }
          Release-Com $candidate
        }
      } finally { Release-Com $workbooks }
      if ($null -eq $book -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
    } while ($null -eq $book -and (Get-Date) -lt $deadline)
    if ($null -eq $book) {
      if ($CleanupOnly) { continue }
      throw "Excel did not open expected task copy: $($case.localPath)"
    }
    $books.Add([PSCustomObject]@{Name = $book.Name; FullName = $book.FullName})
    $ownedApplication = $true
    if (-not $CleanupOnly) {
      $sheets = $book.Worksheets
      try { $sheet = $sheets.Item(1) } finally { Release-Com $sheets }
      $cell = $sheet.Range('A1')
      try {
        if ($cell.Value2 -cne $case.expected) { throw "Unexpected A1 value in $($book.Name): $($cell.Value2)" }
      } finally { Release-Com $cell; Release-Com $sheet; Release-Com $book }
    } else { Release-Com $book }
  }

  if (-not $CleanupOnly) {
    if ($books.Count -ne 2 -or $books[0].Name -ieq $books[1].Name) { throw 'Both distinctly named workbooks must remain open simultaneously.' }
    $passed.Add('Both copies open simultaneously with distinct workbook names and FOLDER_A/FOLDER_B in A1.')
    foreach ($bookInfo in $books) {
      $workbooks = $application.Workbooks
      try { $book = $workbooks.Item($bookInfo.Name) } finally { Release-Com $workbooks }
      $sheets = $book.Worksheets
      try { $sheet = $sheets.Item(1) } finally { Release-Com $sheets }
      $cell = $sheet.Range('A1')
      try {
        $cell.Value2 = 'LOCAL_EDIT'
        $book.Save()
        if (-not $book.Saved) { throw "Local edit was not saved: $($bookInfo.FullName)" }
      } finally { Release-Com $cell; Release-Com $sheet; Release-Com $book }
    }
    foreach ($case in $configuration.cases) {
      if ((Get-FileHash -LiteralPath $case.sourcePath -Algorithm SHA256).Hash -ine $case.sourceHash) { throw "Source workbook changed: $($case.sourcePath)" }
    }
    $passed.Add('Local edits saved; both source workbook SHA256 hashes unchanged.')
  }
} catch {
  $errors.Add($_.Exception.Message)
} finally {
  # Close only exact task-owned workbook paths. Never kill a process or change Excel security settings.
  if ($null -ne $application) {
    try {
      $workbooks = $application.Workbooks
      try {
        for ($index = $workbooks.Count; $index -ge 1; $index--) {
          $candidate = $workbooks.Item($index)
          try {
            if (@($configuration.cases | Where-Object { $_.localPath -ieq $candidate.FullName }).Count -gt 0) {
              $candidate.Close($false)
              $ownedApplication = $true
            }
          } finally { Release-Com $candidate }
        }
        if ($ownedApplication -and $null -ne $ownedProcessId -and $workbooks.Count -eq 0) {
          $application.Quit()
        } else {
          $errors.Add('Excel ownership or empty-session check failed; preserved the remaining session.')
        }
      } finally { Release-Com $workbooks }
    } catch { $errors.Add("Excel cleanup failed: $($_.Exception.Message)") }
  }
  Release-Com $application
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
  if ($ownedApplication -and $null -ne $ownedProcessId) {
    $cleanupDeadline = (Get-Date).AddSeconds(15)
    while ((Get-Process -Id $ownedProcessId -ErrorAction SilentlyContinue) -and (Get-Date) -lt $cleanupDeadline) { Start-Sleep -Milliseconds 300 }
    $cleanupComplete = $null -eq (Get-Process EXCEL -ErrorAction SilentlyContinue)
    if (-not $cleanupComplete) { $errors.Add('Excel processes remain; copies retained and no processes killed.') }
  }
}
@{ cleanupComplete = $cleanupComplete; cases = @($passed.ToArray()); errors = @($errors.ToArray()) } | ConvertTo-Json -Depth 4 -Compress
if ($errors.Count -gt 0 -or -not $cleanupComplete) { exit 1 }
