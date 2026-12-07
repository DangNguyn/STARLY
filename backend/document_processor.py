
import os
import re
import shutil
import subprocess
import tempfile

from pypdf import PdfReader
from docx import Document
from pptx import Presentation


def extract_word(file_path: str):
    """
    Trích xuất nội dung từ DOCX hoặc DOC.
    File DOC cũ được chuyển sang DOCX bằng LibreOffice.
    """

    extension = os.path.splitext(file_path)[1].lower()

    if extension == ".doc":
        libreoffice = (
            shutil.which("soffice")
            or shutil.which("libreoffice")
        )

        if not libreoffice:
            raise ValueError(
                "Không thể đọc file DOC cũ. "
                "Vui lòng cài LibreOffice để hỗ trợ chuyển đổi DOC sang DOCX."
            )

        with tempfile.TemporaryDirectory() as temp_dir:
            try:
                subprocess.run(
                    [
                        libreoffice,
                        "--headless",
                        "--convert-to",
                        "docx",
                        "--outdir",
                        temp_dir,
                        file_path
                    ],
                    check=True,
                    capture_output=True,
                    text=True,
                    timeout=120
                )
            except subprocess.CalledProcessError as error:
                raise ValueError(
                    "Không thể chuyển đổi file DOC sang DOCX: "
                    f"{error.stderr or str(error)}"
                )

            converted_path = os.path.join(
                temp_dir,
                os.path.splitext(os.path.basename(file_path))[0] + ".docx"
            )

            if not os.path.exists(converted_path):
                raise ValueError(
                    "Không thể chuyển đổi file DOC sang DOCX."
                )

            return _extract_docx_content(converted_path)

    return _extract_docx_content(file_path)


def _extract_docx_content(file_path: str):
    """Trích xuất nội dung đoạn văn và bảng trong DOCX."""

    from docx.table import Table
    from docx.text.paragraph import Paragraph

    document = Document(file_path)
    paragraphs = []

    # Duyệt đoạn văn và bảng theo đúng thứ tự trong tài liệu,
    # để bảng nằm đúng vị trí trong chương/mục của nó.
    for element in document.element.body.iterchildren():
        tag = element.tag.rsplit("}", 1)[-1]

        if tag == "p":
            text = Paragraph(element, document).text.strip()

            if text:
                paragraphs.append(text)

        elif tag == "tbl":
            for row in Table(element, document).rows:
                row_text = " | ".join(
                    cell.text.strip()
                    for cell in row.cells
                )

                if row_text.replace("|", "").strip():
                    paragraphs.append(row_text)

    content = "\n".join(paragraphs)

    if content.strip():
        return [{
            "page_number": None,
            "content": content
        }]

    return []


def extract_powerpoint(file_path: str):
    """
    Trích xuất văn bản từ PPTX hoặc PPT.
    PPT cũ sẽ được chuyển sang PPTX bằng LibreOffice.
    Mỗi slide được xem là một trang.
    """

    extension = os.path.splitext(file_path)[1].lower()

    if extension == ".ppt":
        libreoffice = (
            shutil.which("soffice")
            or shutil.which("libreoffice")
        )

        if not libreoffice:
            raise ValueError(
                "Không thể đọc file PPT cũ. "
                "Vui lòng cài LibreOffice để hỗ trợ chuyển đổi PPT sang PPTX."
            )

        with tempfile.TemporaryDirectory() as temp_dir:
            try:
                subprocess.run(
                    [
                        libreoffice,
                        "--headless",
                        "--convert-to",
                        "pptx",
                        "--outdir",
                        temp_dir,
                        file_path
                    ],
                    check=True,
                    capture_output=True,
                    text=True,
                    timeout=120
                )
            except subprocess.CalledProcessError as error:
                raise ValueError(
                    "Không thể chuyển đổi file PPT sang PPTX: "
                    f"{error.stderr or str(error)}"
                )

            converted_path = os.path.join(
                temp_dir,
                os.path.splitext(os.path.basename(file_path))[0] + ".pptx"
            )

            if not os.path.exists(converted_path):
                raise ValueError(
                    "Không thể chuyển đổi file PPT sang PPTX."
                )

            return _extract_pptx_content(converted_path)

    return _extract_pptx_content(file_path)


