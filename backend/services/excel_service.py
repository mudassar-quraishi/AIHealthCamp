"""
Excel integration, post-write verification, DB vs Excel reconciliation,
and multi-sheet Camp Report Excel generation using OpenPyXL.
"""

from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
import openpyxl
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy.orm import Session

from config import REGISTRATIONS_XLSX_PATH, REPORTS_PATH
from db_models import (
    AutomationJob,
    CheckIn,
    Consultation,
    DispensingRecord,
    HealthCamp,
    InventoryBatch,
    PlatformException,
    Registration,
)
from security import sanitize_excel_cell


EXCEL_HEADERS = [
    "Registration ID",
    "Full Name",
    "Age",
    "Gender",
    "Mobile Number",
    "Address",
    "Health Service",
    "Registration Date",
    "Status",
]


def ensure_registrations_workbook(xlsx_path: Path = REGISTRATIONS_XLSX_PATH) -> Path:
    """Create registrations.xlsx with standard headers only if missing."""
    xlsx_path.parent.mkdir(parents=True, exist_ok=True)
    if not xlsx_path.is_file():
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "registrations"
        ws.append(EXCEL_HEADERS)
        for col_idx in range(1, len(EXCEL_HEADERS) + 1):
            c = ws.cell(row=1, column=col_idx)
            c.font = Font(bold=True, color="FFFFFF")
            c.fill = PatternFill("solid", fgColor="0B1F33")
        wb.save(xlsx_path)
    return xlsx_path


def read_excel_registrations(xlsx_path: Path = REGISTRATIONS_XLSX_PATH) -> list[dict]:
    """Read populated rows from registrations.xlsx safely (read-only)."""
    if not xlsx_path.is_file():
        return []
    wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
    ws = wb["registrations"] if "registrations" in wb.sheetnames else wb.active
    records = []
    for row_idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        reg_id = str(row[0]).strip() if row and len(row) > 0 and row[0] is not None else ""
        if not reg_id:
            continue
        records.append(
            {
                "row_number": row_idx,
                "registration_id": reg_id,
                "full_name": str(row[1]).strip() if len(row) > 1 and row[1] is not None else "",
                "age": row[2] if len(row) > 2 else None,
                "gender": str(row[3]).strip() if len(row) > 3 and row[3] is not None else "",
                "mobile_number": str(row[4]).strip() if len(row) > 4 and row[4] is not None else "",
                "address": str(row[5]).strip() if len(row) > 5 and row[5] is not None else "",
                "health_service": str(row[6]).strip() if len(row) > 6 and row[6] is not None else "",
                "registration_date": str(row[7]).strip() if len(row) > 7 and row[7] is not None else "",
                "status": str(row[8]).strip() if len(row) > 8 and row[8] is not None else "",
            }
        )
    wb.close()
    return records


def verify_excel_registration_row(
    registration_id: Optional[str] = None,
    mobile_number: Optional[str] = None,
    full_name: Optional[str] = None,
    xlsx_path: Path = REGISTRATIONS_XLSX_PATH,
) -> tuple[bool, Optional[dict]]:
    """
    Independently verify that UiPath persisted the expected row in registrations.xlsx.
    Returns (found_and_matched, row_dict).
    """
    rows = read_excel_registrations(xlsx_path)
    for row in reversed(rows):
        if registration_id and row["registration_id"] == registration_id:
            return True, row
        if mobile_number and full_name:
            if row["mobile_number"] == mobile_number and row["full_name"].lower() == full_name.lower():
                return True, row
    return False, None


def remove_excel_registration_row(
    registration_id: Optional[str],
    xlsx_path: Path = REGISTRATIONS_XLSX_PATH,
) -> bool:
    """Remove a deleted registration row from registrations.xlsx cleanly so DB & Excel stay synced."""
    if not registration_id or not xlsx_path.is_file():
        return False
    wb = openpyxl.load_workbook(xlsx_path)
    ws = wb.active
    removed = False
    for row_idx in range(ws.max_row, 1, -1):
        cell_val = ws.cell(row=row_idx, column=1).value
        if cell_val is not None and str(cell_val).strip() == registration_id:
            ws.delete_rows(row_idx, 1)
            removed = True
    if removed:
        wb.save(xlsx_path)
    wb.close()
    return removed


