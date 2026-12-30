# -*- coding: utf-8 -*-
# 修复 screenshot_fast.py: 日志输出到 stderr(不污染 stdout 的 base64 帧协议)
import sys

src = open('screenshot_fast.py', encoding='utf-8').read()

replacements = [
    ('print("[FastShot] DXGI capture @%dfps" % MAX_FPS, flush=True)',
     'print("[FastShot] DXGI capture @%dfps" % MAX_FPS, file=sys.stderr, flush=True)'),
    ('print("[FastShot] dxcam init fail: %s -> mss" % e, flush=True)',
     'print("[FastShot] dxcam init fail: %s -> mss" % e, file=sys.stderr, flush=True)'),
    ('print("[FastShot] mss capture", flush=True)',
     'print("[FastShot] mss capture", file=sys.stderr, flush=True)'),
    ('print("[FastShot] mss init fail: %s" % e, flush=True)',
     'print("[FastShot] mss init fail: %s" % e, file=sys.stderr, flush=True)'),
    ('print("[FastShot] ERROR: no capture backend", flush=True)',
     'print("[FastShot] ERROR: no capture backend", file=sys.stderr, flush=True)'),
    ('print("[FastShot] Ready. blank line -> base64 JPEG. (q%d, %d encoders)" % (JPEG_QUALITY, ENCODE_WORKERS), flush=True)',
     'print("[FastShot] Ready. blank line -> base64 JPEG. (q%d, %d encoders)" % (JPEG_QUALITY, ENCODE_WORKERS), file=sys.stderr, flush=True)'),
]

count = 0
for old, new in replacements:
    if old in src:
        src = src.replace(old, new)
        count += 1

open('screenshot_fast.py', 'w', encoding='utf-8').write(src)
print('replaced %d log prints to stderr' % count)