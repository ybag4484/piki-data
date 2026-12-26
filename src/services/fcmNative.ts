/**
 * FCM 토픽 구독 네이티브 브리지 (@react-native-firebase/messaging)
 *
 * - 이 파일은 `src/services/push.ts` 가 `import('./fcmNative')` 로 **조건부(동적) 로드**합니다.
 *   Expo Go 처럼 네이티브 모듈이 없는 환경에서는 절대 실행되지 않으므로 크래시가 없습니다.
 * - APK / 개발 빌드(EAS)에서 `google-services.json` 을 연결하면 실제 FCM 토픽 구독·해제가 동작합니다.
 */
import {
  getMessaging,
  getToken,
  subscribeToTopic,
  unsubscribeFromTopic,
  type Messaging,
} from '@react-native-firebase/messaging';

let cached: Messaging | null = null;

function messagingInstance(): Messaging {
  if (!cached) cached = getMessaging();
  return cached;
}

export async function nativeSubscribeToTopic(topic: string): Promise<void> {
  await subscribeToTopic(messagingInstance(), topic);
}

export async function nativeUnsubscribeFromTopic(topic: string): Promise<void> {
  await unsubscribeFromTopic(messagingInstance(), topic);
}

export async function nativeGetFcmToken(): Promise<string | null> {
  try {
    const token = await getToken(messagingInstance());
    return token && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}