def _extract_pptx_content(file_path: str):
    """Trích xuất nội dung từng slide trong file PPTX."""

    presentation = Presentation(file_path)
    pages = []

    for slide_number, slide in enumerate(
        presentation.slides,
        start=1
    ):
        slide_text = []

        for shape in slide.shapes:
            if shape.has_text_frame:
                content = shape.text.strip()

                if content:
                    slide_text.append(content)

            if shape.has_table:
                for row in shape.table.rows:
                    row_text = " | ".join(
                        cell.text.strip()
                        for cell in row.cells
                    )

                    if row_text.strip():
                        slide_text.append(row_text)

        content = "\n".join(slide_text)

        if content.strip():
            pages.append({
                "page_number": slide_number,
                "content": content
            })

    return pages


# Máy chủ Render chỉ có 512 MB RAM (07/12/2026: báo "exceeded its memory limit" lúc 21:05 khi vài người cùng
# chọn file). Đọc PDF / Word / PowerPoint nhiều ảnh tốn bộ nhớ, nên chỉ cho đọc lần lượt từng file một,
# đọc xong dọn bộ nhớ ngay. Người đến sau chờ vài giây thay vì làm sập máy chủ của mọi người.
import gc
import threading

_EXTRACT_SLOT = threading.BoundedSemaphore(int(os.getenv("DOC_PARSE_CONCURRENCY", "1")))


def extract_text(file_path: str):
    acquired = _EXTRACT_SLOT.acquire(timeout=180)
    try:
        return _extract_text(file_path)
    finally:
        if acquired:
            _EXTRACT_SLOT.release()
        gc.collect()


def _extract_text(file_path: str):
    """
    Trích xuất văn bản từ PDF, DOC, DOCX, PPT và PPTX.
    Trả về danh sách nội dung kèm số trang hoặc số slide.
    """

    extension = os.path.splitext(file_path)[1].lower()
    pages = []

    if extension == ".pdf":
        reader = PdfReader(file_path)

        for page_number, page in enumerate(
            reader.pages,
            start=1
        ):
            content = page.extract_text() or ""

            if content.strip():
                pages.append({
                    "page_number": page_number,
                    "content": content.strip()
                })

    elif extension in [".doc", ".docx"]:
        pages = extract_word(file_path)

    elif extension in [".pptx", ".ppt"]:
        pages = extract_powerpoint(file_path)

    else:
        raise ValueError(
            "Định dạng tài liệu không được hỗ trợ. "
            "Các định dạng hiện hỗ trợ: PDF, DOC, DOCX, PPT, PPTX."
        )

    # Ký tự rỗng \x00 (hay gặp trong PDF xuất từ Word / phần mềm scan) làm Supabase từ chối lưu:
    # "unsupported Unicode escape sequence \u0000" (07/12/2026). Bỏ đi trước khi xử lý tiếp.
    for page in pages:
        if isinstance(page.get("content"), str):
            page["content"] = page["content"].replace("\x00", "")
    pages = [page for page in pages if str(page.get("content") or "").strip()]
    pages = strip_running_lines(pages)
    page_count = count_text_pages(pages)
    if page_count > MAX_TEXT_PAGES:
        raise ValueError(
            f"Tài liệu có {page_count} trang/slide có chữ, vượt mức tối đa {MAX_TEXT_PAGES} cho một lần tải. "
            "Hãy tách thành các file nhỏ hơn (ví dụ theo chương)."
        )
    return pages


# Trần chi phí AI cho một file (chỉ đếm trang/slide có chữ; slide chỉ có ảnh không tính).
# shortcut: mức cố định cho mọi người; khi có gói trả tiền thì lấy theo quota gói.
MAX_TEXT_PAGES = 100

# Word không lưu số trang: ước lượng theo số ký tự (một trang A4 chữ thường ~2.000–3.000 ký tự).
CHARS_PER_WORD_PAGE = 2500


