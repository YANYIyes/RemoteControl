# -*- coding: utf-8 -*-
"""UGREEN 虚拟显示器 DXGI 实测: 显示器列表 + DXGI 设备 + 抓帧帧率"""
import sys, time
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

print("=== 1) 显示器列表 (Win32_DesktopMonitor) ===")
try:
    import subprocess
    r = subprocess.run(["powershell","-NoProfile","-Command",
        "Get-CimInstance -ClassName Win32_DesktopMonitor | Select-Object Name, ScreenWidth, ScreenHeight | Format-List"], capture_output=True, text=True)
    print(r.stdout if r.stdout.strip() else "(无显示器信息)")
except Exception as e:
    print("  err:", e)

print("\n=== 2) DXGI 设备 (dxcam) ===")
try:
    import dxcam
    info = dxcam.device_info()
    print("  DXGI 输出数:", len(info) if info else 0)
    for d in (info or []):
        print("   ", d)
except ImportError:
    print("  dxcam 未装 -> 先测会话是否支持 desktop duplication")
except Exception as e:
    print("  err:", type(e).__name__, e)

print("\n=== 3) DXGI Desktop Duplication 实际抓帧 ===\n")
try:
    import dxcam
    cam = dxcam.create(output_idx=0, output_color="BGR")
    cam.start(target_fps=120, video_mode=False)
    time.sleep(2)  # 等首帧
    # 测 5 秒实际帧率
    frames = 0
    t0 = time.time()
    while time.time() - t0 < 5.0:
        fr = cam.get_latest_frame()
        if fr is not None:
            frames += 1
    cam.stop()
    fps = frames / 5.0
    print(f"  5 秒抓到 {frames} 帧 -> 实际帧率 ≈ {fps:.1f} fps")
except Exception as e:
    # 捕获 ACCESS_LOST 等具体错误码
    msg = str(e)
    if "0x887A0026" in msg or "Access is lost" in msg or "ACCESS_LOST" in msg:
        print("  !! DXGI_ERROR_ACCESS_LOST (0x887A0026): 当前显示输出不支持 desktop duplication")
    else:
        print("  DXGI 抓帧 err:", type(e).__name__, msg)
    print("  (0 帧 = 没抓到, 说明该虚拟显示器仍无法 DXGI 抓屏)")

print("\n=== 会话类型提示 ===")
try:
    import subprocess
    r = subprocess.run(["query","session"], capture_output=True, text=True)
    print(r.stdout or r.stderr)
except Exception as e:
    print("  (query session 不可用)")