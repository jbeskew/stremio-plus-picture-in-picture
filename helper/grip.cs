// Companion for the Stremio Plus PiP helper (compiled to grip.exe by install.ps1).
//   grip.exe --monitor      prints the device name of the monitor Stremio is on (e.g. \\.\DISPLAY2)
//   grip.exe <mpv pid>      adds invisible, generous resize zones around the mpv PiP window until it exits
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static class N
{
    [StructLayout(LayoutKind.Sequential)] public struct RC { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct MI { public int cbSize; public RC rcMonitor, rcWork; public int flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; }
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RC r);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
    public delegate bool MonEnum(IntPtr m, IntPtr dc, IntPtr rc, IntPtr d);
    [DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonEnum cb, IntPtr d);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr m, ref MI mi);
}

class Shared
{
    public static IntPtr Hwnd;
    public static double Scale = 1;
}

class Grip : Form
{
    public int Dir; // 1 L, 2 R, 3 T, 4 TL, 5 TR, 6 B, 7 BL, 8 BR
    bool drag; Point start; N.RC r0;

    public Grip(int dir)
    {
        Dir = dir;
        FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
        BackColor = Color.Black; Opacity = 0.01; TopMost = true;
        switch (dir)
        {
            case 1: case 2: Cursor = Cursors.SizeWE; break;
            case 3: case 6: Cursor = Cursors.SizeNS; break;
            case 4: case 8: Cursor = Cursors.SizeNWSE; break;
            default: Cursor = Cursors.SizeNESW; break;
        }
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams
    {
        get { var cp = base.CreateParams; cp.ExStyle |= 0x08000000 | 0x80 | 0x8; return cp; } // NOACTIVATE | TOOLWINDOW | TOPMOST
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        drag = true; start = Cursor.Position; N.GetWindowRect(Shared.Hwnd, out r0); Capture = true;
    }
    protected override void OnMouseUp(MouseEventArgs e) { drag = false; Capture = false; }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (!drag) return;
        Point c = Cursor.Position;
        int dx = c.X - start.X, dy = c.Y - start.Y;
        int w0 = r0.R - r0.L, h0 = r0.B - r0.T;
        double ar = (double)w0 / h0;
        bool L = Dir == 1 || Dir == 4 || Dir == 7, R = Dir == 2 || Dir == 5 || Dir == 8;
        bool T = Dir == 3 || Dir == 4 || Dir == 5, B = Dir == 6 || Dir == 7 || Dir == 8;
        int nw = w0 + (R ? dx : L ? -dx : 0);
        int nh = h0 + (B ? dy : T ? -dy : 0);
        if (!(L || R)) nw = (int)(nh * ar);
        else if (!(T || B)) nh = (int)(nw / ar);
        else if (Math.Abs(nw - w0) / (double)w0 >= Math.Abs(nh - h0) / (double)h0) nh = (int)(nw / ar);
        else nw = (int)(nh * ar);
        int min = (int)(220 * Shared.Scale);
        if (nw < min) { nw = min; nh = (int)(nw / ar); }
        int x = L ? r0.R - nw : r0.L;
        int y = T ? r0.B - nh : r0.T;
        N.SetWindowPos(Shared.Hwnd, IntPtr.Zero, x, y, nw, nh, 0x0004 | 0x0010); // NOZORDER | NOACTIVATE
    }
}

static class Program
{
    static Grip[] grips = new Grip[13];

    static void Place(Grip g, int x, int y, int w, int h)
    {
        if (!g.Visible) g.Show();
        N.SetWindowPos(g.Handle, new IntPtr(-1), x, y, w, h, 0x0010 | 0x0040); // HWND_TOPMOST, NOACTIVATE | SHOWWINDOW
    }
    static void Hide(Grip g) { if (g != null && g.Visible) g.Hide(); }

