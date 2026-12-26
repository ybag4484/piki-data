"""푸시 알림 발송 — Expo Push API(기본 경로) + FCM HTTP v1 스텁(선택).

- 환경변수만 사용하며 비밀값을 코드·저장소에 하드코딩하지 않습니다.
- PUSH_ENABLED=0 이면 발송을 건너뜁니다.
- EXPO_PUSH_ACCESS_TOKEN: (선택) EAS 프로젝트에서 Push security 를 켠 경우에만 설정.
- FCM_PROJECT_ID / FCM_SERVICE_ACCOUNT_FILE: (선택) Expo 없이 FCM HTTP v1 로 직접 보낼 때.
"""
from __future__ import annotations

import logging
import os
from typing import Any, Iterable

log = logging.getLogger("piki.push")

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
EXPO_CHUNK_SIZE = 100
KIND_LABEL = {"maint": "점검", "live": "라이브", "coupon": "쿠폰"}


def push_enabled() -> bool:
    return os.getenv("PUSH_ENABLED", "1").strip().lower() not in {"0", "false", "no", "off"}


def is_expo_token(token: str) -> bool:
    return token.startswith("ExponentPushToken[") or token.startswith("ExpoPushToken[")


def build_messages(
    tokens: Iterable[str],
    title: str,
    body: str,
    data: dict | None = None,
    channel_id: str | None = "alerts",
) -> list[dict]:
    messages: list[dict] = []
    for token in tokens:
        if not token:
            continue
        message: dict[str, Any] = {
            "to": token,
            "title": (title or "")[:120],
            "body": (body or "")[:240],
            "sound": "default",
            "data": data or {},
        }
        if channel_id:
            # Android 알림 채널 (app.json expo-notifications defaultChannel 과 동일: "alerts")
            message["channelId"] = channel_id
        messages.append(message)
    return messages


def send_expo_push(
    tokens: Iterable[str],
    title: str,
    body: str,
    data: dict | None = None,
    timeout: float = 10.0,
) -> dict[str, Any]:
    """Expo Push API 로 알림 발송 (한 번에 최대 100개씩 묶음 전송)"""
    token_list = [t for t in tokens if t]
    if not token_list:
        return {"ok": False, "sent": 0, "reason": "no_tokens"}
    if not push_enabled():
        return {"ok": False, "sent": 0, "reason": "push_disabled"}

    try:
        import httpx
    except Exception as exc:  # pragma: no cover
        return {"ok": False, "sent": 0, "reason": f"httpx_missing: {exc}"}

    messages = build_messages(token_list, title, body, data=data)
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    access_token = os.getenv("EXPO_PUSH_ACCESS_TOKEN", "").strip()
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"

    sent = 0
    errors: list[str] = []
    try:
        with httpx.Client(timeout=timeout) as client:
            for start in range(0, len(messages), EXPO_CHUNK_SIZE):
                chunk = messages[start : start + EXPO_CHUNK_SIZE]
                resp = client.post(EXPO_PUSH_URL, json=chunk, headers=headers)
                if resp.status_code >= 400:
                    errors.append(f"HTTP {resp.status_code}: {resp.text[:200]}")
                    continue
                payload = resp.json()
                tickets = payload.get("data", []) if isinstance(payload, dict) else []
                if not tickets:
                    errors.append(f"unexpected response: {str(payload)[:160]}")
                    continue
                for ticket in tickets:
                    if isinstance(ticket, dict) and ticket.get("status") == "error":
                        errors.append(str(ticket.get("message") or ticket.get("details") or "ticket error"))
                    else:
                        sent += 1
    except Exception as exc:
        errors.append(str(exc))

    log.info("Expo push 발송: sent=%s errors=%s", sent, len(errors))
    return {"ok": sent > 0, "sent": sent, "errors": errors[:10]}


def notify_new_alerts(tokens: Iterable[str], alerts: list[dict]) -> dict[str, Any]:
    """새 알림 목록을 푸시로 발송 (최대 5건 — 나머지는 앱 알림판에서 확인)"""
    token_list = [t for t in tokens if t]
    results: list[dict] = []
    for alert in alerts[:5]:
        kind = str(alert.get("kind") or "maint")
        label = KIND_LABEL.get(kind, "소식")
        title = f"[{label}] {alert.get('game', '')} · {alert.get('title', '')}"
        body = str(alert.get("detail") or alert.get("title") or "")
        results.append(
            send_expo_push(
                token_list,
                title,
                body,
                data={
                    "alertId": alert.get("id"),
                    "kind": kind,
                    "url": alert.get("url"),
                },
            )
        )
    return {"alerts": len(alerts[:5]), "results": results}


def send_fcm_v1_stub(
    tokens: Iterable[str],
    title: str,
    body: str,
    data: dict | None = None,
) -> dict[str, Any]:
    """(스텁) Expo 를 거치지 않는 FCM HTTP v1 직접 발송 경로.

    기본 경로는 위의 Expo Push API 이고, 이 함수는 선택 확장용입니다.
    - FCM_PROJECT_ID, FCM_SERVICE_ACCOUNT_FILE 환경변수가 모두 있어야 동작합니다.
    - 비밀값(서비스 계정 JSON)은 파일 경로로만 전달하고 저장소/코드에 넣지 마세요.
    - `pip install google-auth` 가 필요합니다.
    - 실제 Firebase 프로젝트에서 발급한 **기기 FCM 토큰**(Expo 토큰 아님)에만 발송됩니다.
    """
    project_id = os.getenv("FCM_PROJECT_ID", "").strip()
    sa_file = os.getenv("FCM_SERVICE_ACCOUNT_FILE", "").strip()
    if not project_id or not sa_file:
        return {"ok": False, "sent": 0, "reason": "fcm_not_configured"}
    try:
        from google.auth.transport.requests import Request as GoogleAuthRequest
        from google.oauth2 import service_account
        import httpx
    except Exception as exc:
        return {"ok": False, "sent": 0, "reason": f"missing_dependency: {exc}"}

    try:
        creds = service_account.Credentials.from_service_account_file(
            sa_file,
            scopes=["https://www.googleapis.com/auth/firebase.messaging"],
        )
        creds.refresh(GoogleAuthRequest())
    except Exception as exc:
        return {"ok": False, "sent": 0, "reason": f"auth_failed: {exc}"}

    sent = 0
    try:
        with httpx.Client(timeout=10.0) as client:
            for token in tokens:
                if not token:
                    continue
                payload = {
                    "message": {
                        "token": token,
                        "notification": {"title": (title or "")[:120], "body": (body or "")[:240]},
                        "data": {k: str(v) for k, v in (data or {}).items() if v is not None},
                        "android": {"notification": {"channel_id": "alerts"}},
                    }
                }
                resp = client.post(
                    f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send",
                    headers={"Authorization": f"Bearer {creds.token}"},
                    json=payload,
                )
                if resp.status_code < 400:
                    sent += 1
    except Exception as exc:
        return {"ok": False, "sent": sent, "reason": str(exc)}
    return {"ok": sent > 0, "sent": sent}
