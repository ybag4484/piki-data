import type { AlertItem, CouponItem, ScheduleItem } from './types';

const CHOSUNG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

/** 한글 문자열에서 초성만 뽑아냄 (예: "리니지M" → "ㄹㄴㅈM") */
export function getChosung(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      out += CHOSUNG[Math.floor((code - 0xac00) / 588)];
    } else {
      out += ch;
    }
  }
  return out;
}

/** 이름 검색: 일반 부분일치 + 초성 검색(예: "ㄹㄴㅈ" → 리니지) */
export function matchesGameQuery(name: string, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const lower = name.toLowerCase();
  if (lower.includes(q)) return true;
  // 초성만 입력한 경우
  if (/^[ㄱ-ㅎ0-9a-z]+$/i.test(q) && /[ㄱ-ㅎ]/.test(q)) {
    return getChosung(name).toLowerCase().includes(q);
  }
  return false;
}

export function slugify(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `g-${Date.now().toString(36)}`;
}

export function isNumericId(id: string | undefined | null): boolean {
  return /^\d+$/.test(String(id ?? ''));
}

/** 바로템 계정 목록 링크 (숫자 ID만 허용) */
export function barotemUrl(barotemId: string | undefined | null): string | null {
  if (!isNumericId(barotemId)) return null;
  return `https://www.barotem.com/product/lists/${encodeURIComponent(String(barotemId))}`;
}

export function isValidHttpUrl(url: string | undefined | null): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 'YYYY-MM-DD'(날짜만) 만료 경계 → KST 기준 그날 23:59:59까지 유효하고
 * 다음날 00:00:00(+09:00)부터 만료. 날짜만이 아니거나 잘못된 날짜면 null.
 */
function dateOnlyExpiryBoundary(raw: string): number | null {
  const m = DATE_ONLY_RE.exec(raw);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dayStartUtc = Date.UTC(y, mo - 1, d);
  const check = new Date(dayStartUtc);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return dayStartUtc - KST_OFFSET_MS + DAY_MS;
}

/**
 * 쿠폰 만료 판정 (KST 기준)
 * - expiresAt 이 'YYYY-MM-DD'(날짜만): KST 그날 23:59:59까지 유효 → 다음날 00:00:00부터 만료
 * - ISO-8601(시각 포함): Date.parse 결과 < now 이면 만료
 * - expiresAt 이 없거나 파싱 불가('기한 없음' 등): 만료 아님(false)
 */
export function isCouponExpired(coupon: Pick<CouponItem, 'expiresAt'>, now: number = Date.now()): boolean {
  const raw = (coupon.expiresAt ?? '').trim();
  if (!raw) return false;
  const boundary = dateOnlyExpiryBoundary(raw);
  if (boundary !== null) return now >= boundary;
  if (DATE_ONLY_RE.test(raw)) return false; // 형식은 날짜지만 존재하지 않는 날짜 → 만료 아님
  const t = Date.parse(raw);
  if (Number.isNaN(t)) return false;
  return t < now;
}

/** 기한이 지난 쿠폰을 제외한 유효 쿠폰만 (expiresAt 없음/파싱 불가는 항상 유지) */
export function filterActiveCoupons(coupons: CouponItem[], now: number = Date.now()): CouponItem[] {
  return coupons.filter(c => !isCouponExpired(c, now));
}

/** 쿠폰 마감 표시용 — 날짜만('YYYY-MM-DD')은 KST 기준 그날 23:59 마감으로 표시 */
export function formatCouponExpiry(expiresAt: string | null | undefined): string {
  const raw = (expiresAt ?? '').trim();
  if (!raw) return '';
  const m = DATE_ONLY_RE.exec(raw);
  if (m) return `${Number(m[2])}/${Number(m[3])} 23:59`;
  return formatShortDateTime(raw);
}

/** 미사용(유효) → 마감 → 사용 완료 순, 같은 그룹은 최신순 */
export function sortCoupons(coupons: CouponItem[], now: number = Date.now()): CouponItem[] {
  const rank = (c: CouponItem) => (c.used ? 2 : isCouponExpired(c, now) ? 1 : 0);
  return [...coupons].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

function alertSortKey(a: AlertItem): string {
  return a.timestamp || a.time || '';
}

/** 최신 소식이 위로 */
export function sortAlerts(alerts: AlertItem[]): AlertItem[] {
  return [...alerts].sort((a, b) => alertSortKey(b).localeCompare(alertSortKey(a)));
}

/** 다가오는 일정이 위로, 이미 지난 일정은 뒤로 */
export function sortSchedules(schedules: ScheduleItem[], now: number = Date.now()): ScheduleItem[] {
  const isPast = (s: ScheduleItem) => (s.at ? Date.parse(s.at) < now : false);
  return [...schedules].sort((a, b) => {
    const p = Number(isPast(a)) - Number(isPast(b));
    if (p !== 0) return p;
    return (a.at || '').localeCompare(b.at || '');
  });
}

export function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of items) map.set(item.id, item);
  return [...map.values()];
}

/**
 * 원격 쿠폰과 내 쿠폰 병합
 * - 같은 코드(대소문자 무시)면 내 "사용 완료" 상태를 유지하고 보상/마감일만 최신으로 갱신
 * - 내가 직접 추가한 쿠폰은 그대로 유지
 */
export function mergeCoupons(local: CouponItem[], remote: CouponItem[]): CouponItem[] {
  const byCode = new Map<string, CouponItem>();
  for (const c of local) byCode.set(c.code.trim().toUpperCase(), c);
  for (const r of remote) {
    const key = r.code.trim().toUpperCase();
    const existing = byCode.get(key);
    if (existing) {
      byCode.set(key, {
        ...existing,
        code: key,
        game: r.game || existing.game,
        reward: r.reward || existing.reward,
        expiresAt: r.expiresAt ?? existing.expiresAt,
        source: existing.source === 'manual' ? 'manual' : r.source ?? existing.source,
      });
    } else {
      byCode.set(key, r);
    }
  }
  return [...byCode.values()];
}

export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "방금 전" / "12분 전" / "3시간 전" / "12/26 15:30" */
export function formatSyncAgo(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '아직 동기화 전';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '아직 동기화 전';
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return formatShortDateTime(iso);
}

export function kindLabel(kind: string): string {
  if (kind === 'maint') return '점검';
  if (kind === 'live') return '라이브';
  if (kind === 'coupon') return '쿠폰';
  return '소식';
}

export function todayYmd(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
