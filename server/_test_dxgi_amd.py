# -*- coding: utf-8 -*-
# 测试 dxcam 抓 AMD Radeon HD 6570 真实输出能否高速出帧(判断 80fps 可行性)
import sys, time
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

import dxcam

print("=== dxcam 设备探测 ===")
try:
    cams = dxcam.device_info()  # 列出所有 DXGI 输出设备
    print("device_info:", cams)
except Exception as e:
    print("device_info fail:", e)

# dxcam.create 抓指定输出: 尝试主屏(虚拟显示)和各输出
for idx, label in [(0, "0(默认/虚拟显示)"), (1, "1(尝试AMD)")]:
    try:
        cam = dxcam.create(output_idx=idx, output_color="RGB")
        name = "cam"+str(idx)
        if cam is None:
            print(f"[{label}] create -> None")
            continue
        region = cam.region
        print(f"[{label}] create OK region={region}")
        cam.start(target_fps=120, video_mode=False)
        time.sleep(1.0)
        t0 = time.time()
        got = 0
        for _ in range(30):
            f = cam.get_latest_frame()
            if f is not None:
                got += 1
            time.sleep(0.01)
        dt = time.time() - t0
        fps = got / dt if dt else 0
        print(f"[{label}] 30次采样 got={got} frames, {dt:.2f}s ≈ {fps:.1f} fps")
        cam.stop()
    except Exception as e:
        print(f"[{label}] FAIL: {e}")