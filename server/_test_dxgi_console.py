# -*- coding: utf-8 -*-
# 在 console 会话下测 dxcam 能否高速抓帧(80fps 可行性)
# 结果写入文件 console_dxgi_result.txt 供主会话读取
import sys, time, os
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

RESULT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "console_dxgi_result.txt")

def log(msg):
    print(msg, flush=True)
    with open(RESULT, "a", encoding="utf-8") as f:
        f.write(msg + "\n")

# 清空旧结果
open(RESULT, "w", encoding="utf-8").close()

# 记录本进程会话
try:
    from ctypes import windll, wintypes
    sid = windll.kernel32.WTSGetActiveConsoleSessionId() if hasattr(windll.kernel32, "WTSGetActiveConsoleSessionId") else None
    # 进程会话 ID
    pid = os.getpid()
    import subprocess
    out = subprocess.run(["powershell", "-NoProfile", "-Command",
        "(Get-Process -Id %d).SessionId" % pid], capture_output=True, text=True)
    log("dxcam-test 进程 SessionId: %s" % (out.stdout.strip() or out.stderr.strip()))
    log("活动控制台 SessionId: %s" % sid)
except Exception as e:
    log("会话探测失败: %s" % e)

log("=== dxcam 设备探测 (console) ===")
try:
    import dxcam
    info = dxcam.device_info()
    log("device_info: %s" % info)
except Exception as e:
    log("device_info FAIL: %r" % e)

# 尝试创建抓帧
log("=== 尝试 dxcam 抓帧 (console) ===")
for idx in (0, 1):
    try:
        cam = dxcam.create(output_idx=idx, output_color="RGB")
        if cam is None:
            log("  [%d] create -> None" % idx)
            continue
        log("  [%d] create OK region=%s" % (idx, cam.region))
        cam.start(target_fps=120, video_mode=False)
        time.sleep(1.5)
        t0 = time.time()
        got = 0
        last = None
        while time.time() - t0 < 5.0:
            f = cam.get_latest_frame()
            if f is not None and f is not last:
                got += 1
                last = f
            time.sleep(0.005)
        dt = time.time() - t0
        fps = got / dt if dt else 0
        log("  [%d] 采样%.2fs got=%d帧 ≈ %.1f fps" % (idx, dt, got, fps))
        try:
            cam.stop()
        except Exception:
            pass
    except Exception as e:
        log("  [%d] FAIL: %r" % (idx, e))

log("=== 完成 ===")

# 若没能创建 dxcam, 顺便测 mss
log("=== mss fallback 测试 (console) ===")
try:
    import mss
    import numpy as np
    sct = mss.mss()
    t0 = time.time()
    got = 0
    while time.time() - t0 < 5.0:
        shot = sct.grab(sct.monitors[1])
        np.frombuffer(shot.rgb, dtype=np.uint8).reshape(shot.height, shot.width, 3)
        got += 1
    dt = time.time() - t0
    log("  mss 采样%.2fs got=%d帧 ≈ %.1f fps (monitor=%s)" % (dt, got, got/dt if dt else 0, sct.monitors[1]))
except Exception as e:
    log("  mss FAIL: %r" % e)