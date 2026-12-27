"""쌀먹비서 피키 — SQLite 저장소 (표준 라이브러리 sqlite3 만 사용)."""
from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

from coupon_utils import is_coupon_expired, to_kst

KST = timezone(timedelta(hours=9))

SCHEMA = """
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  barotem_id TEXT,
  kind TEXT NOT NULL,
  status TEXT,
  tone TEXT,
  title TEXT NOT NULL,
  detail TEXT,
  time TEXT,
  timestamp TEXT,
  url TEXT,
  summary TEXT,
  source TEXT,
  first_seen TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alerts_ts ON alerts(timestamp DESC);

CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  reward TEXT,
  expires_at TEXT,
  created_at TEXT,
  first_seen TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  barotem_id TEXT,
  kind TEXT,
  status TEXT,
  tone TEXT,
  title TEXT NOT NULL,
  detail TEXT,
  time TEXT,
  at TEXT,
  url TEXT
);

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL DEFAULT 'android',
  app_version TEXT,
  games TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
"""


def iso_now() -> str:
    return datetime.now(KST).isoformat(timespec="seconds")


class Database:
    """스레드 안전한 SQLite 래퍼 (FastAPI + APScheduler 백그라운드 작업 공용)"""

    def __init__(self, path: str | Path = ":memory:"):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(self.path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        with self._lock:
            self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.executescript(SCHEMA)
            self.conn.commit()

    def close(self) -> None:
        with self._lock:
            self.conn.close()

    # ---------------- alerts ----------------
    def upsert_alerts(self, alerts: Iterable[dict]) -> list[dict]:
        """알림 저장 후 '처음 본' 알림 목록 반환 (푸시 발송 대상)"""
        now = iso_now()
        new_alerts: list[dict] = []
        with self._lock:
            for alert in alerts:
                alert_id = str(alert.get("id") or "").strip()
                title = str(alert.get("title") or "").strip()
                if not alert_id or not title:
                    continue
                exists = self.conn.execute(
                    "SELECT 1 FROM alerts WHERE id = ?", (alert_id,)
                ).fetchone()
                summary = alert.get("summary")
                summary_json = (
                    json.dumps(summary, ensure_ascii=False)
                    if isinstance(summary, (list, dict))
                    else (summary if isinstance(summary, str) and summary else None)
                )
                self.conn.execute(
                    """
                    INSERT INTO alerts
                      (id, game, barotem_id, kind, status, tone, title, detail,
                       time, timestamp, url, summary, source, first_seen)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET
                      game=excluded.game,
                      barotem_id=excluded.barotem_id,
                      kind=excluded.kind,
                      status=excluded.status,
                      tone=excluded.tone,
                      title=excluded.title,
                      detail=excluded.detail,
                      time=excluded.time,
                      timestamp=excluded.timestamp,
                      url=excluded.url,
                      summary=excluded.summary,
                      source=excluded.source
                    """,
                    (
                        alert_id,
                        alert.get("game", ""),
                        alert.get("barotemId"),
                        alert.get("kind", "maint"),
                        alert.get("status", ""),
                        alert.get("tone", "neutral"),
                        title,
                        alert.get("detail", ""),
                        alert.get("time", ""),
                        alert.get("timestamp"),
                        alert.get("url"),
                        summary_json,
                        alert.get("source", "remote"),
                        now,
                    ),
                )
                if not exists:
                    new_alerts.append(alert)
            self.conn.commit()
        return new_alerts

    def list_alerts(self, limit: int = 200) -> list[dict]:
        with self._lock:
            rows = self.conn.execute(
                "SELECT * FROM alerts ORDER BY COALESCE(timestamp, '') DESC, first_seen DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [self._alert_row(r) for r in rows]

    @staticmethod
    def _alert_row(row: sqlite3.Row) -> dict:
        summary: Any = row["summary"]
        if isinstance(summary, str) and summary:
            try:
                parsed = json.loads(summary)
                summary = parsed if isinstance(parsed, (list, dict)) else summary
            except Exception:
                pass
        else:
            summary = None
        data: dict = {
            "id": row["id"],
            "game": row["game"],
            "kind": row["kind"],
            "status": row["status"] or "",
            "tone": row["tone"] or "neutral",
            "title": row["title"],
            "detail": row["detail"] or "",
            "time": row["time"] or "",
            "source": row["source"] or "remote",
        }
        if row["barotem_id"]:
            data["barotemId"] = row["barotem_id"]
        if row["timestamp"]:
            data["timestamp"] = row["timestamp"]
        if row["url"]:
            data["url"] = row["url"]
        if summary:
            data["summary"] = summary
        return data

    # ---------------- coupons ----------------
    def upsert_coupons(self, coupons: Iterable[dict]) -> list[dict]:
        now = iso_now()
        new_coupons: list[dict] = []
        with self._lock:
            for coupon in coupons:
                code = str(coupon.get("code") or "").strip().upper()
                if not code:
                    continue
                exists = self.conn.execute(
                    "SELECT 1 FROM coupons WHERE code = ?", (code,)
                ).fetchone()
                cid = str(coupon.get("id") or f"coupon-{code}")
                self.conn.execute(
                    """
                    INSERT INTO coupons (id, game, code, reward, expires_at, created_at, first_seen)
                    VALUES (?,?,?,?,?,?,?)
                    ON CONFLICT(code) DO UPDATE SET
                      game=excluded.game,
                      reward=excluded.reward,
                      expires_at=excluded.expires_at
                    """,
                    (
                        cid,
                        coupon.get("game", "기타 게임"),
                        code,
                        coupon.get("reward"),
                        coupon.get("expiresAt"),
                        coupon.get("createdAt") or now,
                        now,
                    ),
                )
                if not exists:
                    new_coupons.append({**coupon, "code": code, "id": cid})
            self.conn.commit()
        return new_coupons

    def list_coupons(self, limit: int = 300, now: datetime | str | None = None) -> list[dict]:
        """쿠폰 목록 — 기한이 지난 쿠폰은 제외 (expiresAt 없음/파싱 불가는 유지)."""
        now_kst = to_kst(now)
        with self._lock:
            rows = self.conn.execute(
                "SELECT * FROM coupons ORDER BY COALESCE(created_at, '') DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [
            {
                "id": r["id"],
                "game": r["game"],
                "code": r["code"],
                "reward": r["reward"] or "",
                "expiresAt": r["expires_at"],
                "used": False,
                "createdAt": r["created_at"] or "",
                "source": "remote",
            }
            for r in rows
            if not is_coupon_expired(r["expires_at"], now_kst)
        ]

    # ---------------- schedules ----------------
    def upsert_schedules(self, schedules: Iterable[dict]) -> int:
        count = 0
        with self._lock:
            for s in schedules:
                sid = str(s.get("id") or "").strip()
                title = str(s.get("title") or "").strip()
                if not sid or not title:
                    continue
                self.conn.execute(
                    """
                    INSERT INTO schedules
                      (id, game, barotem_id, kind, status, tone, title, detail, time, at, url)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET
                      game=excluded.game,
                      barotem_id=excluded.barotem_id,
                      kind=excluded.kind,
                      status=excluded.status,
                      tone=excluded.tone,
                      title=excluded.title,
                      detail=excluded.detail,
                      time=excluded.time,
                      at=excluded.at,
                      url=excluded.url
                    """,
                    (
                        sid,
                        s.get("game", ""),
                        s.get("barotemId"),
                        s.get("kind", "maint"),
                        s.get("status", "예정"),
                        s.get("tone", "amber"),
                        title,
                        s.get("detail", ""),
                        s.get("time", ""),
                        s.get("at"),
                        s.get("url"),
                    ),
                )
                count += 1
            self.conn.commit()
        return count

    def list_schedules(self, limit: int = 100) -> list[dict]:
        with self._lock:
            rows = self.conn.execute(
                "SELECT * FROM schedules ORDER BY COALESCE(at, '') ASC LIMIT ?", (limit,)
            ).fetchall()
        out: list[dict] = []
        for r in rows:
            item: dict = {
                "id": r["id"],
                "game": r["game"],
                "kind": r["kind"] or "maint",
                "status": r["status"] or "예정",
                "tone": r["tone"] or "amber",
                "title": r["title"],
                "detail": r["detail"] or "",
                "time": r["time"] or "",
            }
            if r["barotem_id"]:
                item["barotemId"] = r["barotem_id"]
            if r["at"]:
                item["at"] = r["at"]
            if r["url"]:
                item["url"] = r["url"]
            out.append(item)
        return out

    # ---------------- devices ----------------
    def register_device(
        self,
        token: str,
        platform: str = "android",
        app_version: str | None = None,
        games: list[dict] | None = None,
    ) -> dict:
        now = iso_now()
        games_json = json.dumps(games or [], ensure_ascii=False)
        with self._lock:
            self.conn.execute(
                """
                INSERT INTO devices (token, platform, app_version, games, created_at, updated_at)
                VALUES (?,?,?,?,?,?)
                ON CONFLICT(token) DO UPDATE SET
                  platform=excluded.platform,
                  app_version=excluded.app_version,
                  games=excluded.games,
                  updated_at=excluded.updated_at
                """,
                (token, platform, app_version, games_json, now, now),
            )
            self.conn.commit()
            row = self.conn.execute(
                "SELECT id, created_at FROM devices WHERE token = ?", (token,)
            ).fetchone()
        return {
            "deviceId": row["id"] if row else None,
            "createdAt": row["created_at"] if row else now,
            "updatedAt": now,
            "gamesCount": len(games or []),
        }

    def list_device_tokens(self) -> list[str]:
        with self._lock:
            rows = self.conn.execute(
                "SELECT token FROM devices ORDER BY updated_at DESC"
            ).fetchall()
        return [r["token"] for r in rows if r["token"]]

    def count_devices(self) -> int:
        with self._lock:
            row = self.conn.execute("SELECT COUNT(*) AS c FROM devices").fetchone()
        return int(row["c"]) if row else 0

    # ---------------- meta ----------------
    def get_meta(self, key: str, default: str | None = None) -> str | None:
        with self._lock:
            row = self.conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else default

    def set_meta(self, key: str, value: str) -> None:
        with self._lock:
            self.conn.execute(
                "INSERT INTO meta (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, value),
            )
            self.conn.commit()

    def table_count(self, table: str) -> int:
        if table not in {"alerts", "coupons", "schedules", "devices"}:
            raise ValueError(f"unknown table: {table}")
        with self._lock:
            row = self.conn.execute(f"SELECT COUNT(*) AS c FROM {table}").fetchone()
        return int(row["c"]) if row else 0
