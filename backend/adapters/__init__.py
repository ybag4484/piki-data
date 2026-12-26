"""플랫폼별 공식 공지 어댑터 모음 (30게임 — games_registry.json 기반).

- `get_adapters(game_ids=None)` : 활성(live/partial) 게임 어댑터 목록 (원하면 id 로 필터)
- `list_games()` : 레지스트리의 30개 게임 메타데이터
- 개별 플랫폼 모듈: netmarble_forum / stove / kakaogames / plaync / com2us / html_board
- 기존 5개 스타터 모듈(sol_enchant·roadnine·rf_next·zeus·dokkaebi)은 호환용 이름을 그대로 노출합니다.
"""
from .base import (  # noqa: F401
    KST,
    ApiAdapter,
    NoticeRecord,
    ParsedAlert,
    Source,
    StarterAdapter,
    alert_id,
    classify_kind,
    classify_title,
    extract_coupon_codes,
    fetch_html,
    fetch_json,
    fetch_text,
    infer_status_and_tone,
    parse_notice_links,
)
from .registry import (  # noqa: F401
    REGISTRY_PATH,
    build_adapter,
    get_adapters,
    get_game,
    list_games,
    load_registry,
    registry_summary,
)

ALL_ADAPTERS = get_adapters()

__all__ = [
    "ALL_ADAPTERS",
    "ApiAdapter",
    "KST",
    "NoticeRecord",
    "ParsedAlert",
    "REGISTRY_PATH",
    "Source",
    "StarterAdapter",
    "alert_id",
    "build_adapter",
    "classify_kind",
    "classify_title",
    "extract_coupon_codes",
    "fetch_html",
    "fetch_json",
    "fetch_text",
    "get_adapters",
    "get_game",
    "infer_status_and_tone",
    "list_games",
    "load_registry",
    "parse_notice_links",
    "registry_summary",
]
