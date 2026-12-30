# -*- coding: utf-8 -*-
"""
GDIPlus 抓屏性能基准测试。
测两种场景:
  1) 静止/静态画面: 连续抓 N 帧, 测纯抓屏吞吐
  2) 画面变动: 屏幕持续变化时抓屏, 看是否有性能差异
另测: 每帧抓屏耗时分布 + 帧内容指纹(判断是否真拿到新帧)
"""
import sys, time, statistics
sys.stdout.reconfigure(encoding='utf-8')

import clr
clr.AddReference("System.Drawing")
clr.AddReference("System.Windows.Forms")
from System.Drawing import Bitmap, Graphics, Size, CopyPixelOperation
from System.Drawing.Imaging import PixelFormat
from System.Windows.Forms import Screen
import System.Drawing

W, H = 1920, 1080
N = 300          # 每个场景抓多少帧

def make_bitmap():
    return Bitmap(W, H, PixelFormat.Format24bppRgb)

def grab(g_bmp, g_src, bmp, src_bounds):
    g_bmp.CopyFromScreen(src_bounds.X, src_bounds.Y, 0, 0, src_bounds.Size,
                         CopyPixelOperation.SourceCopy)

def run(label, n):
    src = Screen.PrimaryScreen.Bounds
    bmp = make_bitmap()
    g_bmp = Graphics.FromImage(bmp)
    times = []
    sigs = []
    t_start = time.perf_counter()
    for i in range(n):
        t0 = time.perf_counter()
        g_bmp.CopyFromScreen(src.X, src.Y, 0, 0, src.Size, CopyPixelOperation.SourceCopy)
        t1 = time.perf_counter()
        times.append((t1 - t0) * 1000.0)
        # 每 30 帧取一次像素指纹(看内容是否变化)
        if i % 30 == 0:
            # 取一小块算和, 判断画面是否相同
            px = bmp.GetPixel(100, 100)
            sigs.append((px.R, px.G, px.B))
    total = time.perf_counter() - t_start
    g_bmp.Dispose(); bmp.Dispose()

    times_sorted = sorted(times)
    print(f"\n=== {label} ({n} 帧 @ {W}x{H}) ===")
    print(f"总耗时      : {total*1000:.1f} ms")
    print(f"平均 FPS    : {n/total:.1f}")
    print(f"单帧耗时 平均: {statistics.mean(times):.2f} ms")
    print(f"          中位: {statistics.median(times):.2f} ms")
    print(f"          最小: {times_sorted[0]:.2f} ms")
    print(f"          最大: {times_sorted[-1]:.2f} ms")
    print(f"          P95 : {times_sorted[int(len(times)*0.95)-1]:.2f} ms")
    print(f"          抖动(标准差): {statistics.stdev(times):.2f} ms")
    print(f"理论上限    : {1000.0/statistics.mean(times):.1f} fps (纯抓屏)")
    return times

print("=" * 60)
print("GDIPlus 抓屏性能基准")
print("=" * 60)
print(f"主显示器: {Screen.PrimaryScreen.Bounds.Width}x{Screen.PrimaryScreen.Bounds.Height}")

# 场景1: 连续抓(屏幕此时基本静止)
t1 = run("场景1 - 连续抓屏(静态画面)", N)

# 场景2: 再抓一轮(此时前面的抓屏已经跑过, 缓冲状态不同)
print("\n>>> 提示: 若需测 '画面变动' 场景, 请在此期间移动鼠标/播放视频 <<<")
time.sleep(2)
t2 = run("场景2 - 连续抓屏(任意状态)", N)

print("\n" + "=" * 60)
print("结论参考:")
avg1 = statistics.mean(t1); avg2 = statistics.mean(t2)
print(f"  两次平均单帧耗时: {avg1:.2f} ms / {avg2:.2f} ms")
print(f"  对应纯抓屏上限  : {1000/avg1:.0f} fps / {1000/avg2:.0f} fps")
print("=" * 60)
