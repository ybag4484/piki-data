"""쌀먹비서 피키 — 경량 백엔드 API (FastAPI + SQLite + APScheduler)

실행:
    pip install -r requirements.txt
    uvicorn app:app --host 0.0.0.0 --port 8080

엔드포인트:
    GET  /health
    GET  /api/alerts        → { generatedAt, alerts: [...] }
    GET  /api/coupons       → { generatedAt, coupons: [...] }
    GET  /api/schedules     → { generatedAt, schedules: [...] }
    POST /api/devices/register → { ok, deviceId, ... }  (Expo Push Token + 알림 게임 등록)

환경변수:
    PIKI_DB_PATH          SQLite 파일 경로 (기본: backend/data/piki.sqlite3)
    SCRAPE_INTERVAL_MINUTES  스크래핑 주기(분, 기본 10)
    SCRAPE_INTERVAL_HOURS    (구버전 호환) 시간 단위 주기 — 분 값이 없을 때만 사용
    DISABLE_SCHEDULER=1   내장 스케줄러 끄기 (테스트/외부 cron 사용 시)
    PUBLIC_DIR            정적 JSON 폴백 폴더 (기본: ../public)
"""
from __future__ import annotations

import json
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import db as dbmod
from scraper import run_scrape

BASE_DIR = Path(__file__).resolve().parent
KST = timezone(timedelta(hours=9))
log = logging.getLogger("piki.api")

DB_PATH = Path(os.getenv("PIKI_DB_PATH", str(BASE_DIR / "data" / "piki.sqlite3")))
PUBLIC_DIR = Path(os.getenv("PUBLIC_DIR", str(BASE_DIR.parent / "public")))


def _scrape_interval_minutes() -> float:
    """스크래핑 주기(분). SCRAPE_INTERVAL_MINUTES 우선, 없으면 옛 SCRAPE_INTERVAL_HOURS(시간) 사용."""
    raw_minutes = os.getenv("SCRAPE_INTERVAL_MINUTES", "").strip()
    if raw_minutes:
        try:
            return max(1.0, float(raw_minutes))
        except ValueError:
            pass
    raw_hours = os.getenv("SCRAPE_INTERVAL_HOURS", "").strip()
    if raw_hours:
        try:
            return max(1.0, float(raw_hours) * 60)
        except ValueError:
            pass
    return 10.0


SCRAPE_INTERVAL_MINUTES = _scrape_interval_minutes()
SCHEDULER_DISABLED = os.getenv("DISABLE_SCHEDULER", "0").strip().lower() in {
    "1",
    "true",
    "yes",
    "on",
}

database = dbmod.Database(DB_PATH)
scheduler = None


def _scheduled_scrape() -> None:
    try:
        result = run_scrape(export_dir=None, db_path=DB_PATH, send_push=True)
        log.info(
            "정기 스크래핑 완료: found=%s new=%s errors=%s",
            result.alerts_found,
            result.new_alerts,
            result.adapter_errors,
        )
    except Exception:  # 스케줄러 작업은 예외를 밖으로 던지지 않음
        log.exception("정기 스크래핑 실패")


def _start_scheduler():
    global scheduler
    if SCHEDULER_DISABLED:
        log.info("DISABLE_SCHEDULER 설정 — 내장 스케줄러를 시작하지 않습니다.")
        return None
    try:
        from apscheduler.schedulers.background import BackgroundScheduler
    except Exception as exc:
        log.warning("APScheduler 를 불러오지 못해 내장 스케줄러를 끕니다: %s", exc)
        return None
    scheduler = BackgroundScheduler(timezone="Asia/Seoul")
    scheduler.add_job(
        _scheduled_scrape,
        "interval",
        minutes=SCRAPE_INTERVAL_MINUTES,
        id="scrape-interval",
        max_instances=1,
        coalesce=True,
        next_run_time=datetime.now(KST) + timedelta(seconds=10),
    )
    scheduler.start()
    log.info("스크래퍼 스케줄러 시작: %s분마다", SCRAPE_INTERVAL_MINUTES)
    return scheduler


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _start_scheduler()
    try:
        yield
    finally:
        global scheduler
        if scheduler is not None:
            scheduler.shutdown(wait=False)
            scheduler = None


app = FastAPI(
    title="쌀먹비서 피키 API",
    version="1.0.0",
    description="게임 점검 · 라이브 요약 · 쿠폰 10분 자동 알림 백엔드",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class DeviceGame(BaseModel):
    id: str = Field(max_length=120)
    name: str = Field(max_length=120)
    barotemId: str | None = Field(default=None, max_length=40)
    maint: bool = True
    live: bool = True
    coupon: bool = True


class DeviceRegisterRequest(BaseModel):
    token: str = Field(min_length=8, max_length=4096)
    platform: str = Field(default="android", max_length=20)
    appVersion: str | None = Field(default=None, max_length=40)
    games: list[DeviceGame] = Field(default_factory=list, max_length=500)


def _static_fallback(filename: str, key: str) -> list[dict]:
    """DB 가 비어 있을 때 public/*.json 초기/정적 데이터 사용"""
    try:
        data = json.loads((PUBLIC_DIR / filename).read_text(encoding="utf-8"))
        items = data.get(key, []) if isinstance(data, dict) else []
        return items if isinstance(items, list) else []
    except Exception:
        return []


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "name": "쌀먹비서 피키 API",
        "ok": True,
        "endpoints": [
            "GET /health",
            "GET /api/alerts",
            "GET /api/coupons",
            "GET /api/schedules",
            "POST /api/devices/register",
        ],
    }


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "time": dbmod.iso_now(),
        "alerts": database.table_count("alerts"),
        "coupons": database.table_count("coupons"),
        "schedules": database.table_count("schedules"),
        "devices": database.table_count("devices"),
        "lastScrapeAt": database.get_meta("last_scrape_at"),
        "lastScrapeOkAt": database.get_meta("last_scrape_ok_at"),
        "scheduler": scheduler is not None,
    }


@app.get("/api/alerts")
def get_alerts(limit: int = 200) -> dict[str, Any]:
    limit = max(1, min(limit, 500))
    items = database.list_alerts(limit)
    source = "db"
    if not items:
        items = _static_fallback("alerts.json", "alerts")
        source = "static"
    return {
        "generatedAt": database.get_meta("last_scrape_ok_at"),
        "source": source,
        "alerts": items,
    }


@app.get("/api/coupons")
def get_coupons(limit: int = 300) -> dict[str, Any]:
    limit = max(1, min(limit, 500))
    items = database.list_coupons(limit)
    source = "db"
    if not items:
        items = _static_fallback("coupons.json", "coupons")
        source = "static"
    return {
        "generatedAt": database.get_meta("last_scrape_ok_at"),
        "source": source,
        "coupons": items,
    }


@app.get("/api/schedules")
def get_schedules(limit: int = 100) -> dict[str, Any]:
    limit = max(1, min(limit, 200))
    items = database.list_schedules(limit)
    source = "db"
    if not items:
        items = _static_fallback("schedules.json", "schedules")
        source = "static"
    return {
        "generatedAt": database.get_meta("last_scrape_ok_at"),
        "source": source,
        "schedules": items,
    }


@app.post("/api/devices/register")
def register_device(payload: DeviceRegisterRequest) -> dict[str, Any]:
    token = payload.token.strip()
    if len(token) < 8:
        raise HTTPException(status_code=422, detail="invalid push token")
    info = database.register_device(
        token=token,
        platform=(payload.platform or "android")[:20],
        app_version=payload.appVersion,
        games=[g.model_dump() for g in payload.games],
    )
    return {"ok": True, **info}