    static void Layout()
    {
        var h = Shared.Hwnd;
        if (!N.IsWindow(h)) { Application.Exit(); return; }
        N.RC r; N.GetWindowRect(h, out r);
        bool hide = !N.IsWindowVisible(h) || N.IsIconic(h) || N.IsZoomed(h);
        if (!hide)
        {
            var mi = new N.MI(); mi.cbSize = Marshal.SizeOf(typeof(N.MI));
            if (N.GetMonitorInfo(N.MonitorFromWindow(h, 2), ref mi))
                hide = r.L <= mi.rcMonitor.L && r.T <= mi.rcMonitor.T && r.R >= mi.rcMonitor.R && r.B >= mi.rcMonitor.B; // fullscreen
        }
        if (hide) { for (int i = 1; i <= 12; i++) Hide(grips[i]); return; }
        Shared.Scale = Math.Max(1.0, N.GetDpiForWindow(h) / 96.0);
        int o = Math.Max(3, (int)(3 * Shared.Scale)), n = Math.Max(2, (int)(6 * Shared.Scale)), len = (int)(30 * Shared.Scale);
        int W = r.R - r.L, H = r.B - r.T;
        // thin outside strips along the edges (only a few px beyond the border)
        Place(grips[1], r.L - o, r.T + len, o, H - 2 * len);
        Place(grips[2], r.R, r.T + len, o, H - 2 * len);
        Place(grips[3], r.L + len, r.T - o, W - 2 * len, o);
        Place(grips[4], r.L + len, r.B, W - 2 * len, o);
        // corners: an L along both sides of each corner, so you can grab the border near the corner
        Place(grips[5], r.L - o, r.T - o, len + o, o + n);
        Place(grips[6], r.L - o, r.T + n, o + n, len - n);
        Place(grips[7], r.R - len, r.T - o, len + o, o + n);
        Place(grips[8], r.R - n, r.T + n, n + o, len - n);
        Place(grips[9], r.L - o, r.B - n, len + o, n + o);
        Place(grips[10], r.L - o, r.B - len, o + n, len - n);
        Place(grips[11], r.R - len, r.B - n, len + o, n + o);
        Place(grips[12], r.R - n, r.B - len, n + o, len - n);
    }

    [STAThread]
    static int Main(string[] a)
    {
        N.SetProcessDpiAwarenessContext(new IntPtr(-4));
        if (a.Length == 1 && a[0] == "--monitor")
        {
            foreach (var p in Process.GetProcessesByName("stremio-shell-ng"))
            {
                if (p.MainWindowHandle == IntPtr.Zero) continue;
                var mi = new N.MI(); mi.cbSize = Marshal.SizeOf(typeof(N.MI));
                IntPtr mon = N.MonitorFromWindow(p.MainWindowHandle, 2);
                if (N.GetMonitorInfo(mon, ref mi))
                {
                    int idx = 0, found = -1;
                    N.EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (m, dc, rc, d) => { if (m == mon) found = idx; idx++; return true; }, IntPtr.Zero);
                    Console.WriteLine(found + " " + mi.dev); return 0;
                }
            }
            return 1;
        }
        int pid;
        if (a.Length < 1 || !int.TryParse(a[0], out pid)) return 2;
        Process mpv;
        try { mpv = Process.GetProcessById(pid); } catch { return 3; }
        for (int i = 0; i < 100 && mpv.MainWindowHandle == IntPtr.Zero; i++) { System.Threading.Thread.Sleep(100); mpv.Refresh(); if (mpv.HasExited) return 4; }
        if (mpv.MainWindowHandle == IntPtr.Zero) return 5;
        Shared.Hwnd = mpv.MainWindowHandle;
        Application.EnableVisualStyles();
        int[] dirs = { 0, 1, 2, 3, 6, 4, 4, 5, 5, 7, 7, 8, 8 };
        for (int i = 1; i <= 12; i++) grips[i] = new Grip(dirs[i]);
        var timer = new Timer { Interval = 40 };
        timer.Tick += (s, e) => { if (mpv.HasExited) Application.Exit(); else Layout(); };
        timer.Start();
        Layout();
        Application.Run();
        return 0;
    }
}
