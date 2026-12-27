"""쿠폰 만료 판정 (KST 기준) — 앱 `src/utils.ts` 의 isCouponExpired 와 동일 규칙.

- expiresAt 이 'YYYY-MM-DD'(날짜만): KST 기준 그날 23:59:59까지 유효하고
  다음날 00:00:00(+09:00)부터 만료.
- ISO-8601(시각 포함): 그 시각 < now 이면 만료 (타임존이 없으면 KST 로 간주).
- expiresAt 이 없거나 파싱 불가('기한 없음' 등): 만료 아님(False).
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterable

KST = timezone(timedelta(hours=9))
_DATE_ONLY_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


@dataclass(frozen=True)
class CouponExpiry:
    """expiresAt 해석 결과 (모두 KST 기준)."""

    date_kst: date  # 마감일
    boundary: datetime  # 이 시각부터 만료 (date_only 면 다음날 00:00:00 KST)
    date_only: bool
    hour: int | None = None
    minute: int | None = None


def to_kst(now: datetime | str | None = None) -> datetime:
    """now → KST aware datetime. naive datetime 은 KST 로 간주, None 이면 현재 시각."""
    if now is None:
        return datetime.now(KST)
    if isinstance(now, str):
        raw = now.strip()
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        dt = datetime.fromisoformat(raw)
    else:
        dt = now
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KST)
    return dt.astimezone(KST)


def parse_coupon_expiry(expires_at: Any) -> CouponExpiry | None:
    """expiresAt → CouponExpiry. 없음/파싱 불가면 None."""
    raw = str(expires_at or "").strip()
    if not raw:
        return None
    m = _DATE_ONLY_RE.match(raw)
    if m:
        try:
            d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
        boundary = datetime(d.year, d.month, d.day, tzinfo=KST) + timedelta(days=1)
        return CouponExpiry(date_kst=d, boundary=boundary, date_only=True)
    try:
        iso = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
        dt = datetime.fromisoformat(iso)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KST)
    kst = dt.astimezone(KST)
    return CouponExpiry(
        date_kst=kst.date(),
        boundary=kst,
        date_only=False,
        hour=kst.hour,
        minute=kst.minute,
    )


def is_coupon_expired(expires_at: Any, now: datetime | str | None = None) -> bool:
    """만료 여부 — expiresAt 없음/파싱 불가는 항상 False(만료 아님)."""
    info = parse_coupon_expiry(expires_at)
    if info is None:
        return False
    now_kst = to_kst(now)
    if info.date_only:
        return now_kst >= info.boundary
    return info.boundary < now_kst


def filter_active_coupons(
    coupons: Iterable[dict], now: datetime | str | None = None
) -> list[dict]:
    """기한이 지난 쿠폰만 제외한 목록 (expiresAt 없는 쿠폰은 유지)."""
    now_kst = to_kst(now)
    return [
        c
        for c in coupons
        if isinstance(c, dict) and not is_coupon_expired(c.get("expiresAt"), now_kst)
    ]
