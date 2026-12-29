param($x,$y)
Add-Type @"
using System; using System.Runtime.InteropServices;
public class H { [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l); }
"@
$h=(Get-Process electron | ? MainWindowHandle | select -First 1).MainWindowHandle
"Trefferart bei $x,$y (2 = Griff zum Verschieben, 1 = Inhalt): $([H]::SendMessage($h,0x84,[IntPtr]0,[IntPtr](($y -shl 16) -bor $x)))"
