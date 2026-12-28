import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * AsyncStorage 안전 래퍼 (모듈 수준 메모리 폴백)
 *
 * - 네이티브 AsyncStorage 를 사용할 수 없거나(예: Expo Go 와 패키지 버전 불일치)
 *   읽기/쓰기가 실패해도, 앱을 켜 둔 동안은 데이터를 잃지 않도록 메모리 저장소를 함께 유지합니다.
 * - 쓰기는 메모리에 먼저 반영하므로, 곧바로 이어지는 읽기가 저장 실패 때문에 초기 상태로
 *   되돌아가지 않습니다. (미리보기 로그인 → 닉네임 설정, 게임 추가·쿠폰 복사 미션 등)
 * - 실패는 한 번만 console.warn 으로 남기고, getStorageStatus() 로 확인할 수 있습니다.
 */

const memory = new Map<string, string>();
let degraded = false;
let lastError: string | null = null;
let warned = false;

function markDegraded(err: unknown): void {
  degraded = true;
  lastError = err instanceof Error ? err.message : String(err);
  if (!warned) {
    warned = true;
    console.warn('[safeStorage] 네이티브 저장소를 사용할 수 없어 메모리 저장소로 대체합니다:', lastError);
  }
}

export interface SafeStorageStatus {
  degraded: boolean;
  lastError: string | null;
}

/** 저장소가 메모리 폴백 상태인지 확인 (디버그/진단용) */
export function getStorageStatus(): SafeStorageStatus {
  return { degraded, lastError };
}

export async function getItem(key: string): Promise<string | null> {
  const cached = memory.get(key);
  if (cached !== undefined) return cached;
  if (degraded) return null;
  try {
    const value = await AsyncStorage.getItem(key);
    if (value !== null) memory.set(key, value);
    return value;
  } catch (err) {
    markDegraded(err);
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  // 항상 메모리에 먼저 반영 — 같은 세션의 다음 읽기는 네이티브 저장 성공 여부와 무관하게 최신 값
  memory.set(key, value);
  if (degraded) return;
  try {
    await AsyncStorage.setItem(key, value);
  } catch (err) {
    markDegraded(err);
  }
}

export async function removeItem(key: string): Promise<void> {
  memory.delete(key);
  if (degraded) return;
  try {
    await AsyncStorage.removeItem(key);
  } catch (err) {
    markDegraded(err);
  }
}

/** getReactNativePersistence 등에 넘길 수 있는 AsyncStorage 호환 객체 */
const safeStorage = { getItem, setItem, removeItem };

export default safeStorage;
