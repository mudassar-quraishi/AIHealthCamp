"""
Reproducible Performance Benchmark Script for CampPulse AI 2.0 (PostgreSQL 18).
Starts an ephemeral Uvicorn FastAPI server backed by isolated PostgreSQL database `camppulse_verify`,
evaluates concurrency levels (1, 5, 10) across core endpoints, and prints exact
measured min, median (p50), p95, and max latencies in milliseconds.
Never fabricates benchmark figures.
"""

import concurrent.futures
import json
import os
import shutil
import socket
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from dotenv import load_dotenv
import httpx
import sqlalchemy as sa

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
load_dotenv(BACKEND_DIR / ".env")
PORT = 8012
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_port(host: str, port: int, timeout: float = 20.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=1.0):
                return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError(f"Benchmark server did not listen on {host}:{port}")


def summarize_ms(samples: list[float]) -> dict:
    s = sorted(samples)
    n = len(s)
    p95_idx = min(n - 1, int(0.95 * n))
    return {
        "count": n,
        "min_ms": round(s[0], 2),
        "median_p50_ms": round(statistics.median(s), 2),
        "p95_ms": round(s[p95_idx], 2),
        "max_ms": round(s[-1], 2),
    }


def run_concurrent_requests(func, concurrency: int, total_requests: int) -> dict:
    latencies = []
    errors = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
        futures = [pool.submit(func, i) for i in range(total_requests)]
        for fut in concurrent.futures.as_completed(futures):
            ok, elapsed_ms = fut.result()
            if ok:
                latencies.append(elapsed_ms)
            else:
                errors += 1
    res = summarize_ms(latencies) if latencies else {"count": 0}
    res["errors"] = errors
    res["concurrency"] = concurrency
    res["total_requests"] = total_requests
    return res


