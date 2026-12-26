#!/usr/bin/env python3
"""0원 FCM HTTP v1 토픽 푸시 발송 (경량 모듈)

- `FCM_SERVICE_ACCOUNT_JSON` 환경변수가 없으면 아무것도 보내지 않고 안전하게 skip 합니다. (0원 · 무에러)
- 값이 있을 때만 Firebase 서비스 계정 JSON 으로 OAuth2 액세스 토큰(RS256 JWT)을 만들어
  FCM HTTP v1 API 로 `piki_{gameId}_{kind}` 토픽에 푸시를 발송합니다.
- 토픽 이름 규칙은 앱(`src/services/push.ts`)과 동일합니다.
    바로템 ID 숫자 → `bt-{barotemId}`  (예: `piki_bt-3967_maint`)
    그 외            → 소문자 영숫자 slug, 비면 djb2 해시 `g{8hex}`
- 같은 알림(id)은 두 번 보내지 않습니다. (프로세스 내 + 캐시 파일)

환경변수:
  FCM_SERVICE_ACCOUNT_JSON  서비스 계정 JSON 문자열 또는 JSON 파일 경로 (없으면 skip)
  FCM_PROJECT_ID            (선택) 프로젝트 ID — 없으면 서비스 계정의 project_id 사용
  FCM_SENT_CACHE_PATH       (선택) 중복 발송 방지 캐시 파일 경로 (기본 .fcm_sent_cache.json)
  PUSH_ENABLED=0            발송 비활성화
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Any, Callable, Iterable

FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
FCM_TOKEN_URI = "https://oauth2.googleapis.com/token"
FCM_SEND_URL = "https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"
ANDROID_CHANNEL_ID = "alerts"
KIND_LABEL = {"maint": "점검", "live": "라이브", "coupon": "쿠폰"}
VALID_KINDS = tuple(KIND_LABEL.keys())
TOPIC_PREFIX = "piki_"
MAX_SENT_CACHE = 500
DEFAULT_SENT_CACHE = ".fcm_sent_cache.json"

log = logging.getLogger("piki.fcm_push")


# ---------------------------------------------------------------------------
# 토픽 이름 (앱 src/services/push.ts 와 동일 규칙)
# ---------------------------------------------------------------------------
def djb2_hex(text: str) -> str:
    """문자열 → 결정론적 8자리 hex (TS djb2Hex 와 동일)"""
    h = 5381
    for ch in text:
        h = ((h << 5) + h + ord(ch)) & 0xFFFFFFFF
    return f"{h:08x}"[:8]


def _sanitize_segment(value: str) -> str:
    return re.sub(r"[^a-z0-9_-]", "", (value or "").lower())


def game_topic_slug(
    barotem_id: Any = None,
    game_id: Any = None,
    name: Any = None,
) -> str:
    """게임 토픽 slug — 바로템 ID(숫자)가 있으면 `bt-{barotemId}`"""
    bid = str(barotem_id or "").strip()
    if bid.isdigit():
        return f"bt-{bid}"
    from_id = _sanitize_segment(str(game_id or ""))
    if from_id:
        return from_id[:40]
    from_name = _sanitize_segment(str(name or ""))
    if from_name:
        return from_name[:40]
    return f"g{djb2_hex(str(game_id or name or 'game'))}"


def topic_for_alert(alert: dict[str, Any]) -> str | None:
    """알림 dict → FCM 토픽 이름. 알림 종류가 점검/라이브/쿠폰이 아니면 None"""
    kind = str(alert.get("kind") or "").strip().lower()
    if kind not in VALID_KINDS:
        return None
    slug = game_topic_slug(
        barotem_id=alert.get("barotemId"),
        game_id=alert.get("gameId"),
        name=alert.get("game"),
    )
    return f"{TOPIC_PREFIX}{slug}_{kind}"


# ---------------------------------------------------------------------------
# 설정 · 인증
# ---------------------------------------------------------------------------
def push_enabled() -> bool:
    return os.getenv("PUSH_ENABLED", "1").strip().lower() not in {"0", "false", "no", "off"}


def load_service_account(env_value: str | None = None) -> dict[str, Any] | None:
    """FCM_SERVICE_ACCOUNT_JSON → 서비스 계정 dict (JSON 문자열 또는 파일 경로). 없으면 None"""
    raw = env_value if env_value is not None else os.getenv("FCM_SERVICE_ACCOUNT_JSON", "")
    raw = (raw or "").strip()
    if not raw:
        return None
    try:
        if raw.startswith("{"):
            data = json.loads(raw)
        else:
            path = Path(raw)
            if not path.is_file():
                log.warning("FCM_SERVICE_ACCOUNT_JSON 파일을 찾지 못했습니다: %s", raw[:60])
                return None
            data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not data.get("client_email") or not data.get("private_key"):
            log.warning("FCM 서비스 계정 JSON 형식이 올바르지 않습니다.")
            return None
        return data
    except Exception as exc:  # 형식 오류는 앱/스크래퍼를 죽이지 않음
        log.warning("FCM 서비스 계정 JSON 을 읽지 못했습니다: %s", exc)
        return None


def project_id_for(service_account: dict[str, Any]) -> str:
    return (
        os.getenv("FCM_PROJECT_ID", "").strip()
        or str(service_account.get("project_id") or "").strip()
    )


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def build_jwt(
    service_account: dict[str, Any],
    now: int | None = None,
    exp_seconds: int = 3600,
    scope: str = FCM_SCOPE,
) -> str:
    """서비스 계정으로 OAuth2 JWT(RS256) 생성 (cryptography 필요)"""
    try:
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding
    except Exception as exc:  # pragma: no cover - 의존성 없음
        raise RuntimeError("cryptography 패키지가 필요합니다 (requirements.txt)") from exc

    iat = int(now if now is not None else time.time())
    header = {"alg": "RS256", "typ": "JWT"}
    claims = {
        "iss": service_account["client_email"],
        "scope": scope,
        "aud": service_account.get("token_uri") or FCM_TOKEN_URI,
        "iat": iat,
        "exp": iat + exp_seconds,
    }
    signing_input = (
        _b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
        + "."
        + _b64url(json.dumps(claims, separators=(",", ":")).encode("utf-8"))
    ).encode("ascii")

    private_key = serialization.load_pem_private_key(
        str(service_account["private_key"]).encode("utf-8"), password=None
    )
    signature = private_key.sign(signing_input, padding.PKCS1v15(), hashes.SHA256())
    return signing_input.decode("ascii") + "." + _b64url(signature)


def fetch_access_token(service_account: dict[str, Any], timeout: float = 10.0) -> str:
    """JWT → OAuth2 액세스 토큰 교환"""
    import httpx

    assertion = build_jwt(service_account)
    token_uri = service_account.get("token_uri") or FCM_TOKEN_URI
    res = httpx.post(
        token_uri,
        data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": assertion,
        },
        timeout=timeout,
    )
    res.raise_for_status()
    token = (res.json() or {}).get("access_token")
    if not token:
        raise RuntimeError("FCM 액세스 토큰을 받지 못했습니다")
    return str(token)


# ---------------------------------------------------------------------------
# 메시지 구성 · 발송
# ---------------------------------------------------------------------------
def build_topic_message(alert: dict[str, Any]) -> dict[str, Any] | None:
    """알림 dict → FCM HTTP v1 `message` 객체 (토픽 메시지)"""
    topic = topic_for_alert(alert)
    if not topic:
        return None
    kind = str(alert.get("kind") or "").strip().lower()
    label = KIND_LABEL.get(kind, "소식")
    game = str(alert.get("game") or "게임").strip()
    status = str(alert.get("status") or "새 소식").strip()
    title = str(alert.get("title") or "").strip() or "새 소식"
    alert_id = str(alert.get("id") or "")

    notification_title = f"[{label}] {game}"[:80]
    detail_suffix = f" · {status}" if status else ""
    notification_body = f"{title}{detail_suffix}"[:180]

    data: dict[str, str] = {
        "alertId": alert_id,
        "kind": kind,
        "game": game,
        "topic": topic,
        "status": status,
    }
    if alert.get("barotemId"):
        data["barotemId"] = str(alert["barotemId"])
    if alert.get("url"):
        data["url"] = str(alert["url"])
    if alert.get("timestamp"):
        data["timestamp"] = str(alert["timestamp"])

    return {
        "topic": topic,
        "notification": {"title": notification_title, "body": notification_body},
        "data": data,
        "android": {
            "priority": "high",
            "notification": {
                "channel_id": ANDROID_CHANNEL_ID,
                "sound": "default",
                "click_action": "com.piki.ssalmeok.OPEN_ALERT",
            },
        },
    }


def send_fcm_message(
    project_id: str,
    access_token: str,
    message: dict[str, Any],
    timeout: float = 10.0,
) -> dict[str, Any]:
    """FCM HTTP v1 messages:send 호출 (실패 시 예외)"""
    import httpx

    url = FCM_SEND_URL.format(project_id=project_id)
    res = httpx.post(
        url,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=utf-8",
        },
        json={"message": message},
        timeout=timeout,
    )
    res.raise_for_status()
    try:
        return res.json()
    except Exception:
        return {}


# ---------------------------------------------------------------------------
# 중복 발송 방지 캐시
# ---------------------------------------------------------------------------
def _default_cache_path() -> Path:
    return Path(os.getenv("FCM_SENT_CACHE_PATH", DEFAULT_SENT_CACHE))


def load_sent_cache(path: Path | str | None = None) -> list[str]:
    cache_path = Path(path) if path else _default_cache_path()
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return [str(x) for x in data]
        if isinstance(data, dict) and isinstance(data.get("sent"), list):
            return [str(x) for x in data["sent"]]
    except Exception:
        pass
    return []


def save_sent_cache(ids: Iterable[str], path: Path | str | None = None) -> None:
    cache_path = Path(path) if path else _default_cache_path()
    merged: list[str] = []
    seen: set[str] = set()
    for item in [*load_sent_cache(cache_path), *ids]:
        if item and item not in seen:
            seen.add(item)
            merged.append(item)
    merged = merged[-MAX_SENT_CACHE:]
    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps(merged, ensure_ascii=False), encoding="utf-8")
    except Exception as exc:  # 캐시 저장 실패는 발송 결과에 영향 없음
        log.warning("FCM 발송 캐시를 저장하지 못했습니다: %s", exc)


# ---------------------------------------------------------------------------
# 진입점
# ---------------------------------------------------------------------------
def notify_new_alerts_topics(
    new_alerts: Iterable[dict[str, Any]],
    *,
    service_account: dict[str, Any] | None = None,
    token_provider: Callable[[dict[str, Any]], str] | None = None,
    sender: Callable[[str, str, dict[str, Any]], Any] | None = None,
    cache_path: Path | str | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """새 알림 목록을 `piki_{gameId}_{kind}` 토픽으로 발송.

    - 서비스 계정이 없으면 `{"ok": True, "sent": 0, "skipped": True, "reason": "not_configured"}` 반환.
    - 같은 알림 id 는 캐시로 중복 발송하지 않습니다.
    """
    alerts = [a for a in new_alerts if isinstance(a, dict)]
    if not force and not push_enabled():
        return {"ok": True, "sent": 0, "skipped": True, "reason": "push_disabled"}

    sa = service_account if service_account is not None else load_service_account()
    if not sa:
        return {"ok": True, "sent": 0, "skipped": True, "reason": "not_configured"}

    project_id = project_id_for(sa)
    if not project_id:
        return {"ok": True, "sent": 0, "skipped": True, "reason": "no_project_id"}

    sent_cache = set(load_sent_cache(cache_path))
    pending: list[tuple[str, dict[str, Any]]] = []
    skipped_duplicate = 0
    skipped_invalid = 0
    batch_seen: set[str] = set()
    for alert in alerts:
        alert_id = str(alert.get("id") or "")
        message = build_topic_message(alert)
        if message is None:
            skipped_invalid += 1
            continue
        key = alert_id or f"{message['topic']}|{alert.get('title', '')}|{alert.get('timestamp', '')}"
        if key in sent_cache or key in batch_seen:
            skipped_duplicate += 1
            continue
        batch_seen.add(key)
        pending.append((key, message))

    if not pending:
        return {
            "ok": True,
            "sent": 0,
            "skipped": True,
            "reason": "no_new_topics",
            "duplicates": skipped_duplicate,
            "invalid": skipped_invalid,
        }

    try:
        token = (token_provider or fetch_access_token)(sa)
    except Exception as exc:
        log.warning("FCM 액세스 토큰 발급 실패: %s", exc)
        return {"ok": False, "sent": 0, "error": f"token: {exc}", "reason": "token_failed"}

    send_fn = sender or send_fcm_message
    sent_keys: list[str] = []
    topics: list[str] = []
    errors: list[str] = []
    for key, message in pending:
        try:
            send_fn(project_id, token, message)
            sent_keys.append(key)
            topics.append(message["topic"])
        except Exception as exc:
            errors.append(f"{message['topic']}: {exc}")
            log.warning("FCM 발송 실패 %s: %s", message["topic"], exc)

    if sent_keys:
        save_sent_cache(sent_keys, cache_path)

    return {
        "ok": len(errors) == 0,
        "sent": len(sent_keys),
        "failed": len(errors),
        "topics": sorted(set(topics)),
        "duplicates": skipped_duplicate,
        "invalid": skipped_invalid,
        "skipped": False,
        "errors": errors[:5],
    }


def main() -> int:
    """설정 상태 확인용: python fcm_push.py --status"""
    import argparse

    parser = argparse.ArgumentParser(description="FCM HTTP v1 토픽 푸시 상태 확인")
    parser.add_argument("--status", action="store_true", help="설정 여부만 출력")
    parser.add_argument("--topic", default=None, help="예시 알림의 토픽 이름 계산 (예: barotemId=3967&kind=maint)")
    args = parser.parse_args()

    if args.topic:
        bid, _, kind = args.topic.partition("&")
        bid = bid.replace("barotemId=", "")
        kind = kind.replace("kind=", "") or "maint"
        print(topic_for_alert({"barotemId": bid, "kind": kind, "game": "예시"}))
        return 0

    sa = load_service_account()
    print(
        json.dumps(
            {
                "configured": sa is not None,
                "project_id": project_id_for(sa) if sa else None,
                "push_enabled": push_enabled(),
                "reason_if_skipped": None if sa else "not_configured",
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