def reconcile_db_and_excel(db: Session, xlsx_path: Path = REGISTRATIONS_XLSX_PATH) -> dict:
    """
    Compare primary SQL Registration records against registrations.xlsx.
    Detects missing Excel records, missing DB records, duplicates, and field conflicts
    without silently overwriting conflicting patient data.
    """
    excel_rows = read_excel_registrations(xlsx_path)
    db_regs = db.query(Registration).all()

    excel_by_id: dict[str, list[dict]] = {}
    for r in excel_rows:
        excel_by_id.setdefault(r["registration_id"], []).append(r)

    db_by_code = {r.registration_code: r for r in db_regs if r.registration_code}

    duplicate_excel_ids = [rid for rid, items in excel_by_id.items() if len(items) > 1]
    missing_in_db = [rows[0] for rid, rows in excel_by_id.items() if rid not in db_by_code]
    missing_in_excel = [
        {
            "request_id": reg.request_id,
            "registration_code": reg.registration_code,
            "full_name": reg.full_name,
            "mobile_number": reg.mobile_number,
            "status": reg.status,
        }
        for reg in db_regs
        if reg.status in ("REGISTERED", "CHECKED_IN", "COMPLETED")
        and (not reg.registration_code or reg.registration_code not in excel_by_id)
    ]

    field_conflicts = []
    matched_count = 0
    for code, db_reg in db_by_code.items():
        if code in excel_by_id:
            ex = excel_by_id[code][0]
            diffs = []
            if (db_reg.full_name or "").strip().lower() != ex["full_name"].strip().lower():
                diffs.append({"field": "full_name", "db": db_reg.full_name, "excel": ex["full_name"]})
            if str(db_reg.mobile_number or "").strip() != str(ex["mobile_number"]).strip():
                diffs.append({"field": "mobile_number", "db": db_reg.mobile_number, "excel": ex["mobile_number"]})
            if (db_reg.health_service or "").strip().lower() != ex["health_service"].strip().lower():
                diffs.append({"field": "health_service", "db": db_reg.health_service, "excel": ex["health_service"]})
            if diffs:
                field_conflicts.append({"registration_code": code, "differences": diffs})
            else:
                matched_count += 1

    return {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "excel_path": str(xlsx_path),
        "total_excel_rows": len(excel_rows),
        "total_db_registrations": len(db_regs),
        "matched_count": matched_count,
        "missing_in_excel": missing_in_excel,
        "missing_in_db": missing_in_db,
        "duplicate_excel_ids": duplicate_excel_ids,
        "field_conflicts": field_conflicts,
        "is_clean": not (missing_in_excel or duplicate_excel_ids or field_conflicts),
    }