def main() -> int:
    tmp_dir = Path(tempfile.mkdtemp(prefix="camppulse_bench_"))
    data_dir = tmp_dir / "data"
    for sub in ("pending", "results", "confirmations", "reports", "vault"):
        (data_dir / sub).mkdir(parents=True, exist_ok=True)
    shutil.copy2(PROJECT_ROOT / "data" / "registrations.xlsx", data_dir / "registrations.xlsx")

    raw_db_url = os.getenv("DATABASE_URL", "").strip()
    verify_pg_url = (
        sa.engine.make_url(raw_db_url)
        .set(drivername="postgresql+psycopg", database="camppulse_verify")
        .render_as_string(hide_password=False)
    )
    env = os.environ.copy()
    env["DATA_PATH"] = str(data_dir)
    env["PRIVATE_STORAGE_PATH"] = str(data_dir / "vault")
    env["DATABASE_URL"] = verify_pg_url

    py = sys.executable
    subprocess.run(
        [
            py,
            "-c",
            (
                "import sqlalchemy as sa, db, db_models, seed; "
                "c=db.engine.connect(); c.execute(sa.text('DROP SCHEMA IF EXISTS public CASCADE')); "
                "c.execute(sa.text('CREATE SCHEMA public')); c.commit(); c.close(); "
                "db.Base.metadata.create_all(bind=db.engine); "
                "s=db.SessionLocal(); seed.seed_platform_data(s); s.close()"
            ),
        ],
        cwd=str(BACKEND_DIR),
        env=env,
        check=True,
    )

    server = subprocess.Popen(
        [py, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    try:
        wait_for_port("127.0.0.1", PORT, 25.0)
        demo_pw = os.environ.get("DEMO_DEV_PASSWORD", "CampPulse@Demo2026")

        with httpx.Client(base_url=BASE_URL, timeout=15.0) as client:
            tok_patient = client.post(
                "/api/v1/auth/login", json={"email": "patient@camppulse.demo", "password": demo_pw}
            ).json()["access_token"]
            tok_admin = client.post(
                "/api/v1/auth/login", json={"email": "admin@camppulse.demo", "password": demo_pw}
            ).json()["access_token"]

        results = {"concurrency_benchmarks": {}, "single_run_timings_ms": {}}

        for conc in (1, 5, 10):
            total = conc * 6
            # 1. Health / Camps Read Latency
            def hit_camps(_):
                t0 = time.perf_counter()
                r = httpx.get(f"{BASE_URL}/api/v1/camps", timeout=10.0)
                return r.status_code == 200, (time.perf_counter() - t0) * 1000.0

            # 2. Adherence Dashboard Computation Latency
            def hit_adherence(_):
                t0 = time.perf_counter()
                r = httpx.get(
                    f"{BASE_URL}/api/v1/adherence/dashboard/1",
                    headers={"Authorization": f"Bearer {tok_patient}"},
                    timeout=10.0,
                )
                return r.status_code == 200, (time.perf_counter() - t0) * 1000.0

            # 3. Medicine Formulary Lookup Latency
            def hit_meds(_):
                t0 = time.perf_counter()
                r = httpx.get(f"{BASE_URL}/api/v1/medicines/lookup?q=Paracetamol", timeout=10.0)
                return r.status_code == 200, (time.perf_counter() - t0) * 1000.0

            # 4. Analytics / RPA Dashboard Latency
            def hit_rpa_dash(_):
                t0 = time.perf_counter()
                r = httpx.get(
                    f"{BASE_URL}/api/v1/rpa/dashboard",
                    headers={"Authorization": f"Bearer {tok_admin}"},
                    timeout=10.0,
                )
                return r.status_code == 200, (time.perf_counter() - t0) * 1000.0

            results["concurrency_benchmarks"][f"c_{conc}"] = {
                "camps_list": run_concurrent_requests(hit_camps, conc, total),
                "adherence_dashboard": run_concurrent_requests(hit_adherence, conc, total),
                "medicine_lookup": run_concurrent_requests(hit_meds, conc, total),
                "rpa_dashboard": run_concurrent_requests(hit_rpa_dash, conc, total),
            }

        # Single-request latency measurements for heavier generation/auth endpoints
        with httpx.Client(base_url=BASE_URL, timeout=15.0) as c:
            t0 = time.perf_counter()
            r_login = c.post("/api/v1/auth/login", json={"email": "patient@camppulse.demo", "password": demo_pw})
            assert r_login.status_code == 200
            results["single_run_timings_ms"]["scrypt_jwt_login"] = round((time.perf_counter() - t0) * 1000.0, 2)

            t0 = time.perf_counter()
            r_qr = c.get("/api/v1/registrations/req_demo0001/pass.pdf")
            assert r_qr.status_code == 200
            results["single_run_timings_ms"]["health_pass_pdf_generation"] = round((time.perf_counter() - t0) * 1000.0, 2)

            t0 = time.perf_counter()
            r_xlsx = c.get("/api/v1/reports/camp.xlsx", headers={"Authorization": f"Bearer {tok_admin}"})
            assert r_xlsx.status_code == 200
            results["single_run_timings_ms"]["camp_7sheet_excel_export"] = round((time.perf_counter() - t0) * 1000.0, 2)

            t0 = time.perf_counter()
            r_pdf = c.get("/api/v1/reports/camp.pdf", headers={"Authorization": f"Bearer {tok_admin}"})
            assert r_pdf.status_code == 200
            results["single_run_timings_ms"]["camp_report_pdf_export"] = round((time.perf_counter() - t0) * 1000.0, 2)

            t0 = time.perf_counter()
            r_reconcile = c.get("/api/v1/rpa/reconcile", headers={"Authorization": f"Bearer {tok_admin}"})
            assert r_reconcile.status_code == 200
            results["single_run_timings_ms"]["db_excel_reconciliation"] = round((time.perf_counter() - t0) * 1000.0, 2)

        print("BENCHMARK_RESULTS_JSON:", json.dumps(results, indent=2))
        return 0
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
