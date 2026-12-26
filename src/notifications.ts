import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { PushRegistrationResult } from './types';

/**
 * 푸시 알림 준비 (expo-notifications)
 *
 * - 앱이 열려 있을 때도 배너/목록으로 알림을 보여 주도록 핸들러를 등록합니다.
 * - Android 13+ 는 알림 권한(POST_NOTIFICATIONS) 요청 + 알림 채널 생성이 필요합니다.
 * - 받은 Expo Push Token 은 백엔드 POST /api/devices/register 로 등록합니다. (src/api.ts)
 * - 참고: Expo Go(Android)는 SDK 53+ 부터 원격 푸시를 지원하지 않습니다.
 *   실제 푸시 수신은 `eas build --profile preview` 등 개발/배포 빌드에서 확인하세요.
 */

export const ALERT_CHANNEL_ID = 'alerts';

/**
 * 방해금지 시간 판정 함수 (설정 모달의 방해금지 시간과 연동)
 * - 앱이 켜져 있을 때 도착한 알림(포그라운드 표시)은 이 함수가 true 를 돌려주면
 *   배너·소리·목록 표시를 모두 조용히 건너뜁니다.
 */
let quietHoursChecker: (() => boolean) | null = null;

export function setQuietHoursChecker(checker: (() => boolean) | null): void {
  quietHoursChecker = checker;
}

export function isQuietNow(): boolean {
  try {
    return quietHoursChecker ? quietHoursChecker() : false;
  } catch {
    return false;
  }
}

export function configureNotifications(): void {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => {
        if (isQuietNow()) {
          return {
            shouldShowBanner: false,
            shouldShowList: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
          };
        }
        return {
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        };
      },
    });
  } catch {
    // 웹/미지원 환경에서는 무시
  }
}

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL_ID, {
    name: '게임 점검 · 라이브 · 쿠폰 알림',
    description: '새 점검, 라이브 방송 요약, 신규 쿠폰 코드 알림',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#D98F0B',
    sound: 'default',
  });
}

/** EAS 프로젝트 ID — app.json(extra.eas.projectId) 또는 EXPO_PUBLIC_EAS_PROJECT_ID */
export function getEasProjectId(): string | null {
  const fromExtra = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
    ?.projectId;
  const fromEasConfig = (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig
    ?.projectId;
  const fromEnv = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  const id = fromExtra ?? fromEasConfig ?? fromEnv;
  return typeof id === 'string' && id.trim().length > 0 ? id.trim() : null;
}

/** 알림 권한 요청만 따로 확인 (FCM 토픽 푸시에서도 공용으로 사용) */
export async function ensureNotificationPermission(): Promise<{ granted: boolean; message: string }> {
  try {
    if (Platform.OS === 'web') {
      return { granted: false, message: '웹에서는 푸시 알림을 지원하지 않아요.' };
    }
    await ensureAndroidChannel();
    const existing = await Notifications.getPermissionsAsync();
    let status: string = existing.status;
    if (status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== 'granted') {
      return {
        granted: false,
        message: '알림 권한이 필요해요. 기기 설정에서 쌀먹비서 피키 알림을 허용해 주세요.',
      };
    }
    return { granted: true, message: '알림 권한이 허용됐어요.' };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { granted: false, message: `알림 권한을 확인하지 못했어요: ${detail}` };
  }
}

/** 알림 권한 요청 + Expo Push Token 발급 */
export async function registerForPushNotificationsAsync(): Promise<PushRegistrationResult> {
  try {
    if (Platform.OS === 'web') {
      return { ok: false, token: null, message: '웹에서는 푸시 알림을 지원하지 않아요.' };
    }
    if (!Device.isDevice) {
      return {
        ok: false,
        token: null,
        message: '실제 Android 기기에서만 푸시 알림을 켤 수 있어요. (에뮬레이터 제외)',
      };
    }

    const permission = await ensureNotificationPermission();
    if (!permission.granted) {
      return { ok: false, token: null, message: permission.message };
    }

    const projectId = getEasProjectId();
    if (!projectId) {
      return {
        ok: false,
        token: null,
        message: 'EAS 프로젝트 ID가 아직 없어요. `eas init` 후 다시 시도해 주세요.',
      };
    }

    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenResponse.data;
    if (!token) {
      return { ok: false, token: null, message: '푸시 토큰을 받지 못했어요. 잠시 후 다시 시도해 주세요.' };
    }
    return { ok: true, token, message: '푸시 알림이 켜졌어요.' };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      token: null,
      message: `푸시 토큰을 받지 못했어요: ${detail}`,
    };
  }
}

/** 알림 탭으로 앱이 열렸을 때 data 페이로드 추출 (메시지 핸들러용) */
export function getNotificationData(
  response: Notifications.NotificationResponse | null | undefined,
): Record<string, unknown> | null {
  const data = response?.notification?.request?.content?.data;
  if (data && typeof data === 'object') return data as Record<string, unknown>;
  return null;
}

/** 로컬 테스트 알림 (개발 확인용 — 서버 없이 알림 표시를 점검) */
export async function scheduleLocalTestNotification(): Promise<boolean> {
  try {
    await ensureAndroidChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '쌀먹비서 피키 테스트 알림',
        body: '점검 · 라이브 요약 · 쿠폰 소식을 이렇게 알려 드려요.',
        data: { kind: 'test' },
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}
