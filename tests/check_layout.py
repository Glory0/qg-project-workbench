from __future__ import annotations

import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests" / "layout-smoke.html"


def browser_candidates() -> list[str]:
    configured = os.environ.get("QG_BROWSER")
    candidates = [configured] if configured else []
    candidates.extend(
        [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ]
    )
    candidates.extend(["msedge", "chrome", "chromium", "google-chrome"])
    return [item for item in candidates if item]


def find_browser() -> str:
    for candidate in browser_candidates():
        resolved = shutil.which(candidate)
        if resolved:
            return resolved
        if Path(candidate).is_file():
            return candidate
    raise RuntimeError("未找到 Edge 或 Chrome；可通过 QG_BROWSER 指定浏览器可执行文件。")


def main() -> None:
    if not FIXTURE.is_file():
        raise FileNotFoundError(f"缺少布局检查页面：{FIXTURE}")
    browser = find_browser()
    with tempfile.TemporaryDirectory(prefix="qg-layout-") as profile:
        result = subprocess.run(
            [
                browser,
                "--headless",
                "--disable-gpu",
                "--allow-file-access-from-files",
                f"--user-data-dir={profile}",
                "--virtual-time-budget=1500",
                "--dump-dom",
                FIXTURE.as_uri(),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90,
        )
    match = re.search(
        r'<pre id="qg-layout-result">(.*?)</pre>',
        result.stdout,
        flags=re.DOTALL,
    )
    if not match or match.group(1).strip() == "PENDING":
        detail = (result.stderr or result.stdout)[-1500:]
        raise RuntimeError(f"浏览器未返回布局检查结果（退出码 {result.returncode}）：{detail}")
    report = json.loads(html.unescape(match.group(1)))
    if not report.get("passed"):
        raise AssertionError("数据体检布局检查失败：" + "；".join(report.get("failures", [])))
    heights = ", ".join(str(item["height"]) for item in report["metrics"])
    print(f"数据体检多行布局检查通过：{report['items']} 个样本，宽屏与窄屏均无溢出或重叠。")
    print(f"条目实际高度：{heights}px")
    print(f"布局检查浏览器：{Path(browser).name}")


if __name__ == "__main__":
    main()
