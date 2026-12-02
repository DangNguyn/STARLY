"""
Giữ web luôn thức trên Render.

Render free tắt máy chủ sau 15 phút không có request từ bên ngoài. Luồng này gọi mỗi 10 phút:
  1. Backend: {RENDER_EXTERNAL_URL}/health (chỉ cần khi backend dùng gói Free; gói trả phí không ngủ,
     gọi thêm cũng vô hại).
  2. Frontend (Render Free): {APP_URL}/favicon.ico, để người dùng mở web không phải chờ ~1 phút.
     APP_URL là địa chỉ frontend (đã dùng cho nút trong thư). Muốn gọi địa chỉ khác: KEEP_ALIVE_FRONTEND_URL.
     Bỏ qua khi APP_URL là localhost.

- Tự bật khi chạy trên Render (Render tự đặt biến RENDER_EXTERNAL_URL), không cần cấu hình thêm.
- Chạy nơi khác (VPS, máy cá nhân) thì không làm gì, trừ khi đặt KEEP_ALIVE_URL / KEEP_ALIVE_FRONTEND_URL.
- Tắt hẳn: KEEP_ALIVE=false. Chỉ tắt phần frontend: KEEP_ALIVE_FRONTEND=false.
- Giữ frontend Free chạy cả tháng tốn ~720 giờ, vừa trong 750 giờ Free/tháng của tài khoản Render
  — chỉ ổn khi backend là gói trả phí (không ăn giờ Free).
"""

import os
import threading
import time
import urllib.request
from urllib.parse import urlparse

INTERVAL_SECONDS = 10 * 60
_started = False
OFF = {"0", "false", "no", "off"}


def _off(name: str) -> bool:
    return (os.getenv(name) or "").strip().lower() in OFF


def _backend_url() -> str:
    base = (os.getenv("KEEP_ALIVE_URL") or os.getenv("RENDER_EXTERNAL_URL") or "").strip().rstrip("/")
    if not base:
        return ""
    return base if base.endswith("/health") else base + "/health"


def _frontend_url() -> str:
    if _off("KEEP_ALIVE_FRONTEND"):
        return ""
    explicit = (os.getenv("KEEP_ALIVE_FRONTEND_URL") or "").strip()
    if explicit:
        return explicit
    # Mặc định: chỉ khi đang chạy trên Render và APP_URL là địa chỉ công khai
    if not os.getenv("RENDER_EXTERNAL_URL"):
        return ""
    base = (os.getenv("APP_URL") or "").strip().rstrip("/")
    host = urlparse(base).hostname or ""
    if not base or host in {"localhost", "127.0.0.1"}:
        return ""
    return base + "/favicon.ico"


def target_urls() -> list[str]:
    if _off("KEEP_ALIVE"):
        return []
    return [url for url in (_backend_url(), _frontend_url()) if url]


def _ping(url: str) -> None:
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "starly-keep-alive"})
        with urllib.request.urlopen(request, timeout=90) as response:  # frontend đang ngủ cần ~1 phút để dậy
            response.read(200)
    except Exception as error:
        print("Keep-alive không gọi được", url, "-", str(error)[:150])


def _loop(urls: list[str]) -> None:
    first = True
    while True:
        if not first:
            time.sleep(INTERVAL_SECONDS)
        first = False
        for url in urls:
            _ping(url)


def start_keep_alive() -> None:
    global _started
    urls = target_urls()
    if _started or not urls:
        return
    _started = True
    threading.Thread(target=_loop, args=(urls,), name="starly-keep-alive", daemon=True).start()
    print(f"Đã bật keep-alive: gọi {', '.join(urls)} mỗi {INTERVAL_SECONDS // 60} phút.")
