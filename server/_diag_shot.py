# -*- coding: utf-8 -*-
# 诊断 screenshot_fast.py：初始化状态 + stdout 协议 + 真实帧率
import sys, subprocess, time, base64, threading
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

# 1) 先独立测捕获后端在不在（不开子进程，直接 import 探测）
print("=== 捕获后端探测 ===")
for mod in ("dxcam", "mss"):
    try:
        m = __import__(mod)
        print("  %s: OK" % mod)
        if mod == "dxcam":
            try:
                cam = m.create(output_color="RGB")
                if cam is None:
                    cam = m.create()
                print("  dxcam.create: OK =>", cam is not None)
                if cam:
                    print("  dxcam region:", cam.region)
            except Exception as e:
                print("  dxcam.create FAIL:", e)
        if mod == "mss":
            try:
                s = m.mss()
                print("  mss.mss(): OK, monitors:", len(s.monitors))
            except Exception as e:
                print("  mss.mss() FAIL:", e)
    except Exception as e:
        print("  %s: 不可用 -> %s" % (mod, e))

print()
print("=== 子进程实测: stdout 协议 + 帧率 ===")
p = subprocess.Popen(
    [sys.executable, "screenshot_fast.py"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    cwd=sys.path[0] or "."
)
time.sleep(2.5)  # 等初始化

# 收集 stderr（日志应在这儿）
err_lines = []
def _drain_err():
    for line in p.stderr:
        err_lines.append(line.decode("utf-8", "replace").strip())
threading.Thread(target=_drain_err, daemon=True).start()

# 触发并测帧
p.stdin.write(b"\n"); p.stdin.flush()
got = 0
sizes = []
t0 = time.time()
try:
    for i in range(25):
        line = p.stdout.readline()
        if not line:
            break
        s = line.strip()
        if s:
            try:
                img = base64.b64decode(s)
                got += 1
                sizes.append(len(img))
            except Exception:
                pass
        p.stdin.write(b"\n"); p.stdin.flush()
except Exception as e:
    print("  io err:", e)

dt = time.time() - t0
print("  有效帧: %d/25, 耗时 %.2fs" % (got, dt))
if got >= 2:
    print("  帧率 ≈ %.1f fps" % (got / dt))
if sizes:
    print("  帧字节: min=%d max=%d avg=%.0f" % (min(sizes), max(sizes), sum(sizes)/len(sizes)))
else:
    print("  无有效帧!")

p.kill()
time.sleep(0.3)
print()
print("=== stderr 日志 ===")
for l in err_lines[:20]:
    print("  ", l)