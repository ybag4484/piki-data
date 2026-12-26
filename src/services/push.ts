import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, TurboModuleRegistry } from 'react-native';

import type { GameConfig, PushKind, PushSettings } from '../types';
import { PUSH_KINDS } from './settings';

/**
 * 0원 FCM 토픽 푸시 (앱 쪽)
 *
 * - 토픽 이름 규칙: `piki_{gameId}_{kind}`  (예: `piki_bt-3967_maint`)
 *   `gameId` 는 게임의 바로템 ID 로 만든 `bt-{barotemId}` slug 입니다. (백엔드 fcm_push.py 와 동일 규칙)
 * - 네이티브 `@react-native-firebase/messaging` 모듈이 있는 APK/개발 빌드에서는 실제로
 *   FCM 토픽을 구독/해제합니다.
 * - Expo Go 처럼 네이티브 모듈이 없으면 크래시 없이 **로컬 상태(AsyncStorage)만 유지**하고
 *   같은 토픽 목록을 앱 안에 저장해 둡니다. (나중에 같은 기기에서 빌드하면 그대로 동기화)
 */

export type PushTransport = 'fcm' | 'local';

export interface PushSyncResult {
  transport: PushTransport;
  /** 지금 구독 중인 토픽 목록 */
  subscribed: string[];
  /** 이번 동기화에서 새로 구독한 토픽 수 */
  added: number;
  /** 이번 동기화에서 해제한 토픽 수 */
  removed: number;
  /** FCM 은 있는데 호출이 실패한 경우 등 안내용 메시지 */
  error?: string;
}

export const PUSH_TOPICS_KEY = '@piki_ssalmeok/push-topics/v1';
export const TOPIC_PREFIX = 'piki_';

/** FCM 토픽에 쓸 수 있는 문자만 남김 (FCM 허용: a-z A-Z 0-9 - _ . ~ %) */
function sanitizeSegment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

/** 문자열 → 결정론적 8자리 hex (TS/Python 동일한 djb2 해시) */
export function djb2Hex(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0').slice(0, 8);
}

/**
 * 게임 토픽 slug
 * - 바로템 ID(숫자)가 있으면 `bt-{barotemId}` (기본 게임 id 와 동일 형식)
 * - 없으면 game.id 에서 ASCII만 남기고, 비면 djb2 해시
 */
export function gameTopicSlug(game: { id?: string; barotemId?: string; name?: string }): string {
  const bid = String(game.barotemId ?? '').trim();
  if (/^\d+$/.test(bid)) return `bt-${bid}`;
  const fromId = sanitizeSegment(String(game.id ?? ''));
  if (fromId) return fromId.slice(0, 40);
  const fromName = sanitizeSegment(String(game.name ?? ''));
  if (fromName) return fromName.slice(0, 40);
  return `g${djb2Hex(String(game.id ?? game.name ?? 'game'))}`;
}

/** 게임 1개 × 알림 종류 1개 → FCM 토픽 이름 `piki_{gameId}_{kind}` */
export function topicForGameKind(game: { id?: string; barotemId?: string; name?: string }, kind: PushKind): string {
  return `${TOPIC_PREFIX}${gameTopicSlug(game)}_${kind}`;
}

/** 현재 설정에서 구독해야 할 토픽 전체 목록 */
export function desiredTopics(games: GameConfig[], settings: PushSettings): string[] {
  if (!settings.pushEnabled) return [];
  const topics = new Set<string>();
  for (const kind of PUSH_KINDS) {
    if (!settings.kinds[kind]) continue;
    for (const game of games) {
      if (!game[kind]) continue;
      topics.add(topicForGameKind(game, kind));
    }
  }
  return [...topics].sort();
}

/**
 * `@react-native-firebase/messaging` 네이티브 모듈이 이 빌드에 들어 있는지 확인.
 * (Expo Go: 없음 → 로컬 모드 / EAS APK·개발 빌드 + google-services.json: 있음 → FCM 모드)
 */
