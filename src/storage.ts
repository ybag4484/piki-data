import AsyncStorage from '@react-native-async-storage/async-storage';

import { DEFAULT_GAMES, SEED_ALERTS, SEED_COUPONS, SEED_SCHEDULES } from './data/seedAlerts';
import type { AlertItem, CouponItem, GameConfig, ScheduleItem } from './types';
import { filterActiveCoupons, sortCoupons } from './utils';

/**
 * 로컬 저장소 (AsyncStorage)
 * - 게임 설정 · 쿠폰함 · 원격 알림 캐시 · 메타 정보를 각각의 키로 안전하게 저장합니다.
 * - 저장/읽기 실패 시 앱이 죽지 않도록 모두 try/catch 로 감쌉니다.
 */

const KEYS = {
  games: '@piki_ssalmeok/games/v1',
  coupons: '@piki_ssalmeok/coupons/v1',
  alertsCache: '@piki_ssalmeok/alerts-cache/v1',
  schedulesCache: '@piki_ssalmeok/schedules-cache/v1',
  meta: '@piki_ssalmeok/meta/v1',
  pushToken: '@piki_ssalmeok/push-token/v1',
} as const;

export interface StoredMeta {
  lastSyncAt?: string;
  lastRemoteGeneratedAt?: string;
  seededGamesAt?: string;
  pushRegisteredAt?: string;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 저장 실패는 치명적이지 않음 — 화면 상태는 유지
  }
}

async function removeKey(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
}

// ---------------- 내 알림 게임 ----------------

export async function loadGames(): Promise<GameConfig[]> {
  const stored = await readJson<GameConfig[]>(KEYS.games);
  if (Array.isArray(stored)) {
    return stored
      .filter(g => g && typeof g.id === 'string' && typeof g.name === 'string')
      .map(g => ({
        ...g,
        maint: Boolean(g.maint),
        live: Boolean(g.live),
        coupon: Boolean(g.coupon),
        addedAt: g.addedAt || '2026-12-26',
      }))
      .sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.name.localeCompare(b.name, 'ko'));
  }
  return DEFAULT_GAMES.map(g => ({ ...g }));
}

export async function saveGames(games: GameConfig[]): Promise<void> {
  await writeJson(KEYS.games, games);
}

// ---------------- 쿠폰함 ----------------

export async function loadCoupons(): Promise<CouponItem[]> {
  const stored = await readJson<CouponItem[]>(KEYS.coupons);
  if (Array.isArray(stored)) {
    return sortCoupons(
      filterActiveCoupons(
        stored
          .filter(c => c && typeof c.id === 'string' && typeof c.code === 'string')
          .map(c => ({ ...c, used: Boolean(c.used) })),
      ),
    );
  }
  return sortCoupons(filterActiveCoupons(SEED_COUPONS.map(c => ({ ...c }))));
}

export async function saveCoupons(coupons: CouponItem[]): Promise<void> {
  await writeJson(KEYS.coupons, coupons);
}

// ---------------- 원격 알림 / 일정 캐시 ----------------

export async function loadCachedAlerts(): Promise<AlertItem[] | null> {
  const stored = await readJson<AlertItem[]>(KEYS.alertsCache);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  return null;
}

export async function saveCachedAlerts(alerts: AlertItem[]): Promise<void> {
  await writeJson(KEYS.alertsCache, alerts);
}

export async function loadCachedSchedules(): Promise<ScheduleItem[] | null> {
  const stored = await readJson<ScheduleItem[]>(KEYS.schedulesCache);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  return null;
}

export async function saveCachedSchedules(schedules: ScheduleItem[]): Promise<void> {
  await writeJson(KEYS.schedulesCache, schedules);
}

// ---------------- 메타 / 푸시 토큰 ----------------

export async function loadMeta(): Promise<StoredMeta> {
  return (await readJson<StoredMeta>(KEYS.meta)) ?? {};
}

export async function saveMeta(patch: Partial<StoredMeta>): Promise<StoredMeta> {
  const prev = await loadMeta();
  const next = { ...prev, ...patch };
  await writeJson(KEYS.meta, next);
  return next;
}

export async function loadPushToken(): Promise<string | null> {
  return await readJson<string>(KEYS.pushToken);
}

export async function savePushToken(token: string): Promise<void> {
  await writeJson(KEYS.pushToken, token);
}

export async function clearPushToken(): Promise<void> {
  await removeKey(KEYS.pushToken);
}

// ---------------- 기본값 헬퍼 ----------------

export function getSeedAlerts(): AlertItem[] {
  return SEED_ALERTS.map(a => ({ ...a }));
}

export function getSeedSchedules(): ScheduleItem[] {
  return SEED_SCHEDULES.map(s => ({ ...s }));
}

/** 원격 알림·일정 캐시만 비우기 (게임 설정 · 쿠폰함 · 설정은 유지) */
export async function clearRemoteCache(): Promise<void> {
  await removeKey(KEYS.alertsCache);
  await removeKey(KEYS.schedulesCache);
  const prev = await loadMeta();
  const next: StoredMeta = { ...prev };
  delete next.lastSyncAt;
  delete next.lastRemoteGeneratedAt;
  await writeJson(KEYS.meta, next);
}

/** 디버그/설정 초기화용 — 저장된 모든 앱 데이터 삭제 */
export async function resetAllLocalData(): Promise<void> {
  for (const key of Object.values(KEYS)) {
    await removeKey(key);
  }
}
