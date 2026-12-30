# -*- coding: utf-8 -*-
# 强制用 mss 抓帧, 判断 RDP 下 mss 能否出帧
import sys, time
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

try:
    import mss
    import numpy as np
    print("mss+numpy OK")
except Exception as e:
    print("import fail:", e)
    sys.exit(1)

sct = mss.mss()
print("monitors:", len(sct.monitors))
for i, m in enumerate(sct.monitors):
    print("  monitor[%d]: %s" % (i, m))

t0 = time.time()
frames = 0
try:
    for _ in range(10):
        shot = sct.grab(sct.monitors[1])
        arr = np.frombuffer(shot.rgb, dtype=np.uint8).reshape(shot.height, shot.width, 3)
        frames += 1
        time.sleep(0.1)
except Exception as e:
    print("grab fail:", e)

dt = time.time() - t0
print("mss 抓到 %d 帧, 耗时 %.2fs, 帧率约 %.1f fps" % (frames, dt, frames / dt if dt else 0))