def generate_camp_report_excel(db: Session, camp_id: Optional[int] = None) -> Path:
    """
    Generate a formatted multi-sheet Excel report covering:
    Overview, Registrations, Attendance, Consultations, Pharmacy, Automation, Exceptions.
    Applies spreadsheet formula injection sanitization on all dynamic string cells.
    """
    REPORTS_PATH.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    suffix = f"camp_{camp_id}" if camp_id else "all_camps"
    out_path = REPORTS_PATH / f"camppulse_report_{suffix}_{ts}.xlsx"

    wb = openpyxl.Workbook()
    header_fill = PatternFill("solid", fgColor="0B1F33")
    header_font = Font(bold=True, color="FFFFFF")

    def _style_headers(ws, headers: list[str]):
        ws.append(headers)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="left", vertical="center")
            ws.column_dimensions[openpyxl.utils.get_column_letter(col_idx)].width = 22

    # 1. Overview Sheet
    ws_overview = wb.active
    ws_overview.title = "Overview"
    _style_headers(ws_overview, ["Metric", "Value"])

    reg_q = db.query(Registration)
    chk_q = db.query(CheckIn)
    con_q = db.query(Consultation)
    if camp_id:
        reg_q = reg_q.filter(Registration.camp_id == camp_id)
        chk_q = chk_q.filter(CheckIn.camp_id == camp_id)
        con_q = con_q.filter(Consultation.camp_id == camp_id)

    regs = reg_q.all()
    checkins = chk_q.all()
    consults = con_q.all()
    jobs = db.query(AutomationJob).all()
    excs = db.query(PlatformException).all()

    overview_rows = [
        ("Report Scope", f"Camp ID {camp_id}" if camp_id else "All Health Camps"),
        ("Generated At UTC", datetime.now(timezone.utc).isoformat()),
        ("Total Registrations", len(regs)),
        ("Total Checked-In Participants", len(checkins)),
        ("Total Consultations", len(consults)),
        ("Total RPA Jobs", len(jobs)),
        ("Completed RPA Jobs", sum(1 for j in jobs if j.status == "COMPLETED")),
        ("Failed RPA Jobs", sum(1 for j in jobs if j.status == "FAILED")),
        ("Open Platform Exceptions", sum(1 for e in excs if e.resolution_status == "OPEN")),
    ]
    for k, v in overview_rows:
        ws_overview.append([sanitize_excel_cell(k), v])

    # Add Bar Chart summarizing service counts on Overview sheet
    svc_counts: dict[str, int] = {}
    for r in regs:
        svc = r.health_service or "Unknown"
        svc_counts[svc] = svc_counts.get(svc, 0) + 1
    if svc_counts:
        start_r = len(overview_rows) + 3
        ws_overview.cell(row=start_r, column=1, value="Health Service").font = Font(bold=True)
        ws_overview.cell(row=start_r, column=2, value="Registrations").font = Font(bold=True)
        for idx, (svc_name, cnt) in enumerate(sorted(svc_counts.items()), start=1):
            ws_overview.cell(row=start_r + idx, column=1, value=sanitize_excel_cell(svc_name))
            ws_overview.cell(row=start_r + idx, column=2, value=cnt)
        chart = BarChart()
        chart.title = "Registrations by Health Service"
        chart.y_axis.title = "Count"
        data_ref = Reference(ws_overview, min_col=2, min_row=start_r, max_row=start_r + len(svc_counts))
        cats_ref = Reference(ws_overview, min_col=1, min_row=start_r + 1, max_row=start_r + len(svc_counts))
        chart.add_data(data_ref, titles_from_data=True)
        chart.set_categories(cats_ref)
        ws_overview.add_chart(chart, "D3")

    # 2. Registrations
    ws_reg = wb.create_sheet("Registrations")
    _style_headers(ws_reg, ["Request ID", "Reg Code", "Full Name", "Age", "Gender", "Mobile", "Service", "Status", "RPA Verified", "Seed Flag"])
    for r in regs:
        ws_reg.append([
            sanitize_excel_cell(r.request_id),
            sanitize_excel_cell(r.registration_code or ""),
            sanitize_excel_cell(r.full_name),
            r.age,
            sanitize_excel_cell(r.gender),
            sanitize_excel_cell(r.mobile_number),
            sanitize_excel_cell(r.health_service),
            sanitize_excel_cell(r.status),
            str(r.rpa_verified),
            "DEMO_SEED" if r.is_demo_seed else "LIVE",
        ])

    # 3. Attendance
    ws_att = wb.create_sheet("Attendance")
    _style_headers(ws_att, ["CheckIn ID", "Registration ID", "Camp ID", "Method", "Checked In At"])
    for c in checkins:
        ws_att.append([c.id, c.registration_id, c.camp_id, sanitize_excel_cell(c.check_in_method), str(c.checked_in_at)])

    # 4. Consultations
    ws_con = wb.create_sheet("Consultations")
    _style_headers(ws_con, ["Consultation ID", "Patient Profile ID", "Diagnosis", "Status", "Follow-up Date"])
    for c in consults:
        ws_con.append([c.id, c.patient_profile_id, sanitize_excel_cell(c.diagnosis or ""), sanitize_excel_cell(c.status), str(c.follow_up_date or "")])

    # 5. Pharmacy
    ws_ph = wb.create_sheet("Pharmacy")
    _style_headers(ws_ph, ["Batch ID", "Medicine ID", "Batch Number", "Quantity Available", "Reorder Threshold", "Expiry Date"])
    for b in db.query(InventoryBatch).all():
        ws_ph.append([b.id, b.medicine_id, sanitize_excel_cell(b.batch_number), b.quantity_available, b.reorder_threshold, str(b.expiry_date)])

    # 6. Automation
    ws_rpa = wb.create_sheet("Automation")
    _style_headers(ws_rpa, ["Job UID", "Job Type", "Status", "Robot ID", "Retries", "Duration (ms)", "Simulation"])
    for j in jobs:
        ws_rpa.append([sanitize_excel_cell(j.job_uid), sanitize_excel_cell(j.job_type), sanitize_excel_cell(j.status), sanitize_excel_cell(j.claimed_by_robot_id or ""), j.retry_count, j.execution_duration_ms or 0, str(j.is_simulation)])

    # 7. Exceptions
    ws_exc = wb.create_sheet("Exceptions")
    _style_headers(ws_exc, ["Exception UID", "Job UID", "Module", "Category", "Severity", "Error Code", "Status", "Description"])
    for e in excs:
        ws_exc.append([sanitize_excel_cell(e.exception_uid), sanitize_excel_cell(e.related_job_uid or ""), sanitize_excel_cell(e.module), sanitize_excel_cell(e.category), sanitize_excel_cell(e.severity), sanitize_excel_cell(e.error_code), sanitize_excel_cell(e.resolution_status), sanitize_excel_cell(e.safe_description)])

    wb.save(out_path)
    return out_path
