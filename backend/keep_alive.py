"""
Giữ backend luôn thức trên Render free.

Render free tắt máy chủ sau 15 phút không có request từ bên ngoài; khi đó bộ hẹn giờ gửi thư
nhắc học cũng dừng. Luồng này tự gọi vào địa chỉ công khai /health mỗi 10 phút, đi qua cổng
vào của Render nên được tính là có người dùng.

- Tự bật khi chạy trên Render (Render tự đặt biến RENDER_EXTERNAL_URL), không cần cấu hình.
- Chạy nơi khác (VPS, máy cá nhân) thì không làm gì, trừ khi đặt KEEP_ALIVE_URL.
- Tắt hẳn: KEEP_ALIVE=false.
- Chỉ giữ thức khi máy chủ đang chạy: sau khi Render deploy lại, máy chủ khởi động và luồng chạy lại ngay.
  Nếu máy chủ đã ngủ vì lý do khác, nên thêm cron-job.org gọi /health làm lớp dự phòng.
"""

import os
import threading
import time
import urllib.request

INTERVAL_SECONDS = 10 * 60
_started = False


def _target_url() -> str:
    if (os.getenv("KEEP_ALIVE") or "").strip().lower() in {"0", "false", "no", "off"}:
        return ""
    base = (os.getenv("KEEP_ALIVE_URL") or os.getenv("RENDER_EXTERNAL_URL") or "").strip().rstrip("/")
    if not base:
        return ""
    return base if base.endswith("/health") else base + "/health"


def _loop(url: str) -> None:
    while True:
        time.sleep(INTERVAL_SECONDS)
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                response.read(200)
        except Exception as error:
            print("Keep-alive không gọi được", url, "-", str(error)[:150])


def start_keep_alive() -> None:
    global _started
    url = _target_url()
    if _started or not url:
        return
    _started = True
    threading.Thread(target=_loop, args=(url,), name="studypilot-keep-alive", daemon=True).start()
    print(f"Đã bật keep-alive: gọi {url} mỗi {INTERVAL_SECONDS // 60} phút.")
