$ErrorActionPreference = 'Stop'
$evidence = Join-Path $env:RUNNER_TEMP 'windows-caption-evidence'
$profile = Join-Path $env:RUNNER_TEMP 'windows-caption-profile'
New-Item -ItemType Directory -Force $evidence, $profile | Out-Null
$records = [System.Collections.Generic.List[object]]::new()
$extra = @{}
$app = $null
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class CaptionWindow {
  public long handle; public string title; public bool tool;
}
public class AnyWindow {
  public long handle; public string title; public string cls; public bool visible; public bool tool;
}
public static class CaptionProbe {
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int index);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  public static CaptionWindow[] Windows(uint wanted) {
    var result = new List<CaptionWindow>();
    EnumWindows((h, p) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid != wanted || !IsWindowVisible(h)) return true;
      var text = new StringBuilder(1024); GetWindowTextW(h, text, text.Capacity);
      result.Add(new CaptionWindow { handle = h.ToInt64(), title = text.ToString(), tool = (GetWindowLongPtr(h, -20).ToInt64() & 0x80) != 0 });
      return true;
    }, IntPtr.Zero);
    return result.ToArray();
  }
  // Every top-level window of the given processes, hidden ones too, read by window text rather than Process.MainWindowTitle, which sees only the one window Windows picks.
  public static AnyWindow[] All(uint[] wanted) {
    var result = new List<AnyWindow>();
    var set = new HashSet<uint>(wanted);
    EnumWindows((h, p) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!set.Contains(pid)) return true;
      var text = new StringBuilder(1024); GetWindowTextW(h, text, text.Capacity);
      var cls = new StringBuilder(256); GetClassNameW(h, cls, cls.Capacity);
      result.Add(new AnyWindow { handle = h.ToInt64(), title = text.ToString(), cls = cls.ToString(), visible = IsWindowVisible(h), tool = (GetWindowLongPtr(h, -20).ToInt64() & 0x80) != 0 });
      return true;
    }, IntPtr.Zero);
    return result.ToArray();
  }
  public static void Summon(long handle) {
    SetForegroundWindow(new IntPtr(handle));
    keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(0x10, 0, 0, UIntPtr.Zero); keybd_event(0x4f, 0, 0, UIntPtr.Zero);
    keybd_event(0x4f, 0, 2, UIntPtr.Zero); keybd_event(0x10, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero);
  }
}
'@
# Every window of the app's processes, hidden ones too, with each title it showed, when, and whether it was visible, so a caption set after the window appears shows up; times are milliseconds from the app's start.
$clock = [System.Diagnostics.Stopwatch]::new()
$seen = @{}
$marks = @{}
$markLines = @{ windowCreated = '[launch] window created'; firstFrame = '[launch] first frame'; overlayReady = '[card overlay] ready' }
function Sample {
  $now = $clock.ElapsedMilliseconds
  $pids = [uint32[]]@([System.Diagnostics.Process]::GetProcessesByName('Encephalon') | ForEach-Object { $_.Id })
  foreach ($w in [CaptionProbe]::All($pids)) {
    if (!$seen.ContainsKey($w.handle)) {
      $seen[$w.handle] = @{ handle = $w.handle; class = $w.cls; tool = $w.tool; firstSeenMs = $now; titles = [System.Collections.Generic.List[object]]::new() }
    }
    $titles = $seen[$w.handle].titles
    if ($titles.Count -eq 0 -or $titles[$titles.Count - 1].title -ne $w.title -or $titles[$titles.Count - 1].visible -ne $w.visible) {
      $titles.Add(@{ title = $w.title; visible = $w.visible; ms = $now })
    }
  }
  $text = $null
  # The app holds this file open for writing, so it is opened with write sharing.
  try {
    $stream = [System.IO.File]::Open($appLog, 'Open', 'Read', 'ReadWrite')
    try { $text = [System.IO.StreamReader]::new($stream).ReadToEnd() } finally { $stream.Dispose() }
  } catch { }
  if ($text) { foreach ($name in $markLines.Keys) { if (!$marks.ContainsKey($name) -and $text.Contains($markLines[$name])) { $marks[$name] = $now } } }
}
try {
  $setup = Join-Path $PWD "dist/Encephalon-$($env:VERSION)-windows-x64-setup.exe"
  $install = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
  if ($install.ExitCode -ne 0) { throw "The unsigned installer ended with $($install.ExitCode)." }
  $exe = Join-Path $env:LOCALAPPDATA 'Programs/encephalon/Encephalon.exe'
  if (!(Test-Path -LiteralPath $exe)) { throw 'The installed executable was not found.' }
  '{"on":true,"key":{"key":"o","ctrl":true,"shift":true}}' | Set-Content -Encoding utf8 -LiteralPath (Join-Path $profile 'card-overlay.json')
  $env:PI_OFFLINE = '1'
  $env:INFINITARY_OVERLAY_MARKS = '1'
  $appLog = Join-Path $evidence 'app-output.txt'
  $appErr = Join-Path $evidence 'app-error.txt'
  $clock.Start()
  $app = Start-Process -FilePath $exe -ArgumentList "--user-data-dir=`"$profile`"" -PassThru -RedirectStandardOutput $appLog -RedirectStandardError $appErr
  $deadline = (Get-Date).AddSeconds(90)
  $main = $null
  while ((Get-Date) -lt $deadline -and !$main) {
    if ($app.HasExited) { throw "The installed app ended with $($app.ExitCode)." }
    Sample
    # The folder-refusal window is titled like the main one, so the main window counts only once the app says it made it.
    if ((Test-Path -LiteralPath $appErr) -and (Select-String -LiteralPath $appErr -Pattern '[data folder] not kept private' -SimpleMatch -Quiet)) { throw 'The app refused its data folder (see app-error.txt), so its window is not the main window.' }
    if ($marks.ContainsKey('windowCreated')) {
      $main = @([CaptionProbe]::Windows($app.Id) | Where-Object { !$_.tool -and $_.title }) | Select-Object -First 1
    }
    if (!$main) { Start-Sleep -Milliseconds 50 }
  }
  if (!$main) { throw 'No visible main window appeared.' }
  $records.Add(@{ window = 'main'; title = $main.title; handle = $main.handle })
  # The first-frame line comes after the window is created, so keep sampling until it is in the log.
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline -and !$marks.ContainsKey('firstFrame')) { Sample; Start-Sleep -Milliseconds 50 }
  $overlay = $null
  # A press can land before the app's global shortcut is registered or while another window holds the front, so press again every 8 seconds.
  for ($press = 0; $press -lt 4 -and !$overlay; $press++) {
    [CaptionProbe]::Summon($main.handle)
    $deadline = (Get-Date).AddSeconds(8)
    while ((Get-Date) -lt $deadline -and !$overlay) {
      Sample
      $overlay = @([CaptionProbe]::Windows($app.Id) | Where-Object { $_.tool -and $_.title }) | Select-Object -First 1
      if (!$overlay) { Start-Sleep -Milliseconds 50 }
    }
  }
  if (!$overlay) {
    # Why it did not show: every visible window of the app and whether the app's own timing lines saw the press.
    $records.Add(@{ window = 'none-found'; visible = @([CaptionProbe]::Windows($app.Id) | ForEach-Object { @{ title = $_.title; tool = $_.tool } }) })
    throw 'No visible overlay window appeared.'
  }
  $records.Add(@{ window = 'overlay'; title = $overlay.title; handle = $overlay.handle })
  $deadline = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $deadline -and !$marks.ContainsKey('overlayReady')) { Sample; Start-Sleep -Milliseconds 50 }
  Sample

  # First paint: a title other than the expected one counts only while its window is visible, since a hidden window's caption is never shown; the main and overlay windows must have been sampled, the main one by the app's first-frame line and the overlay by its ready line.
  $firstPaintFaults = [System.Collections.Generic.List[string]]::new()
  foreach ($w in @($seen.Values | Where-Object { $_.class -like 'Chrome_WidgetWin*' })) {
    foreach ($t in $w.titles) { if ($t.visible -and $t.title -ne $env:EXPECTED_CAPTION) { $firstPaintFaults.Add("window $($w.handle) ($($w.class)) showed '$($t.title)' while visible at $($t.ms) ms") } }
  }
  $mainSeen = $seen[$main.handle]; $overlaySeen = $seen[$overlay.handle]
  if (!$mainSeen) { $firstPaintFaults.Add('the main window was never sampled') }
  elseif (!$marks.ContainsKey('firstFrame')) { $firstPaintFaults.Add("no '[launch] first frame' line") }
  elseif ($mainSeen.firstSeenMs -gt $marks.firstFrame) { $firstPaintFaults.Add("main window first seen at $($mainSeen.firstSeenMs) ms, after the first-frame line at $($marks.firstFrame) ms") }
  if (!$overlaySeen) { $firstPaintFaults.Add('the overlay window was never sampled') }
  elseif (!$marks.ContainsKey('overlayReady')) { $firstPaintFaults.Add("no '[card overlay] ready' line") }
  elseif ($overlaySeen.firstSeenMs -gt $marks.overlayReady) { $firstPaintFaults.Add("overlay first seen at $($overlaySeen.firstSeenMs) ms, after the ready line at $($marks.overlayReady) ms") }
  $extra.firstPaint = @{ expected = $env:EXPECTED_CAPTION; ok = ($firstPaintFaults.Count -eq 0); faults = @($firstPaintFaults) }

  # Taskbar button names and the Alt+Tab switcher, read with UI Automation from Windows PowerShell, which ships the assembly; the screenshots are the fallback to inspect.
  $uiScript = Join-Path $PSScriptRoot 'windows-caption-ui.ps1'
  & (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -NoProfile -ExecutionPolicy Bypass -File $uiScript -Out $evidence
  $buttonsFile = Join-Path $evidence 'taskbar-buttons.txt'
  $buttons = if (Test-Path -LiteralPath $buttonsFile) { @(Get-Content -LiteralPath $buttonsFile | Where-Object { $_ }) } else { @() }
  $withOld = @($buttons | Where-Object { $_ -like '*Infinitary*' })
  $withNew = @($buttons | Where-Object { $_ -like "*$($env:EXPECTED_CAPTION)*" })
  $extra.taskbar = @{ buttons = $buttons; containing = $withNew.Count; saying = $withOld; ok = ($withNew.Count -ge 1 -and $withOld.Count -eq 0) }
  $switcherFile = Join-Path $evidence 'task-switcher.txt'
  $extra.taskSwitcher = @{ lines = @(if (Test-Path -LiteralPath $switcherFile) { Get-Content -LiteralPath $switcherFile } else { 'not read' }) }

  if ($main.title -ne $env:EXPECTED_CAPTION -or $overlay.title -ne $env:EXPECTED_CAPTION) {
    throw 'The observed window titles differ from the requested caption.'
  }
  if (!$extra.firstPaint.ok) { throw "First paint: $($firstPaintFaults -join '; ')" }
  if (!$extra.taskbar.ok) { throw "Taskbar: $($withNew.Count) button(s) with $($env:EXPECTED_CAPTION), $($withOld.Count) with Infinitary." }
} finally {
  @{ expected = $env:EXPECTED_CAPTION; observations = @($records); firstPaint = $extra.firstPaint; taskbar = $extra.taskbar; taskSwitcher = $extra.taskSwitcher; marks = $marks; windows = @($seen.Values | Sort-Object { $_.firstSeenMs }); limits = 'Window titles sampled by enumeration from launch, hidden windows included; taskbar buttons and the Alt+Tab switcher read with UI Automation; the could-not-start window is not reached here. app-output.txt holds the app timing lines.' } |
    ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 -LiteralPath (Join-Path $evidence 'captions.json')
  if ($app -and !$app.HasExited) { & taskkill.exe /PID $app.Id /T /F | Out-Null }
  # The app judges this descriptor string and this account's number when it decides whether the folder is private; keep both so a refusal ('not kept private') can be matched to the entry it read as another account.
  try {
    $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $sddl = [System.IO.FileSystemAclExtensions]::GetAccessControl([System.IO.DirectoryInfo]::new($profile)).GetSecurityDescriptorSddlForm('All')
    @("account: $sid", "descriptor: $sddl") | Set-Content -Encoding utf8 -LiteralPath (Join-Path $evidence 'profile-descriptor.txt')
  } catch { "could not read: $($_.Exception.Message)" | Set-Content -Encoding utf8 -LiteralPath (Join-Path $evidence 'profile-descriptor.txt') }
  Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
}
