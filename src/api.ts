import type { AlertItem, AlertKind, AlertTone, CouponItem, RemoteBundle, ScheduleItem } from './types';
import { isCouponExpired } from './utils';

/**
 * 백엔드 / 정적 JSON 클라이언트
 *
 * EXPO_PUBLIC_API_URL 을 지정하지 않으면 기본값으로 무료 GitHub Pages 정적 JSON
 * (DEFAULT_API_BASE_URL)을 사용합니다. `off` / `none` / `seed` 로 지정하면
 * 원격 동기화를 끄고 내장 seed 데이터만 사용합니다.
 * 같은 주소에서 두 가지 호스팅을 모두 지원합니다:
 *   1) FastAPI 서버   : GET {base}/api/alerts, /api/coupons, /api/schedules, POST /api/devices/register
 *   2) GitHub Pages   : GET {base}/alerts.json, /coupons.json, /schedules.json  (무료 $0 경로)
 */

/** 기본 데이터 주소 — 무료 GitHub Pages 정적 JSON (공개 데이터 · 비밀값 아님) */
export const DEFAULT_API_BASE_URL = 'https://ybag4484.github.io/piki-data';

const ENV_BASE = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
const OFF_VALUES = ['off', 'none', 'seed'];

const RAW_BASE =
  ENV_BASE.length === 0
    ? DEFAULT_API_BASE_URL
    : OFF_VALUES.includes(ENV_BASE.toLowerCase())
      ? ''
      : ENV_BASE;

export const API_BASE_URL = RAW_BASE;
export const isApiConfigured = RAW_BASE.length > 0;

const TIMEOUT_MS = 12_000;

export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new ApiError(`HTTP ${res.status}`, res.status);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** API 경로 → 정적 JSON 경로 순서로 시도해서 첫 성공 응답을 돌려줌 */
async function fetchFirst<T>(paths: string[]): Promise<T | null> {
  if (!isApiConfigured) return null;
  for (const path of paths) {
    try {
      return await fetchJson<T>(`${API_BASE_URL}${path}`);
    } catch (err) {
      // 404(정적 호스팅에 /api/* 없음 등) 또는 네트워크 오류면 다음 경로 시도
      if (err instanceof ApiError && err.status === 404) continue;
      continue;
    }
  }
  return null;
}

const KINDS: AlertKind[] = ['maint', 'live', 'coupon'];
const TONES: AlertTone[] = ['green', 'amber', 'red', 'neutral'];

function normalizeKind(kind: unknown): AlertKind {
  return KINDS.includes(kind as AlertKind) ? (kind as AlertKind) : 'maint';
}

function normalizeTone(tone: unknown): AlertTone {
  return TONES.includes(tone as AlertTone) ? (tone as AlertTone) : 'neutral';
}

function normalizeAlert(raw: Partial<AlertItem>, index: number): AlertItem | null {
  if (!raw || typeof raw.title !== 'string' || !raw.title.trim()) return null;
  return {
    id: String(raw.id ?? `remote-alert-${index}`),
    game: String(raw.game ?? ''),
    barotemId: raw.barotemId ? String(raw.barotemId) : undefined,
    kind: normalizeKind(raw.kind),
    status: String(raw.status ?? '새 소식'),
    tone: normalizeTone(raw.tone),
    title: raw.title.trim(),
    detail: String(raw.detail ?? ''),
    time: String(raw.time ?? ''),
    timestamp: raw.timestamp ? String(raw.timestamp) : undefined,
    url: raw.url ? String(raw.url) : undefined,
    summary: (() => {
      if (Array.isArray(raw.summary)) {
        const lines = raw.summary.map(s => String(s).trim()).filter(s => s.length > 0);
        return lines.length > 0 ? lines : undefined;
      }
      return typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : undefined;
    })(),
    summarySource:
      raw.summarySource === 'gemini' || raw.summarySource === 'curated' || raw.summarySource === 'rules'
        ? raw.summarySource
        : undefined,
    source: 'remote',
  };
}

function normalizeSchedule(raw: Partial<ScheduleItem>, index: number): ScheduleItem | null {
  if (!raw || typeof raw.title !== 'string' || !raw.title.trim()) return null;
  return {
    id: String(raw.id ?? `remote-schedule-${index}`),
    game: String(raw.game ?? ''),
    barotemId: raw.barotemId ? String(raw.barotemId) : undefined,
    kind: normalizeKind(raw.kind),
    status: String(raw.status ?? '예정'),
    tone: normalizeTone(raw.tone),
    title: raw.title.trim(),
    detail: String(raw.detail ?? ''),
    time: String(raw.time ?? ''),
    at: raw.at ? String(raw.at) : undefined,
    url: raw.url ? String(raw.url) : undefined,
  };
}

