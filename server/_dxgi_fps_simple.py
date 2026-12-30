# -*- coding: utf-8 -*-
"""UGREEN 虚拟显示器 DXGI 抓帧帧率实测(精简版, 只测主输出, 实时刷输出)"""
import sys, time, threading, subprocess
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
def p(s=""): print(s, flush=True)

# 制造动态画面: 高频移动鼠标光标(触发画面变化)
def animate():
    import ctypes
    u = ctypes.windll.user32
    i = 0
    end = time.time() + 60
    while time.time() < end:
        u.SetCursorPos(100 + (i % 300), 100 + ((i // 3) % 200))
        i += 1
        time.sleep(0.005)

p("=== DXGI 主输出抓帧实测 ===")
try:
    import dxcam
    info = dxcam.device_info() or []
    p("  可见输出数: %d" % len(info))
    for d in info:
        p("   ", str(d))
except Exception as e:
    p("  device_info err: %s %s" % (type(e).__name__, e))

p("")
t = threading.Thread(target=animate, daemon=True)
t.start()
try:
    cam = dxcam.create(output_idx=0, output_color="BGR")
    cam.start(target_fps=120, video_mode=False)
    time.sleep(1.5)
    frames = 0
    t0 = time.time()
    while time.time() - t0 < 5.0:
        f = cam.get_latest_frame()
        if f is not None:
            frames += 1
    cam.stop()
    h = w = 0
    last = cam.get_latest_frame()
    if last is not None:
        h, w = last.shape[:2]
    p("")
    p(">>> 5秒抓到 %d 帧 -> 实测帧率 ~%.1f fps (分辨率 %dx%d)" % (frames, frames/5.0, w, h))
    if frames/5.0 >= 80:
        p(">>> ✅ 达到80fps目标! UGREEN虚拟显示器可行")
    elif frames/5.0 >= 60:
        p(">>> 🟡 60~80fps(接近目标)")
    else:
        p(">>> ❌ 低于60fps: 仍受限")
except Exception as e:
    msg = str(e)
    p("")
    p(">>> 抓帧失败: %s %s" % (type(e).__name__, msg))
    if "0x887A0026" in msg or "ACCESS_LOST" in msg.upper():
        p(">>> ❌ DXGI_ERROR_ACCESS_LOST: 该显示输出仍不支持 desktop duplication")
print("== done ==", flush=True)