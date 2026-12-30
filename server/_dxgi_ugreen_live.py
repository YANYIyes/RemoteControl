# -*- coding: utf-8 -*-
"""UGREEN 虚拟显示器 DXGI 实测(动态画面): 画面变化下抓帧, 测真实可达到帧率"""
import sys, time, threading, subprocess, ctypes
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

# ===== 制造动态画面: 后台开一个不停翻动的动画窗口 =====
def _animate():
    # 用 PowerShell 弹一个高频刷新的窗口不太好做; 改用循环移动鼠标光标(触发画面变化/光标重绘)
    import ctypes
    u = ctypes.windll.user32
    for i in range(int(60*10)):
        x = (i % 200) + 100
        y = (i // 200) % 100 + 100
        u.SetCursorPos(x, y)
        time.sleep(0.01)  # ~100次/秒移动光标 -> 持续画面变化

# ===== 1) DXGI 设备列表 =====
print("=== 1) DXGI 设备 ===\n")
try:
    import dxcam
    info = dxcam.device_info()
    if not info:
        print("  (无 DXGI 输出设备可枚举)")
    for di in info or []:
        print("  ", di)
except Exception as e:
    print("  设备枚举失败:", type(e).__name__, e)

# ===== 2) 动态画面下抓帧实测 =====
print("\n=== 2) DXGI 抓帧(动态画面, 测真实帧率上限) ===\n")
try:
    import dxcam
    # 先尝试所有输出, 找能抓到且帧率最高的
    best = None
    for idx in range(1 if not (dxcam.device_info() or []) else len(dxcam.device_info() or [])):
        try:
            cam = dxcam.create(output_idx=idx, output_color="BGR")
            cam.start(target_fps=120, video_mode=False)
            time.sleep(1)
            f = cam.get_latest_frame()
            cam.stop()
            if f is not None:
                h, w = f.shape[:2]
                print(f"  输出{idx}: 可抓 {w}x{h}")
                if best is None or (w*h > best[1]):
                    best = (idx, w*h, cam)
            else:
                print(f"  输出{idx}: 抓不到帧(ACCESS_LOST)")
        except Exception as e:
            print(f"  输出{idx}: err {type(e).__name__} {e}")

    # 用最佳输出实测
    if best:
        idx = best[0]
        t = threading.Thread(target=_animate, daemon=True); t.start()
        cam = dxcam.create(output_idx=idx, output_color="BGR")
        cam.start(target_fps=120, video_mode=False)
        time.sleep(2)
        frames = 0
        t0 = time.time()
        while time.time()-t0 < 5.0:
            f = cam.get_latest_frame()
            if f is not None: frames += 1
        cam.stop()
        fps = frames/5.0
        h, w = cam.get_latest_frame().shape[:2] if cam.get_latest_frame() is not None else (0,0)
        print(f"\n  ★ 动态画面下实测: 5秒抓 {frames} 帧 -> {fps:.1f} fps (输出{idx})")
        if fps >= 80: print(f"  ✅ 达到 80fps 目标! (UGREEN 虚拟显示器支持)")
        elif fps >= 60: print(f"  🟡 60~80fps, 够流畅但未满 80 (接近达标)")
        else: print(f"  ❌ 仅 {fps:.1f}fps, 未达 80fps")
    else:
        print("  ❌ 所有输出都抓不到帧 -> 该虚拟显示器仍不支持 DXGI Desktop Duplication")
except Exception as e:
    print("  抓帧失败:", type(e).__name__, e)
    if "0x887A0026" in str(e) or "ACCESS_LOST" in str(e).upper():
        print("  (DXGI_ERROR_ACCESS_LOST: 即使 console 会话, 该虚拟显卡显示仍无法 duplication)")

print("\n=== 会话类型(确认 console) ===")
try:
    r = subprocess.run(["query","session"], capture_output=True, text=True)
    print(r.stdout or r.stderr)
except Exception as e:
    print("  err:", e)