export function isNativeFcmAvailable(): boolean {
  try {
    const turbo = TurboModuleRegistry as unknown as { get?: (name: string) => unknown };
    if (typeof turbo?.get === 'function') {
      if (turbo.get('NativeRNFBTurboMessaging')) return true;
      if (turbo.get('NativeRNFBTurboApp')) return true;
    }
    const legacy = NativeModules as Record<string, unknown>;
    return Boolean(legacy?.RNFBMessagingModule || legacy?.RNFBAppModule);
  } catch {
    return false;
  }
}

type FcmNativeModule = typeof import('./fcmNative');

async function loadNativeFcm(): Promise<FcmNativeModule | null> {
  if (!isNativeFcmAvailable()) return null;
  try {
    return await import('./fcmNative');
  } catch {
    return null;
  }
}

export async function loadSubscribedTopics(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(PUSH_TOPICS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveSubscribedTopics(topics: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(PUSH_TOPICS_KEY, JSON.stringify([...new Set(topics)].sort()));
  } catch {
    // 저장 실패는 치명적이지 않음
  }
}

/**
 * 지금 설정(전체 ON/OFF · 종류별 ON/OFF · 게임별 ON/OFF)에 맞춰 FCM 토픽 구독/해제를 동기화합니다.
 * - 네이티브 FCM 이 있으면: 차이 나는 토픽만 실제 subscribe/unsubscribe
 * - 없으면(Expo Go): 로컬 목록만 갱신 (앱은 크래시 없이 동일하게 동작)
 */
export async function syncTopicsForSettings(
  games: GameConfig[],
  settings: PushSettings,
): Promise<PushSyncResult> {
  const desired = desiredTopics(games, settings);
  const current = await loadSubscribedTopics();
  const desiredSet = new Set(desired);
  const currentSet = new Set(current);
  const toAdd = desired.filter(t => !currentSet.has(t));
  const toRemove = current.filter(t => !desiredSet.has(t));

  const native = await loadNativeFcm();
  if (!native) {
    await saveSubscribedTopics(desired);
    return { transport: 'local', subscribed: desired, added: toAdd.length, removed: toRemove.length };
  }

  const subscribed: string[] = [];
  const errors: string[] = [];
  for (const topic of toAdd) {
    try {
      await native.nativeSubscribeToTopic(topic);
      subscribed.push(topic);
    } catch (err) {
      errors.push(`구독 실패 ${topic}: ${err instanceof Error ? err.message : String(err)}`);
      // 실패한 토픽은 기존 상태 유지 (다음 동기화에서 재시도)
      subscribed.push(topic);
    }
  }
  let removed = 0;
  for (const topic of toRemove) {
    try {
      await native.nativeUnsubscribeFromTopic(topic);
      removed += 1;
    } catch (err) {
      errors.push(`해제 실패 ${topic}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const nextSubscribed = desired.filter(t =>
    toAdd.includes(t) ? subscribed.includes(t) : currentSet.has(t),
  );
  // 해제 실패한 토픽은 목록에 남겨 다음에 다시 시도
  const failedRemoved = toRemove.filter(t => !nextSubscribed.includes(t) && errors.some(e => e.includes(t)));
  const finalList = [...new Set([...nextSubscribed, ...failedRemoved])].sort();
  await saveSubscribedTopics(finalList);

  return {
    transport: 'fcm',
    subscribed: finalList,
    added: toAdd.length,
    removed,
    error: errors.length > 0 ? errors[0] : undefined,
  };
}

/** 토픽 구독 상태를 모두 비웁니다 (설정 초기화 · 디버그용) */
export async function clearSubscribedTopics(): Promise<void> {
  const current = await loadSubscribedTopics();
  const native = await loadNativeFcm();
  if (native) {
    for (const topic of current) {
      try {
        await native.nativeUnsubscribeFromTopic(topic);
      } catch {
        // 무시
      }
    }
  }
  await saveSubscribedTopics([]);
}
