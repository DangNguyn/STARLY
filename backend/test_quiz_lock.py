# Chạy: .venv-macos/bin/python test_quiz_lock.py
# Mỗi buổi một khoá dùng chung cho ensure-quiz và tạo quiz: yêu cầu song song phải xếp hàng (không gọi AI trùng),
# và ensure-quiz giữ khoá rồi gọi tạo quiz trong cùng luồng không bị kẹt.
import threading, time, uuid
import main
from auth import acting_as

sid = uuid.uuid4()
with acting_as("u"):
    lock = main._session_quiz_lock(sid)
    assert lock is main._session_quiz_lock(str(sid))  # ensure-quiz (UUID) và tạo quiz (UUID) cùng một khoá
    assert lock is not main._session_quiz_lock(uuid.uuid4())
    with lock:
        with main._session_quiz_lock(sid):  # vào lại trong cùng luồng: không kẹt
            pass

order = []
def worker(name):
    with acting_as("u"):
        with main._session_quiz_lock(sid):
            order.append(name + "+"); time.sleep(0.05); order.append(name + "-")
threads = [threading.Thread(target=worker, args=(n,)) for n in "ab"]
[t.start() for t in threads]; [t.join() for t in threads]
assert order in (["a+", "a-", "b+", "b-"], ["b+", "b-", "a+", "a-"]), order
print("OK: quiz lock")
