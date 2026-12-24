"""
ReportLab PDF generators for:
1. Official Digital Health Pass with embedded scannable QR code
2. Verified Doctor Digital Prescription Slip
3. Camp Operations Summary Report PDF
"""

from datetime import datetime, timezone
from html import escape
from io import BytesIO
from pathlib import Path
from typing import Optional

import qrcode
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

from config import REPORTS_PATH

_FONT_REGULAR = "Helvetica"
_FONT_BOLD = "Helvetica-Bold"
_FONT_ITALIC = "Helvetica-Oblique"


def _init_fonts() -> tuple[str, str, str]:
    global _FONT_REGULAR, _FONT_BOLD, _FONT_ITALIC
    win_fonts = Path(r"C:\Windows\Fonts")
    candidates = [
        ("SegoeUI", win_fonts / "segoeui.ttf", "SegoeUIBold", win_fonts / "segoeuib.ttf", "SegoeUIItalic", win_fonts / "segoeuii.ttf"),
        ("Calibri", win_fonts / "calibri.ttf", "CalibriBold", win_fonts / "calibrib.ttf", "CalibriItalic", win_fonts / "calibrii.ttf"),
        ("Arial", win_fonts / "arial.ttf", "ArialBold", win_fonts / "arialbd.ttf", "ArialItalic", win_fonts / "ariali.ttf"),
    ]
    for reg_name, reg_path, bold_name, bold_path, it_name, it_path in candidates:
        if reg_path.is_file() and bold_path.is_file():
            try:
                if reg_name not in pdfmetrics.getRegisteredFontNames():
                    pdfmetrics.registerFont(TTFont(reg_name, str(reg_path)))
                if bold_name not in pdfmetrics.getRegisteredFontNames():
                    pdfmetrics.registerFont(TTFont(bold_name, str(bold_path)))
                if it_path.is_file() and it_name not in pdfmetrics.getRegisteredFontNames():
                    pdfmetrics.registerFont(TTFont(it_name, str(it_path)))
                    _FONT_ITALIC = it_name
                else:
                    _FONT_ITALIC = reg_name
                _FONT_REGULAR = reg_name
                _FONT_BOLD = bold_name
                break
            except Exception:
                continue
    return _FONT_REGULAR, _FONT_BOLD, _FONT_ITALIC


_init_fonts()


def _format_human_label(raw: Optional[str]) -> str:
    txt = str(raw or "").strip()
    if not txt:
        return "--"
    known = {
        "REGISTERED": "Registered",
        "CHECKED_IN": "Checked In",
        "WAITING": "Waiting",
        "CALLED": "Called",
        "IN_CONSULTATION": "In Consultation",
        "COMPLETED": "Completed",
        "PENDING_RPA": "Pending Verification",
        "BEFORE_MEAL": "Before Meal",
        "AFTER_MEAL": "After Meal",
        "WITH_MEAL": "With Meal",
        "AT_BEDTIME": "At Bedtime",
        "BEDTIME": "At Bedtime",
        "ANY": "Anytime",
        "VERIFIED": "Doctor Verified",
        "DOCTOR_DIGITAL": "Doctor Prescribed",
        "SCHEDULE_ACTIVE": "Reminders Active",
    }
    upper = txt.upper()
    if upper in known:
        return known[upper]
    return txt.replace("_", " ").title() if "_" in txt or txt.isupper() else txt


