#!/usr/bin/env python3
"""小狐狸围棋 · 本地家庭棋室

用法：
    python3 server.py                 # http://127.0.0.1:8765
    python3 server.py --port 9000
    python3 server.py --host 0.0.0.0  # 让同一 Wi-Fi 下的 iPad 也能打开

它只做两件事：
1. 把当前目录当成静态网站发给浏览器；
2. 提供 /api/state 的读写，把学习记录存到 data/state.json。

不依赖任何第三方包。数据只保存在这台电脑上。
"""
from __future__ import annotations

import argparse
import json
import os
import socket
import sys
import tempfile
import threading
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
STATE_FILE = DATA_DIR / "state.json"
BACKUP_FILE = DATA_DIR / "state.backup.json"
MAX_BODY = 4 * 1024 * 1024  # 4MB，足够存几百盘棋
_lock = threading.Lock()


def _empty_state() -> dict:
    return {
        "version": 1,
        "childName": "小朋友",
        "stage": 1,
        "stageWins": 0,
        "maxStage": 1,
        "mercyOffset": 0,
        "winStreak": 0,
        "lossStreak": 0,
        "badges": {},
        "games": [],
        "drillDays": {},
        "drillCorrect": 0,
        "reviewed": 0,
        "tutorialSeen": False,
        "sound": True,
        "voice": True,
    }


def load_state() -> dict:
    try:
        with STATE_FILE.open("r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and isinstance(data.get("state"), dict):
            return data
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        pass
    return {"state": _empty_state(), "savedAt": None}


def save_state(state: dict) -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    payload = {"state": state, "savedAt": datetime.now().astimezone().isoformat(timespec="seconds")}
    with _lock:
        if STATE_FILE.exists():
            try:
                BACKUP_FILE.write_bytes(STATE_FILE.read_bytes())
            except OSError:
                pass
        fd, tmp_name = tempfile.mkstemp(prefix=".state-", suffix=".json", dir=str(DATA_DIR))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp_name, STATE_FILE)
        finally:
            if os.path.exists(tmp_name):
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
    return payload


class Handler(SimpleHTTPRequestHandler):
    server_version = "FoxGo/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        # 开发/家庭使用：避免 iPad 缓存旧版本
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/state":
            body = json.dumps(load_state(), ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path in ("/data", "/reports") or path.startswith("/data/") or path.startswith("/reports/"):
            self.send_error(403, "Private data")
            return
        return super().do_GET()

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/api/state":
            self.send_error(404, "Not found")
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            self.send_error(413, "Body too large or empty")
            return
        try:
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_error(400, "Invalid JSON")
            return
        state = payload.get("state") if isinstance(payload, dict) else None
        if not isinstance(state, dict):
            self.send_error(400, "Missing state object")
            return
        try:
            saved = save_state(state)
        except OSError as exc:
            self.send_error(500, f"Could not save: {exc}")
            return
        body = json.dumps({"ok": True, "savedAt": saved.get("savedAt")}, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        # 只打印 API 和错误，静态请求太吵
        msg = fmt % args
        if "/api/state" in msg or " 4" in msg or " 5" in msg:
            sys.stderr.write(f"[fox-go] {msg}\n")


def lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def main() -> int:
    parser = argparse.ArgumentParser(description="小狐狸围棋 · 本地家庭棋室")
    parser.add_argument("--host", default="0.0.0.0", help="监听地址，默认 0.0.0.0（同一 Wi-Fi 可访问）")
    parser.add_argument("--port", type=int, default=8765, help="端口，默认 8765")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    print("\n  小狐狸围棋 · 家庭棋室已开门")
    print(f"  这台电脑： http://127.0.0.1:{args.port}")
    if args.host in ("0.0.0.0", "::"):
        print(f"  iPad/手机：http://{lan_ip()}:{args.port}")
    print(f"  学习记录： {STATE_FILE}")
    print("  按 Ctrl+C 关门。\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  已关门，记录都留在 data/state.json。")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
