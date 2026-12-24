"""
QR Code Decoder Service for Uploaded Health Pass Images (PNG/JPG/WEBP) and PDFs.
Extracts signed CP2.* QR verification tokens or registration codes cleanly without calling external services.
"""

import base64
import io
import re
import zlib
from typing import Optional

import cv2
import numpy as np
from PIL import Image


def _decode_bgr_array(bgr_img: np.ndarray) -> Optional[str]:
    if bgr_img is None or bgr_img.size == 0:
        return None
    det = cv2.QRCodeDetector()

    # 1. Direct decode
    val, _, _ = det.detectAndDecode(bgr_img)
    if val:
        return val.strip()

    # 2. Upscaled grayscale + Otsu binary contrast passes for low-DPI screenshots
    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY) if len(bgr_img.shape) == 3 else bgr_img
    for scale in (1, 2):
        candidate = gray if scale == 1 else cv2.resize(gray, None, fx=2.0, fy=2.0, interpolation=cv2.INTER_CUBIC)
        val, _, _ = det.detectAndDecode(candidate)
        if val:
            return val.strip()
        _, thresh = cv2.threshold(candidate, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        val, _, _ = det.detectAndDecode(thresh)
        if val:
            return val.strip()
    return None


def _decode_from_pdf(file_bytes: bytes) -> Optional[str]:
    # Pass 1: Extract embedded XObject bitmaps / JPEGs (ReportLab embeds QR as ASCII85+FlateDecode RGB or FlateDecode)
    for m in re.finditer(rb"<<((?:(?!<<|>>).)*?/Subtype\s*/Image(?:(?!<<|>>).)*?)>>\s*stream[\r\n]+(.*?)endstream", file_bytes, re.S):
        hdr = m.group(1)
        stream_data = m.group(2)
        try:
            if b"/DCTDecode" in hdr:
                arr = np.frombuffer(stream_data.strip(), dtype=np.uint8)
                decoded_img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
                res = _decode_bgr_array(decoded_img)
                if res:
                    return res
                continue

            w_m = re.search(rb"/Width\s+(\d+)", hdr)
            h_m = re.search(rb"/Height\s+(\d+)", hdr)
            if not w_m or not h_m:
                continue
            w = int(w_m.group(1))
            ht = int(h_m.group(1))
            raw = stream_data.strip()
            if b"/ASCII85Decode" in hdr:
                sc = raw if raw.endswith(b"~>") else raw + b"~>"
                if not sc.startswith(b"<~"):
                    sc = b"<~" + sc
                raw = base64.a85decode(sc, adobe=True)
            if b"/FlateDecode" in hdr:
                raw = zlib.decompress(raw)

            mode = "L" if b"/DeviceGray" in hdr and len(raw) == w * ht else "RGB"
            if mode == "RGB" and len(raw) < w * ht * 3:
                continue
            pil_img = Image.frombytes(mode, (w, ht), raw[: w * ht * (1 if mode == "L" else 3)])
            bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_GRAY2BGR if mode == "L" else cv2.COLOR_RGB2BGR)
            res = _decode_bgr_array(bgr)
            if res:
                return res
        except Exception:
            continue

    # Pass 2: Text stream fallback (Pass ID: HC... or CP2 token text)
    text_chunks: list[str] = []
    for m in re.finditer(rb"stream[\r\n]+(.*?)[\r\n]*endstream", file_bytes, re.S):
        chunk = m.group(1).strip()
        try:
            raw_t = zlib.decompress(chunk).decode("latin-1", errors="ignore")
        except Exception:
            raw_t = chunk.decode("latin-1", errors="ignore")
        if any(marker in raw_t for marker in ("CP2.", "Pass ID:", "HC202")):
            text_chunks.append(raw_t)

    combined = "\n".join(text_chunks)
    tok_match = re.search(r"(CP2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)", combined)
    if tok_match:
        return tok_match.group(1)
    id_match = re.search(r"(?:Pass\s*ID|ID)\s*:\s*([A-Za-z0-9_-]+)", combined)
    if id_match:
        return id_match.group(1)
    return None


def decode_qr_from_bytes(file_bytes: bytes, filename: str = "") -> Optional[str]:
    """Decode QR token or pass ID from uploaded PNG/JPG/WEBP image or Health Pass PDF."""
    if not file_bytes:
        return None
    if file_bytes.lstrip().startswith(b"%PDF") or filename.lower().endswith(".pdf"):
        return _decode_from_pdf(file_bytes)

    arr = np.frombuffer(file_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        try:
            pil_img = Image.open(io.BytesIO(file_bytes)).convert("RGB")
            bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
        except Exception:
            return None
    return _decode_bgr_array(bgr)