def generate_qr_png_bytes(payload_text: str, box_size: int = 8) -> bytes:
    """Render a crisp PNG QR code from an opaque signed pass token."""
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=box_size,
        border=2,
    )
    qr.add_data(payload_text)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0B1F33", back_color="white")
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def generate_health_pass_pdf(
    registration_code: str,
    full_name: str,
    age: int,
    gender: str,
    mobile_number: str,
    health_service: str,
    camp_name: str,
    camp_location: str,
    camp_date: str,
    token_number: str,
    status_label: str,
    qr_token: str,
) -> bytes:
    """Generate downloadable Digital Health Pass PDF with crisp typography and non-overlapping QR layout."""
    buf = BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    w, h = A4

    card_x = 18 * mm
    card_w = w - 36 * mm
    card_top = h - 20 * mm

    # Header navy banner
    header_h = 26 * mm
    header_bottom = card_top - header_h
    c.setFillColor(colors.HexColor("#0B1F33"))
    c.roundRect(card_x, header_bottom, card_w, header_h, 4 * mm, fill=1, stroke=0)
    # Square bottom corners of header so it joins body card cleanly
    c.rect(card_x, header_bottom, card_w, 5 * mm, fill=1, stroke=0)

    c.setFillColor(colors.HexColor("#34D399"))
    c.setFont(_FONT_BOLD, 9.5)
    c.drawString(card_x + 7 * mm, card_top - 8.5 * mm, "CAMPPULSE AI  |  DIGITAL HEALTH PASS")

    c.setFillColor(colors.white)
    c.setFont(_FONT_BOLD, 15)
    camp_title_style = ParagraphStyle(
        "CampTitle",
        fontName=_FONT_BOLD,
        fontSize=14.5,
        leading=17.5,
        textColor=colors.white,
    )
    camp_para = Paragraph(escape((camp_name or "Community Health Camp").strip()), camp_title_style)
    camp_para.wrapOn(c, card_w - 14 * mm, 14 * mm)
    camp_para.drawOn(c, card_x + 7 * mm, header_bottom + 4.5 * mm)

    # Calculate wrapped rows first so body height adapts cleanly with zero collisions
    val_style = ParagraphStyle(
        "PassVal",
        fontName=_FONT_BOLD,
        fontSize=10,
        leading=13.5,
        textColor=colors.HexColor("#0F172A"),
    )
    label_x = card_x + 7 * mm
    val_x = card_x + 42 * mm
    val_col_w = 68 * mm  # Leaves clear >= 10 mm gap before QR card on the right

    rows = [
        ("Participant", full_name or "--"),
        ("Age / Gender", f"{age} Years  •  {gender}"),
        ("Mobile Number", mobile_number or "--"),
        ("Health Service", health_service or "General Checkup"),
        ("Camp Location", camp_location or "--"),
        ("Camp Date", camp_date or "--"),
    ]

    prepared_rows = []
    total_rows_h = 0.0
    for label, val in rows:
        p = Paragraph(escape(str(val)), val_style)
        _, p_h = p.wrapOn(c, val_col_w, 40 * mm)
        row_step = max(8.5 * mm, p_h + 3.2 * mm)
        prepared_rows.append((label, p, p_h, row_step))
        total_rows_h += row_step

    body_h = max(112 * mm, 42 * mm + total_rows_h + 18 * mm)
    card_bottom = header_bottom - body_h

    # Outer body border
    c.setFillColor(colors.white)
    c.setStrokeColor(colors.HexColor("#CBD5E1"))
    c.setLineWidth(1)
    c.rect(card_x, card_bottom, card_w, body_h, fill=1, stroke=1)

    # Top ID & Status Banner inside card
    id_y = header_bottom - 12 * mm
    c.setFillColor(colors.HexColor("#0B1F33"))
    c.setFont(_FONT_BOLD, 18)
    c.drawString(label_x, id_y, f"Pass ID: {registration_code}")

    clean_status = _format_human_label(status_label)
    token_txt = token_number or "Check-In Desk"
    sub_y = id_y - 7.5 * mm

    c.setFillColor(colors.HexColor("#ECFDF5"))
    c.setStrokeColor(colors.HexColor("#A7F3D0"))
    c.roundRect(label_x, sub_y - 2 * mm, 102 * mm, 7.5 * mm, 2 * mm, fill=1, stroke=1)
    c.setFillColor(colors.HexColor("#047857"))
    c.setFont(_FONT_BOLD, 9.5)
    c.drawString(label_x + 3 * mm, sub_y + 0.3 * mm, f"Token: {token_txt}   |   Status: {clean_status}")

    # Divider under header strip
    div_top = sub_y - 6.5 * mm
    c.setStrokeColor(colors.HexColor("#E2E8F0"))
    c.setLineWidth(0.75)
    c.line(label_x, div_top, card_x + card_w - 7 * mm, div_top)

    # Right column QR Container Card (strictly separated from val_x + val_col_w)
    qr_box_w = 50 * mm
    qr_box_h = 58 * mm
    qr_box_x = card_x + card_w - qr_box_w - 7 * mm
    qr_box_y = div_top - qr_box_h - 6 * mm

    c.setFillColor(colors.HexColor("#F8FAFC"))
    c.setStrokeColor(colors.HexColor("#CBD5E1"))
    c.setLineWidth(0.8)
    c.roundRect(qr_box_x, qr_box_y, qr_box_w, qr_box_h, 3 * mm, fill=1, stroke=1)

    qr_bytes = generate_qr_png_bytes(qr_token or registration_code, box_size=8)
    qr_reader = ImageReader(BytesIO(qr_bytes))
    qr_size = 40 * mm
    qr_img_x = qr_box_x + (qr_box_w - qr_size) / 2
    qr_img_y = qr_box_y + 12 * mm
    c.drawImage(qr_reader, qr_img_x, qr_img_y, width=qr_size, height=qr_size)

    c.setFillColor(colors.HexColor("#334155"))
    c.setFont(_FONT_BOLD, 8)
    c.drawCentredString(qr_box_x + qr_box_w / 2, qr_box_y + 6.5 * mm, "Scan at Check-In Desk")
    c.setFillColor(colors.HexColor("#64748B"))
    c.setFont(_FONT_REGULAR, 7)
    c.drawCentredString(qr_box_x + qr_box_w / 2, qr_box_y + 3 * mm, "Verified Camp Entry Pass")

    # Left column participant rows
    cursor_y = div_top - 8.5 * mm
    for label, para, p_h, row_step in prepared_rows:
        c.setFillColor(colors.HexColor("#64748B"))
        c.setFont(_FONT_BOLD, 8.5)
        c.drawString(label_x, cursor_y, label.upper())
        # Align Paragraph top with baseline
        para.drawOn(c, val_x, cursor_y - p_h + 10)
        cursor_y -= row_step

    # Clean bottom footer strip inside card
    footer_div_y = card_bottom + 12 * mm
    c.setStrokeColor(colors.HexColor("#E2E8F0"))
    c.setLineWidth(0.75)
    c.line(label_x, footer_div_y, card_x + card_w - 7 * mm, footer_div_y)

    c.setFont(_FONT_REGULAR, 8.5)
    c.setFillColor(colors.HexColor("#475569"))
    c.drawString(label_x, card_bottom + 5 * mm, "Please present this pass at the camp registration desk upon arrival.")
    c.setFont(_FONT_REGULAR, 8)
    c.setFillColor(colors.HexColor("#64748B"))
    c.drawRightString(card_x + card_w - 7 * mm, card_bottom + 5 * mm, f"Issued {datetime.now().strftime('%d %b %Y, %I:%M %p')}")

    c.showPage()
    c.save()
    return buf.getvalue()