def count_text_pages(pages) -> int:
    """Số trang có chữ để tính mức giới hạn: PDF/PPTX mỗi trang/slide là 1; Word (page_number rỗng) tính theo ký tự."""
    total = 0
    for page in pages or []:
        if page.get("page_number") is None:
            total += max(1, -(-len(str(page.get("content") or "")) // CHARS_PER_WORD_PAGE))
        else:
            total += 1
    return total

_EDGE_LINES = 3
_PAGE_NUMBER = re.compile(r"^(?:page|trang|slide)?\s*\d{1,4}(?:\s*(?:/|of|trên)\s*\d{1,4})?$", re.IGNORECASE)


def _line_key(line: str) -> str:
    # Gộp các dòng chỉ khác số (vd. "MOT - 3", "MOT - 4") thành một khoá
    return re.sub(r"\d+", "#", re.sub(r"\s+", " ", line).strip().casefold())


def strip_running_lines(pages):
    """
    Bỏ đầu trang / chân trang lặp lại (tên môn, tên trường, số trang) trước khi gửi AI: đỡ ~20% token.
    Chỉ bỏ dòng nằm trong 3 dòng đầu/cuối trang VÀ lặp ở ít nhất một nửa số trang (tối thiểu 3 trang),
    cùng dòng chỉ có số trang; đề mục lặp ở vài trang liên tiếp vẫn giữ.
    """
    if len(pages) < 3:
        return pages

    def edges(lines):
        filled = [index for index, line in enumerate(lines) if line.strip()]
        return set(filled[:_EDGE_LINES] + filled[-_EDGE_LINES:])

    split = [str(page.get("content") or "").split("\n") for page in pages]
    seen = {}
    for lines in split:
        for key in {_line_key(lines[index]) for index in edges(lines)}:
            seen[key] = seen.get(key, 0) + 1
    threshold = max(3, (len(pages) + 1) // 2)
    running = {key for key, count in seen.items() if count >= threshold}

    cleaned = []
    for page, lines in zip(pages, split):
        drop = {
            index for index in edges(lines)
            if _line_key(lines[index]) in running or _PAGE_NUMBER.match(lines[index].strip())
        }
        content = "\n".join(line for index, line in enumerate(lines) if index not in drop).strip()
        if content:
            cleaned.append({**page, "content": content})
    return cleaned or pages


def normalize_text_layout(text: str) -> str:
    """
    Chuẩn hoá khoảng trắng nhưng GIỮ xuống dòng, để tiêu đề chương/mục
    vẫn nằm trên dòng riêng (giúp AI nhận diện cấu trúc tài liệu).
    """

    lines = [
        re.sub(r"[ \t\f\v ]+", " ", line).strip()
        for line in str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    ]

    normalized = "\n".join(lines)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)

    return normalized.strip()


def _find_split_point(text: str, start: int, end: int) -> int:
    """
    Tìm vị trí cắt đẹp nhất trong [start, end]: ưu tiên ranh giới đoạn,
    rồi xuống dòng, rồi hết câu, cuối cùng là khoảng trắng.
    Chỉ chấp nhận điểm cắt nằm ở nửa sau để đoạn không quá ngắn.
    """

    minimum = start + (end - start) // 2

    for separator in ("\n\n", "\n", ". ", "? ", "! ", "; ", " "):
        position = text.rfind(separator, minimum, end)

        if position != -1:
            return position + len(separator)

    return end


def split_into_chunks(
    text: str,
    chunk_size: int = 1200,
    overlap: int = 0
):
    """
    Chia văn bản thành các đoạn nhỏ, giữ nguyên xuống dòng và cắt tại
    ranh giới đoạn/câu. Mặc định không chồng lặp vì các bài học được
    ghép từ nhiều đoạn liên tiếp, chồng lặp sẽ làm nội dung bị lặp.
    """

    if chunk_size <= 0 or overlap < 0 or overlap >= chunk_size:
        raise ValueError("Tham số chia đoạn không hợp lệ.")

    text = normalize_text_layout(text)

    if not text:
        return []

    chunks = []
    start = 0

    while start < len(text):
        end = min(start + chunk_size, len(text))

        if end < len(text):
            end = _find_split_point(text, start, end)

        chunk = text[start:end].strip()

        if chunk:
            chunks.append(chunk)

        if end >= len(text):
            break

        start = max(end - overlap, start + 1)

    return chunks
