import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, TurboModuleRegistry, View } from 'react-native';

import { useAppTheme } from '../theme';

/**
 * Google AdMob 배너 광고 (하단 고정, 비침해형)
 *
 * 동작 방식
 * - 개발 빌드(__DEV__): Google 공식 Android 테스트 배너(TestIds.BANNER)로 자동 표시 → 실제 수익/계정 정지 걱정 없음.
 * - 프로덕션 빌드: .env 의 EXPO_PUBLIC_ADMOB_BANNER_ID (실제 "배너 광고 단위 ID")를 사용.
 *   값이 비어 있으면 배너를 아예 표시하지 않음(노옵스) — 앱은 정상 동작.
 * - Expo Go / 웹 등 네이티브 광고 모듈이 없는 런타임: 모듈 로드를 try/catch 로 감싸
 *   개발 중에는 작은 플레이스홀더만, 프로덕션에서는 아무것도 그리지 않음 → 절대 크래시하지 않음.
 * - App ID 교체 위치: app.json → plugins → ["react-native-google-mobile-ads", { "androidAppId": ... }]
 *   현재 값은 Google 공식 테스트 App ID(ca-app-pub-3940256099942544~3347511713)입니다.
 *   배포 전 반드시 본인 AdMob App ID 로 바꾸세요. (GOOGLE_PLAY_LAUNCH.md 참고)
 */

type AdsModule = typeof import('react-native-google-mobile-ads');

/** Google 공식 Android 테스트 배너 광고 단위 ID (문서 고정값) */
export const ADMOB_TEST_BANNER_UNIT_ID = 'ca-app-pub-3940256099942544/6300978111';

let cachedAds: AdsModule | null | undefined;

function loadAdsModule(): AdsModule | null {
  if (cachedAds !== undefined) return cachedAds;
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    cachedAds = null;
    return null;
  }
  // Expo Go 등 네이티브 AdMob 모듈이 없는 환경에서는 require() 전에 먼저 확인해
  // getEnforcing() 이 던지는 치명적 오류(빨간 화면)를 막는다.
  if (!TurboModuleRegistry.get('RNGoogleMobileAdsModule')) {
    cachedAds = null;
    return null;
  }
  try {
    // Metro 번들러가 정적으로 인식하도록 리터럴 문자열로 require (동적 import 아님)
    const mod = require('react-native-google-mobile-ads') as AdsModule;
    cachedAds = mod && mod.BannerAd ? mod : null;
  } catch {
    // Expo Go 등 네이티브 모듈이 없는 환경 — 조용히 비활성화
    cachedAds = null;
  }
  return cachedAds;
}

/** 환경에 맞는 배너 광고 단위 ID 결정 (없으면 null → 배너 미표시) */
export function resolveBannerUnitId(ads: AdsModule | null = loadAdsModule()): string | null {
  const envId = (process.env.EXPO_PUBLIC_ADMOB_BANNER_ID ?? '').trim();
  if (__DEV__) {
    // 개발 중에는 항상 Google 공식 테스트 배너 사용
    return ads?.TestIds?.BANNER || ADMOB_TEST_BANNER_UNIT_ID;
  }
  return envId.length > 0 ? envId : null;
}

export function AdBanner({ bottomInset = 0 }: { bottomInset?: number }) {
  const theme = useAppTheme();
  const ads = useMemo(() => loadAdsModule(), []);
  const unitId = useMemo(() => resolveBannerUnitId(ads), [ads]);
  const [failed, setFailed] = useState(false);

  if (Platform.OS === 'web') return null;

  const placeholder = (message: string) => (
    <View
      style={[
        styles.placeholder,
        {
          backgroundColor: theme.card,
          borderTopColor: theme.border,
          paddingBottom: bottomInset > 0 ? bottomInset : 6,
        },
      ]}
    >
      <Text style={{ color: theme.faint, fontSize: 11 }}>{message}</Text>
    </View>
  );

  // 네이티브 광고 모듈이 없거나(Expo Go) 광고 단위 ID가 없으면
  if (!ads || !unitId) {
    if (!__DEV__) return null; // 프로덕션: 깔끔한 노옵스
    return placeholder('광고 배너 영역 · 개발 빌드에서 표시돼요');
  }

  if (failed) {
    if (!__DEV__) return null;
    return placeholder('광고를 불러오지 못했어요 · 테스트 배너');
  }

  const { BannerAd, BannerAdSize } = ads;

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: theme.card,
          borderTopColor: theme.border,
          paddingBottom: bottomInset,
        },
      ]}
    >
      <BannerAd
        unitId={unitId}
        // 화면 하단에 고정되는 표준 앵커드 적응형 배너 (기기 폭에 맞춰 최적 크기)
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        onAdFailedToLoad={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 2,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    minHeight: 40,
  },
});
