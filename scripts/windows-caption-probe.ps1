$ErrorActionPreference = 'Stop'
$evidence = Join-Path $env:RUNNER_TEMP 'windows-caption-evidence'
$profile = Join-Path $env:RUNNER_TEMP 'windows-caption-profile'
New-Item -ItemType Directory -Force $evidence, $profile | Out-Null
$records = [System.Collections.Generic.List[object]]::new()
$app = $null
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class CaptionWindow {
  public long handle; public string title; public bool tool;
}
public static class CaptionProbe {
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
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
  public static void Summon(long handle) {
    SetForegroundWindow(new IntPtr(handle));
    keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(0x10, 0, 0, UIntPtr.Zero); keybd_event(0x4f, 0, 0, UIntPtr.Zero);
    keybd_event(0x4f, 0, 2, UIntPtr.Zero); keybd_event(0x10, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero);
  }
}
'@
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
  # The app hands its PowerShell folder check this session's module path; a Start-menu launch carries Windows PowerShell's own, and PowerShell 7's cannot load Get-Acl, which makes the app refuse its data folder.
  $env:PSModulePath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'
  $app = Start-Process -FilePath $exe -ArgumentList "--user-data-dir=`"$profile`"" -PassThru -RedirectStandardOutput $appLog -RedirectStandardError $appErr
  $deadline = (Get-Date).AddSeconds(90)
  $main = $null
  while ((Get-Date) -lt $deadline -and !$main) {
    if ($app.HasExited) { throw "The installed app ended with $($app.ExitCode)." }
    # The folder-refusal window is titled like the main one, so the main window counts only once the app says it made it.
    if ((Test-Path -LiteralPath $appErr) -and (Select-String -LiteralPath $appErr -Pattern '[data folder] not kept private' -SimpleMatch -Quiet)) { throw 'The app refused its data folder (see app-error.txt), so its window is not the main window.' }
    if ((Test-Path -LiteralPath $appLog) -and (Select-String -LiteralPath $appLog -Pattern '[launch] window created' -SimpleMatch -Quiet)) {
      $main = @([CaptionProbe]::Windows($app.Id) | Where-Object { !$_.tool -and $_.title }) | Select-Object -First 1
    }
    if (!$main) { Start-Sleep -Milliseconds 250 }
  }
  if (!$main) { throw 'No visible main window appeared.' }
  $records.Add(@{ window = 'main'; title = $main.title; handle = $main.handle })
  $overlay = $null
  # A press can land before the app's global shortcut is registered or while another window holds the front, so press again every 8 seconds.
  for ($press = 0; $press -lt 4 -and !$overlay; $press++) {
    [CaptionProbe]::Summon($main.handle)
    $deadline = (Get-Date).AddSeconds(8)
    while ((Get-Date) -lt $deadline -and !$overlay) {
      $overlay = @([CaptionProbe]::Windows($app.Id) | Where-Object { $_.tool -and $_.title }) | Select-Object -First 1
      if (!$overlay) { Start-Sleep -Milliseconds 250 }
    }
  }
  if (!$overlay) {
    # Why it did not show: every visible window of the app and whether the app's own timing lines saw the press.
    $records.Add(@{ window = 'none-found'; visible = @([CaptionProbe]::Windows($app.Id) | ForEach-Object { @{ title = $_.title; tool = $_.tool } }) })
    throw 'No visible overlay window appeared.'
  }
  $records.Add(@{ window = 'overlay'; title = $overlay.title; handle = $overlay.handle })
  if ($main.title -ne $env:EXPECTED_CAPTION -or $overlay.title -ne $env:EXPECTED_CAPTION) {
    throw 'The observed window titles differ from the requested caption.'
  }
} finally {
  @{ expected = $env:EXPECTED_CAPTION; observations = @($records); limits = 'Visible window titles sampled after launch; taskbar, task switcher and first paint are not observed. app-output.txt holds the overlay timing lines.' } |
    ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 -LiteralPath (Join-Path $evidence 'captions.json')
  if ($app -and !$app.HasExited) { & taskkill.exe /PID $app.Id /T /F | Out-Null }
  # The app judges this descriptor string and this account's number when it decides whether the folder is private; keep both so a refusal ('not kept private') can be matched to the entry it read as another account.
  try {
    $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $sddl = [System.IO.FileSystemAclExtensions]::GetAccessControl([System.IO.DirectoryInfo]::new($profile)).GetSecurityDescriptorSddlForm('All')
    @("account: $sid", "descriptor: $sddl") | Set-Content -Encoding utf8 -LiteralPath (Join-Path $evidence 'profile-descriptor.txt')
  } catch { "could not read: $($_.Exception.Message)" | Set-Content -Encoding utf8 -LiteralPath (Join-Path $evidence 'profile-descriptor.txt') }
  Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
}
