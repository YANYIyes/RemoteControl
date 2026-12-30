# -*- coding: utf-8 -*-
"""
DXGI 抓屏性能基准测试 (dxcam)
极限变动场景: 持续制造画面变化(ScrollLock 灯切换 + 全屏窗口拖动模拟)
"""
import sys, time, statistics, ctypes
sys.stdout.reconfigure(encoding='utf-8')

import dxcam
import numpy as np

N = 600
MAX_FPS = 0   # 0 = 尽量快

VK_SCROLL = 0x91
KEYEVENTF_KEYUP = 0x0002
user32 = ctypes.windll.user32

def toggle_screen():
    user32.keybd_event(VK_SCROLL, 0, 0, 0)
    user32.keybd_event(VK_SCROLL, 0, KEYEVENTF_KEYUP, 0)

def run(label, n, vary):
    cam = dxcam.create(output_color="RGB", processor_backend="numpy")
    cam.start(target_fps=MAX_FPS, video_mode=False)
    time.sleep(0.5)  # 让后台线程预热

    times = []
    sigs = []
    captured = 0
    t_total = time.perf_counter()
    for i in range(n):
        if vary and i % 2 == 0:
            toggle_screen()
        t0 = time.perf_counter()
        frame = cam.get_latest_frame()
        t1 = time.perf_counter()
        if frame is not None:
            captured += 1
            times.append((t1 - t0) * 1000.0)
            if i % 50 == 0:
                sigs.append(int(frame[100:110, 100:110].sum()))
    total = time.perf_counter() - t_total
    tl = sorted(times)
    cam.stop()
    del cam

    print(f"\n=== {label} ({n} 次取样, vary={vary}) ===")
    print(f"总耗时        : {total*1000:.1f} ms")
    print(f"实际取到新帧  : {captured}/{n}  ({captured/n*100:.0f}%)")
    print(f"等效 FPS      : {captured/total:.1f}")
    if times:
        print(f"单帧耗时 平均 : {statistics.mean(times):.2f} ms")
        print(f"          中位 : {statistics.median(times):.2f} ms")
        print(f"          最小 : {tl[0]:.2f} ms")
        print(f"          最大 : {tl[-1]:.2f} ms")
        print(f"          P95  : {tl[int(len(tl)*0.95)-1]:.2f} ms")
        print(f"          抖动 : {statistics.stdev(times):.2f} ms")
        print(f"纯抓屏上限    : {1000.0/statistics.mean(times):.0f} fps (仅取样, 不含后台抓取)")
    print(f"指纹采样      : {sigs[:6]}")

print("=" * 60)
print("DXGI (dxcam) 抓屏性能基准")
print("=" * 60)

run("场景1 - 静态", 600, False)
run("场景2 - 极限变动(每2次切换)", 600, True)

# 额外: 测后台持续抓取的吞吐(用 start+get_latest_frame 的真实极限)
print("\n" + "=" * 60)
print("附加: 后台连续抓取吞吐 (target_fps=0 全速)")
print("=" * 60)
cam = dxcam.create(output_color="RGB", processor_backend="numpy")
cam.start(target_fps=0, video_mode=False)
time.sleep(1.0)
frames = 0
t0 = time.perf_counter()
while time.perf_counter() - t0 < 5.0:
    f = cam.get_latest_frame()
    if f is not None:
        frames += 1
    toggle_screen()   # 持续制造变化
el = time.perf_counter() - t0
cam.stop()
print(f"5 秒内取到: {frames} 帧")
print(f"持续吞吐  : {frames/el:.1f} fps (极限变动)")