function normalizeCoupon(raw: Partial<CouponItem>, index: number): CouponItem | null {
  if (!raw || typeof raw.code !== 'string' || !raw.code.trim()) return null;
  const code = raw.code.trim();
  return {
    id: String(raw.id ?? `remote-coupon-${code}-${index}`),
    game: String(raw.game ?? '기타 게임'),
    code,
    reward: raw.reward ? String(raw.reward) : undefined,
    expiresAt: raw.expiresAt ? String(raw.expiresAt) : undefined,
    used: Boolean(raw.used),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    source: 'remote',
  };
}

type AlertsResponse = { alerts?: Partial<AlertItem>[]; generatedAt?: string } | Partial<AlertItem>[];
type CouponsResponse = { coupons?: Partial<CouponItem>[]; generatedAt?: string } | Partial<CouponItem>[];
type SchedulesResponse =
  | { schedules?: Partial<ScheduleItem>[]; generatedAt?: string }
  | Partial<ScheduleItem>[];

function arrayFrom<T>(res: { alerts?: T[] } | { coupons?: T[] } | { schedules?: T[] } | T[] | null, key: string): T[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  const candidate = (res as Record<string, unknown>)[key];
  return Array.isArray(candidate) ? (candidate as T[]) : [];
}

export async function fetchRemoteAlerts(): Promise<{ alerts: AlertItem[]; generatedAt?: string } | null> {
  const res = await fetchFirst<AlertsResponse>(['/api/alerts', '/alerts.json']);
  if (!res) return null;
  const alerts = arrayFrom<Partial<AlertItem>>(res, 'alerts')
    .map(normalizeAlert)
    .filter((a): a is AlertItem => a !== null);
  const generatedAt = !Array.isArray(res) ? res.generatedAt : undefined;
  return { alerts, generatedAt };
}

export async function fetchRemoteCoupons(): Promise<{ coupons: CouponItem[]; generatedAt?: string } | null> {
  const res = await fetchFirst<CouponsResponse>(['/api/coupons', '/coupons.json']);
  if (!res) return null;
  const coupons = arrayFrom<Partial<CouponItem>>(res, 'coupons')
    .map(normalizeCoupon)
    .filter((c): c is CouponItem => c !== null)
    .filter(c => !isCouponExpired(c));
  const generatedAt = !Array.isArray(res) ? res.generatedAt : undefined;
  return { coupons, generatedAt };
}

export async function fetchRemoteSchedules(): Promise<{ schedules: ScheduleItem[]; generatedAt?: string } | null> {
  const res = await fetchFirst<SchedulesResponse>(['/api/schedules', '/schedules.json']);
  if (!res) return null;
  const schedules = arrayFrom<Partial<ScheduleItem>>(res, 'schedules')
    .map(normalizeSchedule)
    .filter((s): s is ScheduleItem => s !== null);
  const generatedAt = !Array.isArray(res) ? res.generatedAt : undefined;
  return { schedules, generatedAt };
}

/** 알림·쿠폰·일정을 한 번에 가져옴 — 모두 실패하면 null */
export async function fetchRemoteBundle(): Promise<RemoteBundle | null> {
  if (!isApiConfigured) return null;
  const [alertsRes, couponsRes, schedulesRes] = await Promise.all([
    fetchRemoteAlerts().catch(() => null),
    fetchRemoteCoupons().catch(() => null),
    fetchRemoteSchedules().catch(() => null),
  ]);
  if (!alertsRes && !couponsRes && !schedulesRes) return null;

  const bundle: RemoteBundle = {
    generatedAt: alertsRes?.generatedAt ?? couponsRes?.generatedAt ?? schedulesRes?.generatedAt,
  };
  if (alertsRes) bundle.alerts = alertsRes.alerts;
  if (couponsRes) bundle.coupons = couponsRes.coupons;
  if (schedulesRes) bundle.schedules = schedulesRes.schedules;
  return bundle;
}

export interface DeviceRegistrationPayload {
  token: string;
  platform: 'android' | 'ios';
  appVersion?: string;
  games?: Array<{
    id: string;
    name: string;
    barotemId?: string;
    maint: boolean;
    live: boolean;
    coupon: boolean;
  }>;
}

/** 푸시 토큰 + 알림 게임 설정을 백엔드에 등록 — 성공 시 true */
export async function registerDevice(payload: DeviceRegistrationPayload): Promise<boolean> {
  if (!isApiConfigured) return false;
  try {
    await fetchJson<{ ok?: boolean }>(`${API_BASE_URL}/api/devices/register`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return true;
  } catch {
    return false;
  }
}
