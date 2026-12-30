# -*- coding: utf-8 -*-
"""UGREEN 虚拟显示器 4K60/1080p120 实际 DXGI 抓屏测试"""
import sys, time
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

print("=== 1) 显卡 / 显示拓扑 ===\n")
try:
    import dxcam
    info = dxcam.device_info()
    print("DXGI 设备:")
    for d in info:
        print("  ", d)
except Exception as e:
    print("  dxcam.device_info err:", type(e).__name__, e)
    # 回退: wmic 被移除, 用 powershell 查显示
    try:
        import subprocess
        r = subprocess.run(["powershell","-NoProfile","-Command",
            "Get-CimInstance -ClassName Win32_VideoController | Select-Object Name, CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate | Format-List"], capture_output=True, text=True)
        print(r.stdout)
    except Exception as e2:
        print("  powershell err:", e2)

print("\n=== 2) DXGI Desktop Duplication 抓帧测试 ===\n")
try:
    cam = dxcam.create(output_idx=0, output_color="BGR")
    cam.start(target_fps=120, video_mode=False)
    time.sleep(2)  # 等首帧
    n = 0
    t0 = time.time()
    fps_window = 0.0
    # 测 5 秒实际帧率
    while time.time() - t0 < 5.0:
        frame = cam.get_latest_frame()
        if frame is not None:
            n += 1
    cam.stop()
    fps = n / 5.0
    print(f"  5 秒抓到 {n} 帧 -> 实际帧率 ≈ {fps:.1f} fps")
    if frame is not None:
        h, w = frame.shape[:2]
        print(f"  首帧尺寸: {w}x{h}")
    else:
        print("  !! 0 帧: DXGI ACCESS_LOST 或未捕获 (和之前 GameViewer 一样失败)")
except Exception as e:
    print("  DXGI 抓帧 err:", type(e).__name__, e)
    print("  (若 ACCESS_LOST 0x887A0026 = 该虚拟显示器仍不支持 desktop duplication)")