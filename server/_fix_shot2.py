# -*- coding: utf-8 -*-
# 修复 screenshot_fast.py: DXGI access-lost(0x887A0026) 拿不到帧时自动回退 mss 兜底
import sys

src = open('screenshot_fast.py', encoding='utf-8').read()

OLD = '''def grab_latest_raw():
    """取最新帧(numpy RGB), 无则 None"""
    if cam is not None:
        try:
            return cam.get_latest_frame()
        except Exception:
            return None
    if sct is not None:
        try:
            shot = sct.grab(sct.monitors[1])
            return np.frombuffer(shot.rgb, dtype=np.uint8).reshape(shot.height, shot.width, 3)
        except Exception:
            return None
    return None'''

NEW = '''def grab_latest_raw():
    """取最新帧(numpy RGB), 无则 None
    关键: DXGI 在 RDP/会话切换时触发 access loss (0x887A0026), get_latest_frame() 返回 None
    此时无缝回退 mss 兜底, 避免一帧都出不来"""
    if cam is not None:
        try:
            f = cam.get_latest_frame()
            if f is not None:
                return f
            # DXGI access lost / no new frame -> 回退 mss
            if sct is not None:
                try:
                    shot = sct.grab(sct.monitors[1])
                    return np.frombuffer(shot.rgb, dtype=np.uint8).reshape(shot.height, shot.width, 3)
                except Exception:
                    return None
        except Exception:
            return None
    if sct is not None:
        try:
            shot = sct.grab(sct.monitors[1])
            return np.frombuffer(shot.rgb, dtype=np.uint8).reshape(shot.height, shot.width, 3)
        except Exception:
            return None
    return None'''

if OLD in src:
    src = src.replace(OLD, NEW)
    open('screenshot_fast.py', 'w', encoding='utf-8').write(src)
    print('PATCHED: grab_latest_raw now falls back to mss on DXGI access loss')
else:
    print('WARN: old pattern not found — check current grab_latest_raw()')