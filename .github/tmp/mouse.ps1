param([int]$x1,[int]$y1,[int]$x2,[int]$y2)
Add-Type @"
using System; using System.Runtime.InteropServices;
public class M { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int d,int e);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
"@
[M]::SetProcessDPIAware() | Out-Null
[M]::SetCursorPos($x1,$y1) | Out-Null; Start-Sleep -m 300; [M]::mouse_event(2,0,0,0,0); Start-Sleep -m 200
if ($x1 -ne $x2 -or $y1 -ne $y2) { 1..10 | % { [M]::SetCursorPos($x1+($x2-$x1)*$_/10,$y1+($y2-$y1)*$_/10) | Out-Null; [M]::mouse_event(1,0,0,0,0); Start-Sleep -m 60 } }
[M]::mouse_event(4,0,0,0,0); Start-Sleep -m 400
