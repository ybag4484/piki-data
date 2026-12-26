"""로드나인 — STOVE 공식 게시판 어댑터 (호환 모듈).

실제 설정은 games_registry.json (`roadnine`) → `adapters/stove.py`.
- 공지:   https://page.onstove.com/l9/global/list/128074
- 이벤트: https://page.onstove.com/l9/global/list/128075
"""
from .registry import build_adapter, get_game

ROADNINE_ADAPTER = build_adapter(get_game("roadnine"))
