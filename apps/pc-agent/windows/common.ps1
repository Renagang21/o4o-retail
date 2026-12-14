# O4O Retail 창 조작 공통 정의. 입력은 환경변수로만 받고, 결과는 JSON 한 줄로 낸다.
# 키 입력·마우스는 SendInput 만 쓴다. 프로세스 종료·임의 명령 실행 코드는 없다.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class O4OWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr h, EnumProc cb, IntPtr l);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion u; }

  static string ClassOf(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, 256); return sb.ToString(); }
  static readonly HashSet<string> ShellClasses = new HashSet<string> { "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW", "Windows.UI.Core.CoreWindow" };

  /*
   * 보이는 최상위 창. 작업표시줄에 보이는 창(taskbar)을 따로 표시한다:
   * 숨김(cloaked, 다른 가상 데스크톱·일시 중단 앱)·소유 창(대화상자)·도구 창·셸 창·제목 없는 창은 작업표시줄에 없다.
   * 최소화한 창은 포함한다. UWP 앱(ApplicationFrameHost)은 안쪽 실제 앱의 프로세스로 바꾼다.
   */
  public static List<object[]> List() {
    var r = new List<object[]>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, 512);
      uint pid; GetWindowThreadProcessId(h, out pid);
      bool owned = GetWindow(h, 4) != IntPtr.Zero; // GW_OWNER: 대화상자 등
      int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4); // DWMWA_CLOAKED
      long ex = GetWindowLongPtr(h, -20).ToInt64(); // GWL_EXSTYLE
      bool tool = (ex & 0x80) != 0 && (ex & 0x40000) == 0; // WS_EX_TOOLWINDOW 이면서 WS_EX_APPWINDOW 아님
      string cls = ClassOf(h);
      bool taskbar = cloaked == 0 && !owned && !tool && sb.Length > 0 && !ShellClasses.Contains(cls);
      uint app = pid;
      if (cls == "ApplicationFrameWindow") {
        EnumChildWindows(h, (c, l2) => { uint cp; GetWindowThreadProcessId(c, out cp); if (cp != pid) { app = cp; return false; } return true; }, IntPtr.Zero);
      }
      r.Add(new object[] { h.ToInt64(), (long)app, sb.ToString(), IsIconic(h), owned, taskbar });
      return true;
    }, IntPtr.Zero);
    return r;
  }

  static INPUT Key(ushort vk, ushort scan, uint flags) {
    var i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i;
  }
  public static uint Click(int x, int y) {
    SetCursorPos(x, y);
    var down = new INPUT(); down.type = 0; down.u.mi.dwFlags = 0x0002;
    var up = new INPUT(); up.type = 0; up.u.mi.dwFlags = 0x0004;
    return SendInput(2, new INPUT[] { down, up }, Marshal.SizeOf(typeof(INPUT)));
  }
  public static uint Type(string text) {
    var list = new List<INPUT>();
    foreach (char c in text) { list.Add(Key(0, c, 0x0004)); list.Add(Key(0, c, 0x0004 | 0x0002)); }
    return SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }
  public static uint Press(ushort vk) {
    return SendInput(2, new INPUT[] { Key(vk, 0, 0), Key(vk, 0, 0x0002) }, Marshal.SizeOf(typeof(INPUT)));
  }
}
"@

function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4)) }
function Get-Hwnd {
  if ($env:O4O_HWND -notmatch '^[0-9]{1,19}$') { throw 'O4O_HWND' }
  return [IntPtr]::new([long]$env:O4O_HWND)
}
