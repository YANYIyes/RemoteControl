# -*- coding: utf-8 -*-
# 用 output_idx=0 (AMD Radeon HD 6570) 创建 dxcam, 实测能否高速出帧 => 80fps 可行性最终裁决
import sys, time
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import dxcam

print("dxcam version:", dxcam.__version__ if hasattr(dxcam,'__version__') else "?")

# AMD 是唯一输出, output_idx=0
try:
    cam = dxcam.create(output_idx=0, output_color="RGB")
    print("create(output_idx=0) ->", cam)
    if cam is None:
        print("create returned None (无可用输出)")
        sys.exit(0)
    print("region:", cam.region)
except Exception as e:
    print("create FAIL:", repr(e))
    sys.exit(1)

# 启动后台抓帧
try:
    cam.start(target_fps=120, video_mode=False)
    print("cam.start(120fps) OK")
except Exception as e:
    print("cam.start FAIL:", repr(e))
    sys.exit(1)

# 预热
time.sleep(1.5)

# 测帧率: 采样次数 = 抓帧间隔
print("=== 实时帧率测试 (采样 5 秒) ===")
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
print("采样 %.2fs, got %d 帧, ≈ %.1f fps" % (dt, got, fps))
print("每帧大概间隔: %.1f ms" % (1000.0/fps if fps else 0))

cam.stop()
print("DONE")