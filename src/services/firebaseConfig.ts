/**
 * Firebase 설정 (환경변수 → 앱 번들)
 *
 * `.env` 에 `EXPO_PUBLIC_FIREBASE_*` 값을 채우면 `가짜 AI` 탭이 실제 Firebase Auth(Google 로그인)
 * + Firestore 로 동작합니다. 비어 있으면 Expo Go 미리보기용 로컬 모드(AsyncStorage)로 동작합니다.
 *
 * 여기 들어가는 값은 Firebase 웹 앱 설정값(공개 식별자)이며, 비밀값(서비스 계정 키 등)은 절대 넣지 않습니다.
 */

export interface FirebaseAppConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

export interface FirebaseClientConfig extends FirebaseAppConfig {
  /** Google 로그인(OAuth) 클라이언트 ID — Firebase 콘솔의 Google 제공업체 설정에서 복사 */
  googleWebClientId?: string;
  googleAndroidClientId?: string;
  googleIosClientId?: string;
}

function env(name: string): string {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

function firstEnv(...names: string[]): string {
  for (const name of names) {
    const v = env(name);
    if (v) return v;
  }
  return '';
}

/** Firebase 웹 앱 설정 (없으면 null → 미리보기 모드) */
export function getFirebaseConfig(): FirebaseClientConfig | null {
  const apiKey = env('EXPO_PUBLIC_FIREBASE_API_KEY');
  const projectId = env('EXPO_PUBLIC_FIREBASE_PROJECT_ID');
  const appId = env('EXPO_PUBLIC_FIREBASE_APP_ID');
  if (!apiKey || !projectId || !appId) return null;

  return {
    apiKey,
    projectId,
    appId,
    authDomain: env('EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN') || `${projectId}.firebaseapp.com`,
    storageBucket: env('EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET') || undefined,
    messagingSenderId: env('EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID') || undefined,
    googleWebClientId:
      firstEnv('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID', 'EXPO_PUBLIC_FIREBASE_GOOGLE_WEB_CLIENT_ID') ||
      undefined,
    googleAndroidClientId:
      firstEnv(
        'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID',
        'EXPO_PUBLIC_FIREBASE_GOOGLE_ANDROID_CLIENT_ID',
      ) || undefined,
    googleIosClientId:
      firstEnv('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID', 'EXPO_PUBLIC_FIREBASE_GOOGLE_IOS_CLIENT_ID') ||
      undefined,
  };
}

export const isFirebaseConfigured: boolean = getFirebaseConfig() !== null;

/** Google 로그인용 OAuth 클라이언트 ID 준비 여부 */
export function hasGoogleClientId(): boolean {
  const cfg = getFirebaseConfig();
  if (!cfg) return false;
  return Boolean(cfg.googleWebClientId || cfg.googleAndroidClientId || cfg.googleIosClientId);
}

/** 설정 누락 안내 (미리보기/실서비스 구분용) */
export const FIREBASE_ENV_KEYS = [
  'EXPO_PUBLIC_FIREBASE_API_KEY',
  'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
  'EXPO_PUBLIC_FIREBASE_APP_ID',
] as const;
