"""쿠폰 마지막 날(마감 당일) 1회 리마인드 푸시 — KST 기준.

발송 규칙
- 대상: 아직 만료 전이고, expiresAt 의 KST 날짜가 오늘(YYYY-MM-DD)인 쿠폰.
  expiresAt 이 없거나 파싱 불가('기한 없음' 등)면 제외, 이미 만료된 쿠폰도 제외.
- 시간: KST 08:00 <= now < 23:59 에만 발송.
  자정~07:59 에는 보류(state 기록 안 함) → 08:00 이후 첫 10분 실행에서 발송.
- 중복 방지: 쿠폰코드별 "{code}:{YYYY-MM-DD}" 키를 state(`last_day_push_sent`)에 기록해
  10분마다 크론이 돌아도 마지막 날 딱 1회만 발송.
  · DB 모드: `meta` 테이블 key `last_day_push_sent` (JSON 문자열 목록)
  · 정적 JSON 모드(GitHub Actions): `public/coupons.json` 문서 필드 `last_day_push_sent`
    (워크플로가 `public/coupons.json` 을 커밋하므로 실행 간에 보존됨)
- 토픽: 기존 쿠폰 푸시와 동일한 `piki_{gameId}_coupon` (fcm_push.topic_for_alert 규칙).
- 문구: 제목 `[게임명] 쿠폰 오늘 마감`,
  본문 `"{code} — 오늘(MM/DD) 마지막 날이에요. 마감 전 입력해 주세요."`
  (구체 시각이 있으면 `오늘(MM/DD) HH:MM 마감이에요.`, 보상이 있으면 짧게 뒤에 붙임)
- `FCM_SERVICE_ACCOUNT_JSON` 없음 · `--dry-run` · `PUSH_ENABLED=0` → 실제 발송 없이
  안전하게 skip 하고 결과 dict(summary stats)에만 남김. 이때는 state 를 기록하지 않는다.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, time as dt_time
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Iterable

import fcm_push
from coupon_utils import is_coupon_expired, parse_coupon_expiry, to_kst

log = logging.getLogger("piki.coupon_reminder")

STATE_KEY = "last_day_push_sent"
SEND_START = dt_time(8, 0)  # KST 08:00 이상
SEND_END = dt_time(23, 59)  # KST 23:59 미만
MAX_STATE_ENTRIES = 300
REGISTRY_PATH = Path(__file__).resolve().parent / "games_registry.json"
CLICK_ACTION = "com.piki.ssalmeok.OPEN_ALERT"
MAX_REWARD_LEN = 40


def in_send_window(now: datetime | str | None = None) -> bool:
    """KST 08:00 <= now < 23:59 이면 발송 가능(새벽 방해금지 회피)."""
    t = to_kst(now).time()
    return SEND_START <= t < SEND_END


@lru_cache(maxsize=1)
def _barotem_by_game_name() -> dict[str, str]:
    """games_registry.json 의 게임명(소문자) → 바로템 ID 매핑."""
    try:
        data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}
    games = data.get("games") if isinstance(data, dict) else None
    out: dict[str, str] = {}
    for game in games if isinstance(games, list) else []:
        if not isinstance(game, dict):
            continue
        name = str(game.get("name") or "").strip().lower()
        bid = str(game.get("barotem_id") or "").strip()
        if name and bid.isdigit():
            out[name] = bid
    return out


def resolve_barotem_id(coupon: dict[str, Any]) -> str | None:
    """쿠폰의 게임 → 바로템 ID (coupon.barotemId 우선, 없으면 레지스트리 게임명 매칭)."""
    bid = str(coupon.get("barotemId") or coupon.get("barotem_id") or "").strip()
    if bid.isdigit():
        return bid
    name = str(coupon.get("game") or "").strip().lower()
    if not name:
        return None
    return _barotem_by_game_name().get(name)


def coupon_state_key(
    coupon: dict[str, Any], day: str | None = None, now: datetime | str | None = None
) -> str:
    """중복 방지 키 — "{coupon_id_or_code}:{YYYY-MM-DD}" (코드 우선, 없으면 id)."""
    ident = str(coupon.get("code") or coupon.get("id") or "").strip().upper()
    day_str = day or to_kst(now).date().isoformat()
    return f"{ident}:{day_str}"


def select_last_day_coupons(
    coupons: Iterable[dict[str, Any]], now: datetime | str | None = None
) -> list[dict[str, Any]]:
    """오늘(KST) 마감이고 아직 만료 전인 쿠폰만 골라냄."""
    now_kst = to_kst(now)
    today = now_kst.date()
    out: list[dict[str, Any]] = []
    for coupon in coupons:
        if not isinstance(coupon, dict) or not str(coupon.get("code") or "").strip():
            continue
        info = parse_coupon_expiry(coupon.get("expiresAt"))
        if info is None:
            continue
        if is_coupon_expired(coupon.get("expiresAt"), now_kst):
            continue
        if info.date_kst != today:
            continue
        out.append(coupon)
    return out


def build_last_day_message(
    coupon: dict[str, Any], now: datetime | str | None = None
) -> dict[str, Any] | None:
    """쿠폰 → FCM HTTP v1 `message` 객체 (기존 fcm_push 메시지 형식과 동일)."""
    code = str(coupon.get("code") or "").strip()
    info = parse_coupon_expiry(coupon.get("expiresAt"))
    if not code or info is None:
        return None
    game = str(coupon.get("game") or "게임").strip() or "게임"
    barotem_id = resolve_barotem_id(coupon)
    topic = fcm_push.topic_for_alert(
        {
            "kind": "coupon",
            "barotemId": barotem_id,
            "game": game,
        }
    )
    if not topic:
        return None

    mmdd = info.date_kst.strftime("%m/%d")
    if info.date_only:
        when_text = f"오늘({mmdd}) 마지막 날이에요"
    else:
        when_text = f"오늘({mmdd}) {info.hour:02d}:{info.minute:02d} 마감이에요"
    body = f"{code} — {when_text}. 마감 전 입력해 주세요."
    reward = " ".join(str(coupon.get("reward") or "").split())
    if reward:
        body += f" · {reward[:MAX_REWARD_LEN]}"

    title = f"[{game}] 쿠폰 오늘 마감"[:80]
    data: dict[str, str] = {
        "kind": "coupon",
        "game": game,
        "couponCode": code,
        "topic": topic,
        "reminder": "last_day",
        "expiresAt": str(coupon.get("expiresAt") or ""),
        "date": info.date_kst.isoformat(),
    }
    if barotem_id:
        data["barotemId"] = str(barotem_id)
    return {
        "topic": topic,
        "notification": {"title": title, "body": body[:240]},
        "data": data,
        "android": {
            "priority": "high",
            "notification": {
                "channel_id": fcm_push.ANDROID_CHANNEL_ID,
                "sound": "default",
                "click_action": CLICK_ACTION,
            },
        },
    }


# ---------------------------------------------------------------------------
# state (`last_day_push_sent`) — DB meta / coupons.json 문서 / JSON 문자열
# ---------------------------------------------------------------------------
def _normalize_keys(keys: Iterable[Any]) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for key in keys:
        text = str(key or "").strip()
        if text and text not in seen:
            seen.add(text)
            out.append(text)
    return out


def _merge_state(existing: Iterable[str], new_keys: Iterable[str]) -> list[str]:
    return _normalize_keys([*existing, *new_keys])[-MAX_STATE_ENTRIES:]


def state_from_json(raw: str | None) -> list[str]:
    """DB meta 값(JSON 문자열) → sent 키 목록."""
    if not raw:
        return []
    try:
        data = json.loads(raw)
    except Exception:
        return []
    if isinstance(data, dict):
        data = data.get(STATE_KEY)
    if not isinstance(data, list):
        return []
    return _normalize_keys(data)


def state_to_json(keys: Iterable[str]) -> str:
    """sent 키 목록 → DB meta 저장용 JSON 문자열."""
    return json.dumps(_normalize_keys(keys)[-MAX_STATE_ENTRIES:], ensure_ascii=False)


def _read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load_export_state(coupons_path: Path | str) -> list[str]:
    """public/coupons.json 문서의 `last_day_push_sent` 목록."""
    doc = _read_json(Path(coupons_path))
    raw = doc.get(STATE_KEY)
    return _normalize_keys(raw) if isinstance(raw, list) else []


def save_export_state(coupons_path: Path | str, keys: Iterable[str]) -> None:
    """public/coupons.json 문서의 `last_day_push_sent` 에 키를 병합 저장(다른 필드 유지)."""
    path = Path(coupons_path)
    doc = _read_json(path)
    if not doc:
        return
    doc[STATE_KEY] = _merge_state(load_export_state(path), keys)
    _write_json(path, doc)


# ---------------------------------------------------------------------------
# 발송
# ---------------------------------------------------------------------------
def notify_last_day_coupons(
    coupons: Iterable[dict[str, Any]],
    *,
    now: datetime | str | None = None,
    sent_keys: Iterable[str] = (),
    on_sent: Callable[[list[str]], None] | None = None,
    service_account: dict[str, Any] | None = None,
    token_provider: Callable[[dict[str, Any]], str] | None = None,
    sender: Callable[[str, str, dict[str, Any]], Any] | None = None,
    dry_run: bool = False,
    force: bool = False,
) -> dict[str, Any]:
    """오늘 마감 쿠폰에 대해 KST 08:00~23:59 사이 쿠폰코드당 1회 리마인드 푸시.

    반환 dict 는 ScrapeResult.coupon_reminder(summary stats)에 그대로 실린다.
    """
    now_kst = to_kst(now)
    today = now_kst.date().isoformat()
    coupon_list = [c for c in coupons if isinstance(c, dict)]
    candidates = select_last_day_coupons(coupon_list, now_kst)
    candidate_keys = [coupon_state_key(c, today) for c in candidates]
    base: dict[str, Any] = {
        "today": today,
        "inWindow": in_send_window(now_kst),
        "candidates": [str(c.get("code") or "") for c in candidates],
        "candidateKeys": candidate_keys,
    }

    if dry_run:
        log.info("쿠폰 마감일 푸시 dry-run — 오늘 마감 %d건, 실제 발송 없음", len(candidates))
        return {**base, "ok": True, "sent": 0, "skipped": True, "reason": "dry_run"}

    if not force and not fcm_push.push_enabled():
        return {**base, "ok": True, "sent": 0, "skipped": True, "reason": "push_disabled"}

    if not force and not in_send_window(now_kst):
        log.info(
            "쿠폰 마감일 푸시 보류 — KST %s (08:00~23:59 아님), 오늘 마감 %d건",
            now_kst.strftime("%H:%M"),
            len(candidates),
        )
        return {
            **base,
            "ok": True,
            "sent": 0,
            "skipped": True,
            "deferred": True,
            "reason": "quiet_hours",
        }

    if not candidates:
        return {**base, "ok": True, "sent": 0, "skipped": True, "reason": "no_coupons_due"}

    seen = set(_normalize_keys(sent_keys))
    pending: list[tuple[str, dict[str, Any], str]] = []
    duplicates = 0
    for coupon in candidates:
        key = coupon_state_key(coupon, today)
        if key in seen:
            duplicates += 1
            continue
        message = build_last_day_message(coupon, now_kst)
        if message is None:
            continue
        seen.add(key)
        pending.append((key, message, str(coupon.get("code") or "")))

    if not pending:
        return {
            **base,
            "ok": True,
            "sent": 0,
            "skipped": True,
            "reason": "already_sent",
            "duplicates": duplicates,
        }

    sa = service_account if service_account is not None else fcm_push.load_service_account()
    if not sa:
        log.info("쿠폰 마감일 푸시 skip — FCM_SERVICE_ACCOUNT_JSON 미설정 (오늘 마감 %d건)", len(pending))
        return {**base, "ok": True, "sent": 0, "skipped": True, "reason": "not_configured"}

    project_id = fcm_push.project_id_for(sa)
    if not project_id:
        return {**base, "ok": True, "sent": 0, "skipped": True, "reason": "no_project_id"}

    try:
        token = (token_provider or fcm_push.fetch_access_token)(sa)
    except Exception as exc:
        log.warning("쿠폰 마감일 푸시 FCM 액세스 토큰 발급 실패: %s", exc)
        return {**base, "ok": False, "sent": 0, "reason": "token_failed", "error": f"token: {exc}"}

    send_fn = sender or fcm_push.send_fcm_message
    sent_keys_out: list[str] = []
    sent_codes: list[str] = []
    topics: list[str] = []
    errors: list[str] = []
    for key, message, code in pending:
        try:
            send_fn(project_id, token, message)
            sent_keys_out.append(key)
            sent_codes.append(code)
            topics.append(message["topic"])
        except Exception as exc:
            errors.append(f"{code}: {exc}")
            log.warning("쿠폰 마감일 푸시 실패 %s (%s): %s", code, message["topic"], exc)

    if sent_keys_out and on_sent:
        try:
            on_sent(sent_keys_out)
        except Exception as exc:
            log.warning("쿠폰 마감일 푸시 state 저장 실패: %s", exc)

    log.info(
        "쿠폰 마감일 푸시: sent=%d failed=%d duplicate=%d topics=%s",
        len(sent_keys_out),
        len(errors),
        duplicates,
        sorted(set(topics)),
    )
    return {
        **base,
        "ok": len(errors) == 0,
        "sent": len(sent_keys_out),
        "sentCodes": sent_codes,
        "topics": sorted(set(topics)),
        "duplicates": duplicates,
        "failed": len(errors),
        "skipped": False,
        "errors": errors[:5],
    }


def notify_last_day_coupons_for_export(
    export_path: Path | str,
    *,
    now: datetime | str | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """정적 JSON(GitHub Actions) 경로 — public/coupons.json 과 문서 내 state 사용."""
    coupons_path = Path(export_path) / "coupons.json"
    doc = _read_json(coupons_path)
    coupons = doc.get("coupons") if isinstance(doc.get("coupons"), list) else []
    sent_keys = load_export_state(coupons_path)
    try:
        return notify_last_day_coupons(
            coupons,
            now=now,
            sent_keys=sent_keys,
            on_sent=lambda keys: save_export_state(coupons_path, keys),
            **kwargs,
        )
    except Exception as exc:  # 푸시 실패가 수집/배포를 막지 않도록
        log.warning("쿠폰 마감일 푸시 처리 중 오류: %s", exc)
        return {"ok": False, "sent": 0, "error": str(exc)}
