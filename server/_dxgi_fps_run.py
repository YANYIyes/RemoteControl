# -*- coding: utf-8 -*-
"""UGREEN 虚拟显示器 DXGI 抓帧帧率实测(干净版, 只测主输出 output 0)"""
import sys, time, threading, ctypes
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

# 制造动态画面: 高频移动鼠标(触发画面变化, 模拟远程桌面实时操作)
def animate():
    u = ctypes.windll.user32
    i = 0
    end = time.time() + 60
    while time.time() < end:
        u.SetCursorPos(320 + (i % 400), 240 + ((i // 2) % 300))
        i += 1
        time.sleep(0.004)

print("=== DXGI 主输出抓帧帧率实测 ===", flush=True)

# 枚举输出(仅打印数量, 不逐条打印避免类型问题)
try:
    import dxcam
    info = dxcam.device_info()
    if info is None:
        info = []
    print("  可见 DXGI 输出数: %d" % len(info), flush=True)
except Exception as e:
    print("  device_info err: %s %s" % (type(e).__name__, e), flush=True)

# 动态画面 + 抓帧
t = threading.Thread(target=animate, daemon=True)
t.start()

try:
    cam = dxcam.create(output_idx=0, output_color="BGR")
    cam.start(target_fps=120, video_mode=False)
    time.sleep(1.5)

    # 先等首帧, 确认能抓到
    first = cam.get_latest_frame()
    if first is None:
        # 多等几秒, 可能桌面没变化
        time.sleep(3)
        first = cam.get_latest_frame()
        if first is None:
            print("!! 6秒内0帧: 该输出DXGI抓不到(仍受限)", flush=True)
            cam.stop()
            raise SystemExit

    h, w = first.shape[:2]
    print("  首帧到手: %dx%d (说明 DXGI desktop duplication 可用!)" % (w, h), flush=True)

    # 测 5 秒
    frames = 0
    t0 = time.time()
    while time.time() - t0 < 5.0:
        f = cam.get_latest_frame()
        if f is not None:
            frames += 1
    cam.stop()

    fps = frames / 5.0
    print("", flush=True)
    print(">>> 5秒抓到 %d 帧 -> 实测帧率 %.1f fps (分辨率 %dx%d)" % (frames, fps, w, h), flush=True)
    if fps >= 80:
        print(">>> [✅] 达到 80fps 目标! UGREEN 虚拟显示器支持高帧率截图", flush=True)
    elif fps >= 60:
        print(">>> [🟡] %.0f fps: 接近目标(60-80), 可继续优化" % fps, flush=True)
    else:
        print(">>> [❌] %.0f fps: 未达 80fps(可能仍受虚拟显卡/刷新率限制)" % fps, flush=True)
except SystemExit:
    pass
except Exception as e:
    msg = str(e)
    print(">>> 抓帧失败: %s %s" % (type(e).__name__, msg), flush=True)
    if "0x887A0026" in msg or "ACCESS_LOST" in msg.upper():
        print(">>> [❌] DXGI_ERROR_ACCESS_LOST: 该显示输出仍不支持 desktop duplication", flush=True)

print("== done ==", flush=True)