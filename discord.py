from __future__ import annotations

import asyncio
import base64
import json
import os
import psutil
import requests
import websockets
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Optional

engine = Path(__file__).resolve().parent
logic_path = engine / "engine.js"
debug_port = 9245
url_path = f"http://127.0.0.1:{debug_port}/json"

def clear_console() -> None:
    os.system("cls" if os.name == "nt" else "clear")

def discord_settings() -> None:
    path = Path(os.environ.get("APPDATA", "")) / "Discord" / "settings.json"
    data: dict[str, Any] = {}
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            data = {}
    data["DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING"] = True
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")

def find_discord() -> Optional[Path]:
    for base in (
        Path(os.environ.get("LOCALAPPDATA", "")) / "Discord",
        Path(os.environ.get("PROGRAMFILES", "")) / "Discord",
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Discord",
    ):
        if not base.exists():
            continue
        for app_dir in sorted(base.glob("app-*"), reverse=True):
            exe = app_dir / "Discord.exe"
            if exe.exists():
                return exe
    return None

def check_discord_status() -> bool:
    for proc in psutil.process_iter(["name", "exe"]):
        try:
            name = (proc.info.get("name") or "").lower()
            exe = proc.info.get("exe") or ""
            if "discord" in name and exe and "Discord.exe" in exe:
                return True
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return False

def kill_discord() -> None:
    for proc in psutil.process_iter(["name"]):
        try:
            if proc.info["name"] and "discord" in proc.info["name"].lower():
                proc.kill()
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    time.sleep(2)

class Client:
    def __init__(self, ws: Any) -> None:
        self.ws = ws
        self._seq = 0
    async def call(self, method: str, params: Optional[dict] = None) -> Any:
        self._seq += 1
        mid = self._seq
        await self.ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        while True:
            raw = await self.ws.recv()
            data = json.loads(raw)
            if data.get("id") == mid:
                if "error" in data:
                    raise RuntimeError()
                return data.get("result")
    async def evaluate(self, expression: str, *, await_promise: bool = True) -> Any:
        outer = await self.call(
            "Runtime.evaluate",
            {
                "expression": expression,
                "awaitPromise": await_promise,
                "returnByValue": True,
                "userGesture": True,
            },
        )
        if not outer:
            return None
        inner = outer.get("result")
        if not inner:
            return None
        if inner.get("exceptionDetails"):
            raise RuntimeError()
        return inner.get("value")

async def client_connect() -> Client:
    for _ in range(40):
        try:
            r = requests.get(url_path, timeout=10)
            r.raise_for_status()
            targets = r.json()
            pages = [t for t in targets if t.get("type") == "page"]
            page = None
            for t in pages:
                u = (t.get("url") or "").lower()
                if "discord.com" in u or "discordapp.com" in u:
                    page = t
                    break
            if page is None:
                for t in pages:
                    u = (t.get("url") or "").lower()
                    if "discord" in u:
                        page = t
                        break
            if page is None:
                if pages:
                    page = pages[0]
                else:
                    await asyncio.sleep(2)
                    continue
            ws_raw = page["webSocketDebuggerUrl"]
            ws_url = ws_raw.replace("localhost", "127.0.0.1").replace("[::1]", "127.0.0.1")
            ws = await websockets.connect(ws_url,max_size=32 * 1024 * 1024,ping_interval=20,ping_timeout=60,)
            cdp = Client(ws)
            await cdp.call("Runtime.enable")
            return cdp
        except Exception:
            await asyncio.sleep(2)
    sys.exit(1)

async def inject_ready(cdp: Client, attempts: int = 25, delay_sec: float = 2.5) -> bool:
    src = logic_path.read_text(encoding="utf-8")
    b64 = base64.b64encode(src.encode("utf-8")).decode("ascii")
    expr = f"void eval(atob({json.dumps(b64)}))"
    alt = f"void (new Function(atob({json.dumps(b64)})))()"
    for i in range(attempts):
        try:
            await cdp.evaluate("try { delete window.__DQ; delete window.__dqState; delete window.__dqDebug; } catch(e) {}",await_promise=False,)
        except Exception:
            pass
        try:
            try:
                await cdp.evaluate(expr, await_promise=False)
            except RuntimeError:
                await cdp.evaluate(alt, await_promise=False)
        except Exception:
            await asyncio.sleep(delay_sec)
            continue
        ready = await cdp.evaluate("window.__DQ && window.__DQ.ready", await_promise=False)
        if ready:
            return True
        await asyncio.sleep(delay_sec)
    return False

def restart_discord() -> None:
    exe = find_discord()
    if not exe:
        sys.exit(1)
    discord_settings()
    if check_discord_status():
        print("Restart discord")
        kill_discord()
    subprocess.Popen([str(exe), f"--remote-debugging-port={debug_port}"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,)
    deadline = time.time() + 95
    while time.time() < deadline:
        try:
            r = requests.get(url_path, timeout=2)
            if r.status_code == 200:
                break
        except requests.RequestException:
            pass
        time.sleep(1)
    else:
        sys.exit(1)
    time.sleep(6)

async def async_main() -> None:
    restart_discord()
    cdp = await client_connect()
    try:
        if not await inject_ready(cdp):
            return

        snap = await cdp.evaluate("(async () => await window.__DQ.collectMenuSnapshot())()",await_promise=True,)
        if not snap or not snap.get("ok"):
            return

        clear_console()
        print(f"Selected Account: {snap.get('account', '?')}")
        qc = int(snap.get("questCount") or 0)
        qline = (snap.get("questNamesLine") or "").strip()
        if qline:
            print(f"Available Quests: {qc} ({qline})")
        else:
            print(f"Available Quests: {qc}")
        print('Type "run" for start complete quests:')
        while True:
            cmd = input().strip().lower()
            if cmd == "run":
                break
            if not cmd:
                continue
            print('Unknown command. Type "run" to start.')
        await cdp.evaluate("window.__DQ.beginRun()", await_promise=False)
        while True:
            st = await cdp.evaluate("window.__dqState", await_promise=False) or {}
            phase = st.get("phase", "")
            total = int(st.get("total") or 0)
            cur = int(st.get("current") or 0)
            done_n = int(st.get("completed") or 0)
            pc = int(st.get("progCur") or 0)
            pt = int(st.get("progTgt") or 0)
            clear_console()
            print(f"Total Quests [{cur}/{total}]")
            print(f"Completed Quests: {done_n}")
            if pt > 0:
                pct = int((pc / pt) * 100)
                print(f"Progress: {pct}% ({pc}/{pt})")
            else:
                print("Progress: 0% (0/0)")
            if phase == "done":
                break
            await asyncio.sleep(0.45)
        clear_console()
        st = await cdp.evaluate("window.__dqState", await_promise=False) or {}
        reason = st.get("finishedReason")
        if reason == "completed":
            print("All quests had been completed.")
        else:
            print("Готово.")
        print('Press "Enter" for exit')
        input()
    finally:
        await cdp.ws.close()

def main() -> None:
    if not logic_path.is_file():
        sys.exit(1)
    try:
        asyncio.run(async_main())
    except KeyboardInterrupt:
        print("\nStopped.")

if __name__ == "__main__":
    main()