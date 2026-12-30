# -*- coding: utf-8 -*-
# 单独探测 dxcam 可用输出设备, 判断 DXGI 桌面复制在当前会话是否可用
import sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import dxcam

print("=== dxcam.device_info() ===")
try:
    info = dxcam.device_info()
    print(type(info), info)
    # 打印每个输出
    if isinstance(info, list):
        for i, d in enumerate(info):
            print("  device[%d]: %r" % (i, d))
    elif isinstance(info, dict):
        for k, v in info.items():
            print("  %s: %r" % (k, v))
except Exception as e:
    print("device_info FAIL:", repr(e))

print()
print("=== dxcam.__version__ / 安装状态 ===")
import importlib.metadata
try:
    print("dxcam version:", importlib.metadata.version("dxcam"))
except Exception as e:
    print("version fail:", e)