def generate_prescription_pdf(
    prescription_uid: str,
    patient_name: str,
    patient_age: Optional[int],
    patient_gender: Optional[str],
    doctor_name: str,
    clinic_name: str,
    rx_date: str,
    diagnosis: Optional[str],
    clinical_summary: Optional[str],
    medicines: list[dict],
    follow_up_date: Optional[str],
    verification_status: str,
) -> bytes:
    """Generate a structured, readable Digital Prescription PDF."""
    buf = BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    w, h = A4

    c.setFillColor(colors.HexColor("#0B1F33"))
    c.rect(18 * mm, h - 38 * mm, w - 36 * mm, 22 * mm, fill=1, stroke=0)
    c.setFillColor(colors.HexColor("#34D399"))
    c.setFont(_FONT_BOLD, 10)
    c.drawString(24 * mm, h - 23 * mm, f"CAMPPULSE AI  |  PRESCRIPTION RECORD ({prescription_uid})")
    c.setFillColor(colors.white)
    c.setFont(_FONT_BOLD, 13)
    c.drawString(24 * mm, h - 32 * mm, f"{clinic_name} — {doctor_name}")

    y = h - 48 * mm
    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont(_FONT_BOLD, 10)
    c.drawString(20 * mm, y, f"Patient: {patient_name} ({patient_age or '--'} yrs / {patient_gender or '--'})")
    c.drawRightString(w - 20 * mm, y, f"Date: {rx_date}  |  Status: {_format_human_label(verification_status)}")
    y -= 8 * mm

    if diagnosis:
        c.setFont(_FONT_BOLD, 9.5)
        c.drawString(20 * mm, y, f"Clinician Notes / Diagnosis: {diagnosis[:88]}")
        y -= 6 * mm
    if clinical_summary:
        c.setFont(_FONT_REGULAR, 9)
        c.setFillColor(colors.HexColor("#334155"))
        c.drawString(20 * mm, y, f"Summary: {clinical_summary[:96]}")
        y -= 8 * mm

    c.setStrokeColor(colors.HexColor("#CBD5E1"))
    c.line(20 * mm, y, w - 20 * mm, y)
    y -= 8 * mm

    c.setFillColor(colors.HexColor("#0B1F33"))
    c.setFont(_FONT_BOLD, 10)
    c.drawString(20 * mm, y, "Rx Medications")
    y -= 7 * mm

    for idx, med in enumerate(medicines, start=1):
        if y < 35 * mm:
            c.showPage()
            y = h - 25 * mm
        c.setFillColor(colors.HexColor("#0F172A"))
        c.setFont(_FONT_BOLD, 10)
        name_line = f"{idx}. {med.get('medicine_name') or 'Unlisted Medicine'}  {med.get('strength') or ''}".strip()
        c.drawString(22 * mm, y, name_line)
        y -= 5 * mm
        c.setFont(_FONT_REGULAR, 9)
        c.setFillColor(colors.HexColor("#334155"))
        generic = med.get("generic_name") or "--"
        dosage = med.get("dosage") or "--"
        freq = med.get("frequency") or "--"
        dur = med.get("duration_text") or (f"{med.get('duration_days')} days" if med.get("duration_days") else "--")
        meal = _format_human_label(med.get("meal_instruction") or "As directed")
        c.drawString(26 * mm, y, f"Generic: {generic} | Dose: {dosage} | Freq: {freq} | Duration: {dur} | Meal: {meal}")
        y -= 5 * mm
        if med.get("special_instructions"):
            c.setFillColor(colors.HexColor("#475569"))
            c.drawString(26 * mm, y, f"Instructions: {str(med['special_instructions'])[:92]}")
            y -= 5 * mm
        y -= 2 * mm

    if follow_up_date:
        y -= 4 * mm
        c.setFillColor(colors.HexColor("#006B5C"))
        c.setFont(_FONT_BOLD, 10)
        c.drawString(20 * mm, y, f"Recommended Follow-up Date: {follow_up_date}")

    c.setFont(_FONT_ITALIC, 8)
    c.setFillColor(colors.HexColor("#64748B"))
    c.drawString(20 * mm, 16 * mm, "Administrative support record only. Follow clinician instructions; never change dosages without medical consultation.")

    c.showPage()
    c.save()
    return buf.getvalue()


