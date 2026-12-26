import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PushKind, PushSettings } from '../types';

/**
 * 앱 설정 (푸시 알림 ON/OFF · 종류별 ON/OFF · 방해금지 시간)
 * - AsyncStorage 에 JSON 으로 저장하고, 읽기/쓰기 실패 시 기본값으로 안전하게 동작합니다.
 */

export const SETTINGS_KEY = '@piki_ssalmeok/settings/v1';
export const DEFAULT_QUIET_START = '01:00';
export const DEFAULT_QUIET_END = '08:00';
export const PUSH_KINDS: PushKind[] = ['maint', 'live', 'coupon'];
export const PUSH_KIND_LABEL: Record<PushKind, string> = {
  maint: '점검',
  live: '라이브',
  coupon: '쿠폰',
};

export const DEFAULT_PUSH_SETTINGS: PushSettings = {
  pushEnabled: true,
  kinds: { maint: true, live: true, coupon: true },
  quietEnabled: true,
  quietStart: DEFAULT_QUIET_START,
  quietEnd: DEFAULT_QUIET_END,
};

const HM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function normalizeHm(value: unknown, fallback: string): string {
  return typeof value === 'string' && HM_PATTERN.test(value) ? value : fallback;
}

export function normalizePushSettings(raw: unknown): PushSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<PushSettings>;
  const kinds = (src.kinds && typeof src.kinds === 'object' ? src.kinds : {}) as Partial<
    Record<PushKind, boolean>
  >;
  return {
    pushEnabled: src.pushEnabled !== false,
    kinds: {
      maint: kinds.maint !== false,
      live: kinds.live !== false,
      coupon: kinds.coupon !== false,
    },
    quietEnabled: src.quietEnabled !== false,
    quietStart: normalizeHm(src.quietStart, DEFAULT_QUIET_START),
    quietEnd: normalizeHm(src.quietEnd, DEFAULT_QUIET_END),
  };
}

export async function loadPushSettings(): Promise<PushSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_PUSH_SETTINGS, kinds: { ...DEFAULT_PUSH_SETTINGS.kinds } };
    return normalizePushSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PUSH_SETTINGS, kinds: { ...DEFAULT_PUSH_SETTINGS.kinds } };
  }
}

export async function savePushSettings(settings: PushSettings): Promise<void> {
  try {
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizePushSettings(settings)));
  } catch {
    // 저장 실패는 치명적이지 않음 — 화면 상태는 유지
  }
}

/** "HH:MM" → 자정부터의 분 (0~1439). 형식이 잘못되면 null */
export function parseHm(hm: string): number | null {
  const m = HM_PATTERN.exec(hm);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 분(0~1439) → "HH:MM" */
export function formatHm(totalMinutes: number): string {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** HH:MM 을 지정한 분만큼 이동 (자정 넘어가면 한 바퀴) */
export function shiftHm(hm: string, deltaMinutes: number): string {
  const base = parseHm(hm) ?? 0;
  return formatHm(base + deltaMinutes);
}

/**
 * 지금 시각이 방해금지 시간 안인지 판정
 * - 01:00 ~ 08:00 처럼 같은 날 구간, 23:00 ~ 07:00 처럼 자정을 넘는 구간 모두 지원
 * - 시작 == 종료 이면 방해금지 없음(false)
 */
export function isQuietAt(settings: PushSettings, now: Date = new Date()): boolean {
  if (!settings.quietEnabled) return false;
  const start = parseHm(settings.quietStart);
  const end = parseHm(settings.quietEnd);
  if (start === null || end === null || start === end) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

export function describeQuiet(settings: PushSettings): string {
  if (!settings.quietEnabled) return '방해금지 시간 꺼짐';
  return `${settings.quietStart} ~ ${settings.quietEnd} 조용히 받기`;
}
