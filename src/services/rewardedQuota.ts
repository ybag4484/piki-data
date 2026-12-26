import AsyncStorage from '@react-native-async-storage/async-storage';

import { todayYmd } from '../utils';

/**
 * 보상형 광고(쿨타임 초기화) 하루 사용 한도 — 질문 3회 / 답변 3회 (각각)
 * - 날짜(YYYY-MM-DD, 기기 로컬 기준)가 바뀌면 자동으로 0으로 리셋됩니다.
 * - 게임 등록 슬롯(5개 무료 → 6번째부터 광고 1회)은 이 카운터와 별개입니다.
 */

export type CooldownResetKind = 'question' | 'answer';

export const DAILY_RESET_LIMIT: Record<CooldownResetKind, number> = {
  question: 3,
  answer: 3,
};

/**
 * 무료로 바로 추가할 수 있는 게임 슬롯 수
 * - 5개까지는 광고 없이 바로 추가
 * - 6번째부터는 게임 1개를 추가할 때마다 보상형 광고 1회 시청 후 추가
 */
export const FREE_GAME_SLOTS = 5;

export const RESET_QUOTA_KEY = '@piki_ssalmeok/rewarded-reset-quota/v1';

export interface ResetQuotaState {
  /** YYYY-MM-DD (기기 로컬 날짜) */
  date: string;
  question: number;
  answer: number;
}

export function emptyQuota(date: string = todayYmd()): ResetQuotaState {
  return { date, question: 0, answer: 0 };
}

export function normalizeQuota(raw: unknown, today: string = todayYmd()): ResetQuotaState {
  if (!raw || typeof raw !== 'object') return emptyQuota(today);
  const src = raw as Partial<ResetQuotaState>;
  if (src.date !== today) return emptyQuota(today);
  return {
    date: today,
    question: Math.max(0, Math.min(DAILY_RESET_LIMIT.question, Number(src.question ?? 0) || 0)),
    answer: Math.max(0, Math.min(DAILY_RESET_LIMIT.answer, Number(src.answer ?? 0) || 0)),
  };
}

export async function loadResetQuota(): Promise<ResetQuotaState> {
  try {
    const raw = await AsyncStorage.getItem(RESET_QUOTA_KEY);
    if (!raw) return emptyQuota();
    return normalizeQuota(JSON.parse(raw));
  } catch {
    return emptyQuota();
  }
}

export async function saveResetQuota(state: ResetQuotaState): Promise<void> {
  try {
    await AsyncStorage.setItem(RESET_QUOTA_KEY, JSON.stringify(state));
  } catch {
    // 저장 실패는 치명적이지 않음
  }
}

/** 남은 횟수 (0~3) — 날짜가 바뀌면 자동으로 3으로 리셋된 것으로 계산 */
export function remainingResets(state: ResetQuotaState, kind: CooldownResetKind): number {
  const used = normalizeQuota(state, todayYmd())[kind];
  return Math.max(0, DAILY_RESET_LIMIT[kind] - used);
}

/** 사용 횟수 (0~3) — 날짜가 바뀌면 0 */
export function usedResets(state: ResetQuotaState, kind: CooldownResetKind): number {
  return normalizeQuota(state, todayYmd())[kind];
}

/**
 * 보상 지급 후 호출 — 오늘 한도가 남아 있으면 1회 차감하고 새 상태를 돌려줍니다.
 * 한도를 초과하면 null (차감하지 않음).
 */
export async function consumeResetQuota(
  kind: CooldownResetKind,
): Promise<{ state: ResetQuotaState; used: number; remaining: number } | null> {
  const today = todayYmd();
  const current = normalizeQuota(await loadResetQuota(), today);
  if (remainingResets(current, kind) <= 0) return null;
  const next: ResetQuotaState = { ...current, [kind]: current[kind] + 1 };
  await saveResetQuota(next);
  return {
    state: next,
    used: next[kind],
    remaining: remainingResets(next, kind),
  };
}
