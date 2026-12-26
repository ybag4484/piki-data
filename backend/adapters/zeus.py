"""제우스:오만의 신 — 컴투스 공식 게시판 어댑터 (호환 모듈).

실제 설정은 games_registry.json (`zeus`) → `adapters/com2us.py` (ZeusAdapter).
- 공지:     https://zeus.com2us.com/news/notice  (API boardId=1)
- 업데이트: https://zeus.com2us.com/news/update  (API boardId=14)
"""
from .registry import build_adapter, get_game

ZEUS_ADAPTER = build_adapter(get_game("zeus"))
