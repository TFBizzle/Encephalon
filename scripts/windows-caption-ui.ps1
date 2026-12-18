# Reads the taskbar's button names and the Alt+Tab switcher's entries with UI Automation, which Windows PowerShell 5.1 ships, and keeps each as text beside a screenshot to inspect. The caption probe runs it while the installed app has its windows open.
param([Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class UiKeys {
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  public static void Down(byte key) { keybd_event(key, 0, 0, UIntPtr.Zero); }
  public static void Up(byte key) { keybd_event(key, 0, 2, UIntPtr.Zero); }
}
'@

function Read-Elements([string[]]$classes, [string[]]$names) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $lines = [System.Collections.Generic.List[string]]::new()
  $buttons = [System.Collections.Generic.List[string]]::new()
  foreach ($top in $root.FindAll('Children', [System.Windows.Automation.Condition]::TrueCondition)) {
    $class = $top.Current.ClassName
    if (!($classes -contains $class) -and !($names -contains $top.Current.Name)) { continue }
    $lines.Add("window: class=$class name=$($top.Current.Name)")
    foreach ($e in $top.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition)) {
      $type = $e.Current.ControlType.ProgrammaticName
      $lines.Add("$type | $($e.Current.ClassName) | $($e.Current.Name)")
      if ($type -eq 'ControlType.Button' -and $e.Current.Name) { $buttons.Add($e.Current.Name) }
    }
  }
  [pscustomobject]@{ lines = $lines; buttons = $buttons }
}

function Save-Screen([string]$name) {
  $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bitmap = [System.Drawing.Bitmap]::new($bounds.Width, $bounds.Height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $bitmap.Save((Join-Path $Out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose(); $bitmap.Dispose()
}

try {
  $taskbar = Read-Elements @('Shell_TrayWnd', 'Shell_SecondaryTrayWnd') @()
  $taskbar.lines | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'taskbar-elements.txt')
  $taskbar.buttons | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'taskbar-buttons.txt')
} catch { "could not read: $($_.Exception.Message)" | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'taskbar-elements.txt') }
try { Save-Screen 'taskbar.png' } catch { "could not take the screenshot: $($_.Exception.Message)" | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'taskbar-screenshot-error.txt') }

# Alt is held across the Tab press and the read, then released with Escape so the switcher closes without switching.
try {
  [UiKeys]::Down(0x12); Start-Sleep -Milliseconds 100
  [UiKeys]::Down(0x09); [UiKeys]::Up(0x09)
  Start-Sleep -Milliseconds 1500
  $switcher = Read-Elements @('XamlExplorerHostIslandWindow', 'MultitaskingViewFrame', 'TaskSwitcherWnd') @('Task Switching')
  try { Save-Screen 'task-switcher.png' } catch { "could not take the screenshot: $($_.Exception.Message)" | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'task-switcher-screenshot-error.txt') }
  $found = if ($switcher.lines.Count -gt 0) { 'switcher found' } else { 'no switcher window found after Alt+Tab' }
  @($found) + $switcher.lines | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'task-switcher.txt')
} catch { "could not read: $($_.Exception.Message)" | Set-Content -Encoding utf8 -LiteralPath (Join-Path $Out 'task-switcher.txt') }
finally { [UiKeys]::Down(0x1B); [UiKeys]::Up(0x1B); [UiKeys]::Up(0x12) }
