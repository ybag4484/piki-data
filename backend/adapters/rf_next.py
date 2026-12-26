"""RF온라인 넥스트 — 넷마블 공식 포럼 어댑터 (호환 모듈).

실제 설정은 games_registry.json (`rf-next`) → `adapters/netmarble_forum.py`.
- 공식 포럼: https://forum.netmarble.com/rfonlinenext
"""
from .registry import build_adapter, get_game

RF_NEXT_ADAPTER = build_adapter(get_game("rf-next"))
