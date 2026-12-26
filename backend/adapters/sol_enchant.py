"""SOL:enchant (솔인챈트) — 넷마블 공식 포럼 어댑터 (호환 모듈).

실제 설정은 games_registry.json (`sol-enchant`) → `adapters/netmarble_forum.py`.
- 공지사항: https://forum.netmarble.com/sol/list/2
- 업데이트 안내: https://forum.netmarble.com/sol/list/3
- 진행중인 이벤트: https://forum.netmarble.com/sol/list/8
"""
from .registry import build_adapter, get_game

SOL_ADAPTER = build_adapter(get_game("sol-enchant"))
