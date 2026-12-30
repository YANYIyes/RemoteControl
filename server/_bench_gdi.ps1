# GDIPlus screen capture benchmark (C# inline compile)
$code = @'
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public class GdiBench {
    [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    const uint KEYEVENTF_KEYUP = 0x0002;
    const byte VK_SCROLL = 0x91;

    public static void ToggleScreen() {
        keybd_event(VK_SCROLL, 0, 0, UIntPtr.Zero);
        keybd_event(VK_SCROLL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }

    public static void Run(int n, string label, bool vary) {
        Rectangle b = Screen.PrimaryScreen.Bounds;
        Bitmap bmp = new Bitmap(b.Width, b.Height, PixelFormat.Format24bppRgb);
        Graphics g = Graphics.FromImage(bmp);

        double[] t = new double[n];

        for (int i = 0; i < 10; i++) g.CopyFromScreen(b.X, b.Y, 0, 0, b.Size, CopyPixelOperation.SourceCopy);

        Stopwatch sw = new Stopwatch();
        Stopwatch total = Stopwatch.StartNew();
        for (int i = 0; i < n; i++) {
            if (vary && i % 5 == 0) ToggleScreen();
            sw.Restart();
            g.CopyFromScreen(b.X, b.Y, 0, 0, b.Size, CopyPixelOperation.SourceCopy);
            sw.Stop();
            t[i] = sw.Elapsed.TotalMilliseconds;
        }
        total.Stop();

        double[] sorted = (double[])t.Clone();
        Array.Sort(sorted);
        double sum = 0; foreach (double x in t) sum += x;
        double avg = sum / n;
        double var2 = 0; foreach (double x in t) var2 += (x - avg) * (x - avg);
        double sd = Math.Sqrt(var2 / n);
        double mx = 0, mn = 1e9; foreach (double x in t) { if (x > mx) mx = x; if (x < mn) mn = x; }
        double p95 = sorted[(int)(n * 0.95) - 1];

        Console.WriteLine();
        Console.WriteLine("=== " + label + " (" + n + " frames @ " + b.Width + "x" + b.Height + ") ===");
        Console.WriteLine("total time  : " + total.Elapsed.TotalMilliseconds.ToString("F1") + " ms");
        Console.WriteLine("avg FPS     : " + (n / total.Elapsed.TotalSeconds).ToString("F1"));
        Console.WriteLine("per-frame avg: " + avg.ToString("F2") + " ms");
        Console.WriteLine("          med: " + sorted[n / 2].ToString("F2") + " ms");
        Console.WriteLine("          min: " + mn.ToString("F2") + " ms");
        Console.WriteLine("          max: " + mx.ToString("F2") + " ms");
        Console.WriteLine("          p95: " + p95.ToString("F2") + " ms");
        Console.WriteLine("          jitter(sd): " + sd.ToString("F2") + " ms");
        Console.WriteLine("capture-only limit: " + (1000.0 / avg).ToString("F0") + " fps");

        g.Dispose(); bmp.Dispose();
    }
}
'@

$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies System.Drawing.dll,System.Windows.Forms.dll

Write-Host "============================================================"
Write-Host "GDIPlus capture benchmark (CopyFromScreen)"
Write-Host "============================================================"

[GdiBench]::Run(300, "scene1 - static", $false)
[GdiBench]::Run(600, "scene2 - varying(heavy, every frame)", $true)
