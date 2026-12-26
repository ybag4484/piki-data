import { Platform, TurboModuleRegistry } from 'react-native';

/**
 * AdMob 네이티브 모듈 안전 로더 (공용)
 *
 * - Expo Go / 웹처럼 `RNGoogleMobileAdsModule` 네이티브 모듈이 없는 환경에서는
 *   `require()` 를 아예 하지 않아 크래시(빨간 화면)를 막습니다.
 * - 네이티브 모듈이 있으면(APK / 개발 빌드) `react-native-google-mobile-ads` 를 불러옵니다.
 * - 전면광고 · 앱오프닝 광고는 사용하지 않습니다. (배너 · 보상형 · 인피드 카드만)
 */

export type AdsModule = typeof import('react-native-google-mobile-ads');

/** Google 공식 Android 테스트 광고 단위 ID (문서 고정값) */
export const ADMOB_TEST_BANNER_UNIT_ID = 'ca-app-pub-3940256099942544/6300978111';
export const ADMOB_TEST_REWARDED_UNIT_ID = 'ca-app-pub-3940256099942544/5224354917';
export const ADMOB_TEST_INTERSTITIAL_UNIT_ID = 'ca-app-pub-3940256099942544/1033173712';
export const ADMOB_TEST_NATIVE_UNIT_ID = 'ca-app-pub-3940256099942544/2247696110';

let cachedAds: AdsModule | null | undefined;

export function loadAdsModule(): AdsModule | null {
  if (cachedAds !== undefined) return cachedAds;
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    cachedAds = null;
    return null;
  }
  // Expo Go 등 네이티브 AdMob 모듈이 없는 환경에서는 require() 전에 먼저 확인해
  // getEnforcing() 이 던지는 치명적 오류를 막는다.
  if (!TurboModuleRegistry.get('RNGoogleMobileAdsModule')) {
    cachedAds = null;
    return null;
  }
  try {
    // Metro 번들러가 정적으로 인식하도록 리터럴 문자열로 require
    const mod = require('react-native-google-mobile-ads') as AdsModule;
    cachedAds = mod && mod.BannerAd ? mod : null;
  } catch {
    cachedAds = null;
  }
  return cachedAds;
}

export function isAdMobAvailable(): boolean {
  return loadAdsModule() !== null;
}

function envValue(name: string): string {
  const raw = process.env[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * 배너 광고 단위 ID
 * - 개발 빌드(__DEV__): 항상 Google 공식 테스트 배너
 * - 프로덕션: EXPO_PUBLIC_ADMOB_BANNER_ID (없으면 배너 미표시)
 */
export function resolveBannerUnitId(ads: AdsModule | null = loadAdsModule()): string | null {
  const envId = envValue('EXPO_PUBLIC_ADMOB_BANNER_ID');
  if (__DEV__) {
    return ads?.TestIds?.BANNER || ADMOB_TEST_BANNER_UNIT_ID;
  }
  return envId.length > 0 ? envId : null;
}

/**
 * 보상형 광고 단위 ID
 * - EXPO_PUBLIC_ADMOB_REWARDED_ID 가 있으면 그 값
 * - 없으면 Google 공식 테스트 Rewarded ID 를 기본 세팅
 */
export function resolveRewardedUnitId(ads: AdsModule | null = loadAdsModule()): string {
  const envId = envValue('EXPO_PUBLIC_ADMOB_REWARDED_ID');
  if (envId.length > 0) return envId;
  return ads?.TestIds?.REWARDED || ADMOB_TEST_REWARDED_UNIT_ID;
}

/**
 * 인피드(리스트 사이) 광고 카드 단위 ID
 * - EXPO_PUBLIC_ADMOB_NATIVE_ID 가 있으면 그 값 (고급 네이티브 또는 배너 단위 ID 모두 허용)
 * - 없으면 Google 공식 테스트 배너 ID (카드 안에 배너 광고로 표시)
 */
export function resolveInFeedUnitId(ads: AdsModule | null = loadAdsModule()): string {
  const envId = envValue('EXPO_PUBLIC_ADMOB_NATIVE_ID');
  if (envId.length > 0) return envId;
  return ads?.TestIds?.BANNER || ADMOB_TEST_BANNER_UNIT_ID;
}
