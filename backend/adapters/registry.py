"""30개 게임 레지스트리(games_registry.json) 로더 + 플랫폼 어댑터 빌더.

- games_registry.json 이 단일 설정 소스입니다 (게임명·바로템 ID·랭킹 근거·공식 URL·엔드포인트·상태).
- 같은 플랫폼(Netmarble Forum / STOVE / Kakao Games / PlayNC / Com2us Zeus / SSR HTML 게시판)에
  속한 게임은 config 만 바꿔 어댑터를 재사용합니다.
- status 가 `live` 또는 `partial` 인 게임만 실제 수집 대상으로 빌드합니다.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

from .base import ApiAdapter, fetch_json, fetch_text
from .com2us import ZeusAdapter, ZeusBoard
from .daum_cafe import DaumCafeAdapter, DaumCafeBoard
from .html_board import HtmlBoardAdapter, HtmlPage, MaplelandAdapter
from .kakaogames import KakaoGamesAdapter, KakaoNewsApiAdapter
from .netmarble_forum import ForumMenu, NetmarbleForumAdapter
from .plaync import PlayNCBoardAdapter
from .stove import StoveBoard, StoveBoardAdapter

REGISTRY_PATH = Path(__file__).resolve().parent.parent / "games_registry.json"
ACTIVE_STATUSES = ("live", "partial")


@lru_cache(maxsize=1)
def load_registry() -> dict[str, Any]:
    return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))


def list_games() -> list[dict[str, Any]]:
    return list(load_registry().get("games", []))


def get_game(game_id: str) -> dict[str, Any] | None:
    for game in list_games():
        if game.get("id") == game_id:
            return game
    return None


def build_adapter(entry: dict[str, Any], fetcher=None) -> ApiAdapter | None:
    """레지스트리 항목 → 어댑터 인스턴스 (수집 대상이 아니면 None)."""
    if entry.get("status") not in ACTIVE_STATUSES:
        return None
    platform = entry.get("platform")
    cfg = dict(entry.get("config") or {})
    common = {
        "game_id": entry["id"],
        "game_name": entry["name"],
        "barotem_id": entry.get("barotem_id"),
    }
    limit = int(cfg.pop("limit_per_source", 30))

    if platform == "netmarble_forum":
        menus = [
            ForumMenu(
                menu_seq=int(m["menu_seq"]),
                label=m.get("label", "넷마블 공식 포럼"),
                fetch_detail=bool(m.get("fetch_detail", False)),
            )
            for m in cfg.pop("menus", [])
        ]
        kwargs = {**common, **cfg, "menus": menus, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return NetmarbleForumAdapter(**kwargs)

    if platform == "stove":
        boards = [
            StoveBoard(board_seq=int(b["board_seq"]), label=b.get("label", "STOVE 공지"))
            for b in cfg.pop("boards", [])
        ]
        kwargs = {**common, **cfg, "boards": boards, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return StoveBoardAdapter(**kwargs)

    if platform == "kakaogames":
        kwargs = {**common, **cfg, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return KakaoGamesAdapter(**kwargs)

    if platform == "kakao_news_api":
        kwargs = {**common, **cfg, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return KakaoNewsApiAdapter(**kwargs)

    if platform == "plaync":
        kwargs = {**common, **cfg, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return PlayNCBoardAdapter(**kwargs)

    if platform == "com2us_zeus":
        boards = [
            ZeusBoard(board_id=int(b["board_id"]), label=b.get("label", "제우스 공식 공지"))
            for b in cfg.pop("boards", [])
        ]
        kwargs = {**common, **cfg, "boards": boards, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return ZeusAdapter(**kwargs)

    if platform == "html_board":
        pages = [
            HtmlPage(url=p["url"], label=p.get("label", entry.get("name", "공식 공지")))
            for p in cfg.pop("pages", [])
        ]
        kwargs = {**common, "pages": pages, "config": cfg, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return HtmlBoardAdapter(**kwargs)

    if platform == "mapleland_rsc":
        kwargs = {**common, **cfg, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return MaplelandAdapter(**kwargs)

    if platform == "daum_cafe":
        cafe_path = cfg.pop("cafe_path", "")
        boards = [
            DaumCafeBoard(fldid=str(b["fldid"]), label=b.get("label", "다음카페 공식 공지"))
            for b in cfg.pop("boards", [])
        ]
        kwargs = {**common, **cfg, "cafe_path": cafe_path, "boards": boards, "limit_per_source": limit}
        if fetcher is not None:
            kwargs["fetcher"] = fetcher
        return DaumCafeAdapter(**kwargs)

    raise ValueError(f"알 수 없는 플랫폼: {platform}")


def get_adapters(game_ids: Iterable[str] | None = None) -> list[ApiAdapter]:
    """활성(live/partial) 게임들의 어댑터 목록. game_ids 로 일부만 고를 수 있습니다."""
    wanted = {str(g).strip() for g in game_ids} if game_ids else None
    adapters: list[ApiAdapter] = []
    for entry in list_games():
        if wanted is not None and entry.get("id") not in wanted:
            continue
        adapter = build_adapter(entry)
        if adapter is not None:
            adapters.append(adapter)
    return adapters


def registry_summary() -> dict[str, int]:
    summary: dict[str, int] = {}
    for game in list_games():
        status = str(game.get("status") or "unknown")
        summary[status] = summary.get(status, 0) + 1
    return summary


__all__ = [
    "ACTIVE_STATUSES",
    "REGISTRY_PATH",
    "build_adapter",
    "fetch_json",
    "fetch_text",
    "get_adapters",
    "get_game",
    "list_games",
    "load_registry",
    "registry_summary",
]
