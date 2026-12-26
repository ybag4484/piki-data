/**
 * 쌀먹비서 피키 — 공통 타입 정의
 */

export type AlertKind = 'maint' | 'live' | 'coupon';
export type PushKind = 'maint' | 'live' | 'coupon';
export type AlertTone = 'green' | 'amber' | 'red' | 'neutral';
export type AlertFilter = 'all' | AlertKind;
export type TabKey = 'board' | 'games' | 'coupons' | 'community';

/** 설정 모달 — 푸시 알림 · 방해금지 시간 */
export interface PushSettings {
  /** 푸시 알림 전체 ON/OFF */
  pushEnabled: boolean;
  /** 종류별 푸시 ON/OFF (점검 · 라이브 · 쿠폰) */
  kinds: Record<PushKind, boolean>;
  /** 방해금지(조용한) 시간 ON/OFF */
  quietEnabled: boolean;
  /** HH:MM (24시간제) */
  quietStart: string;
  /** HH:MM (24시간제) */
  quietEnd: string;
}

/** 알림판 한 줄 (점검 · 라이브 방송 · 쿠폰 소식) */
export interface AlertItem {
  id: string;
  game: string;
  /** 바로템 게임 ID (있으면) */
  barotemId?: string;
  kind: AlertKind;
  /** 완료 · 예정 · 진행 중 · 연장 · 새 소식 등 */
  status: string;
  tone: AlertTone;
  title: string;
  detail: string;
  /** 화면 표시용 시간 문자열 (예: "12/23 09:00") */
  time: string;
  /** 정렬용 ISO 8601 타임스탬프 */
  timestamp?: string;
  /** 공식 공지 원문 링크 */
  url?: string;
  /** 라이브 방송 등 확장 가능한 핵심 요약 (bullet 목록 또는 한 문단). 비어 있으면 요약 버튼 숨김 */
  summary?: string[] | string;
  /** 요약 출처: gemini(AI 요약) · curated(수동 큐레이션) · rules(규칙 정제) */
  summarySource?: 'gemini' | 'curated' | 'rules';
  source?: 'seed' | 'remote' | 'manual';
}

/** 다가오는 일정 메모 */
export interface ScheduleItem {
  id: string;
  game: string;
  barotemId?: string;
  kind: AlertKind;
  status: string;
  tone: AlertTone;
  title: string;
  detail: string;
  time: string;
  /** ISO 8601 (정렬 · 지난 일정 표시용) */
  at?: string;
  url?: string;
}

/** 사용자가 추가해 알림을 켜 둔 게임 */
export interface GameConfig {
  id: string;
  barotemId?: string;
  name: string;
  source?: string;
  maint: boolean;
  live: boolean;
  coupon: boolean;
  /** YYYY-MM-DD */
  addedAt: string;
}

/** 쿠폰함 항목 */
export interface CouponItem {
  id: string;
  game: string;
  code: string;
  /** 보상 · 서버 구분 · 만료일 메모 */
  reward?: string;
  /** ISO 8601 만료 시각 (없으면 상시/무기한) */
  expiresAt?: string;
  used: boolean;
  createdAt: string;
  source?: 'seed' | 'remote' | 'manual';
}

/** 자동 수집 지원 게임 디렉터리 (backend/games_registry.json 의 live/partial 게임에서 생성) */
export interface SupportedGame {
  /** 바로템 게임 ID */
  id: string;
  name: string;
  group: string;
  status: 'live' | 'partial';
  platform?: string | null;
  note?: string;
}

export interface SupportedGamesData {
  fetchedAt: string;
  source?: string;
  games: SupportedGame[];
}

/** 서버(또는 GitHub Pages 정적 JSON)에서 내려오는 묶음 응답 */
export interface RemoteBundle {
  generatedAt?: string;
  alerts?: AlertItem[];
  coupons?: CouponItem[];
  schedules?: ScheduleItem[];
}

export interface PushRegistrationResult {
  ok: boolean;
  token: string | null;
  message: string;
}
