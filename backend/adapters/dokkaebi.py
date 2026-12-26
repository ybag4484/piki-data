"""도깨비의세계 — 카카오게임즈 공식 게시판 어댑터 (호환 모듈).

실제 설정은 games_registry.json (`dokkaebi`) → `adapters/kakaogames.py`.
- 공지:   https://bbs.kakaogames.com/ko/1329429/notice/list
- 이벤트: https://bbs.kakaogames.com/ko/1329429/event/list
"""
from .registry import build_adapter, get_game

DOKKAEB_ADAPTER = build_adapter(get_game("dokkaebi"))