def generate_camp_report_pdf(camp_summary: dict) -> Path:
    """Fallback & primary PDF exporter for administrative Camp Summary Reports."""
    REPORTS_PATH.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    out_path = REPORTS_PATH / f"camppulse_summary_{ts}.pdf"

    c = canvas.Canvas(str(out_path), pagesize=A4)
    w, h = A4

    c.setFillColor(colors.HexColor("#0B1F33"))
    c.rect(18 * mm, h - 38 * mm, w - 36 * mm, 22 * mm, fill=1, stroke=0)
    c.setFillColor(colors.HexColor("#34D399"))
    c.setFont(_FONT_BOLD, 10)
    c.drawString(24 * mm, h - 23 * mm, "CAMPPULSE AI  |  OPERATIONS & RPA AUDIT REPORT")
    c.setFillColor(colors.white)
    c.setFont(_FONT_BOLD, 14)
    c.drawString(24 * mm, h - 32 * mm, camp_summary.get("title", "Health Camp Summary Report"))

    y = h - 50 * mm
    c.setFillColor(colors.HexColor("#0F172A"))
    c.setFont(_FONT_REGULAR, 10)
    c.drawString(20 * mm, y, f"Generated (UTC): {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}")
    y -= 10 * mm

    for label, val in camp_summary.get("metrics", {}).items():
        c.setFont(_FONT_BOLD, 10)
        c.setFillColor(colors.HexColor("#475569"))
        c.drawString(22 * mm, y, str(label))
        c.setFillColor(colors.HexColor("#0B1F33"))
        c.drawRightString(w - 22 * mm, y, str(val))
        y -= 7 * mm

    c.setFont(_FONT_ITALIC, 8)
    c.setFillColor(colors.HexColor("#64748B"))
    c.drawString(20 * mm, 18 * mm, "CampPulse AI — Generated directly from persisted application database & RPA logs.")
    c.showPage()
    c.save()
    return out_path
