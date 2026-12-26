import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import {
  ADMOB_TEST_BANNER_UNIT_ID,
  loadAdsModule,
  resolveBannerUnitId,
} from '../services/adsModule';
import { useAppTheme } from '../theme';

export {
  ADMOB_TEST_BANNER_UNIT_ID,
  loadAdsModule,
  resolveBannerUnitId,
};

/**
 * Google AdMob 배너 광고 (하단 고정, 비침해형)
 *
 * 동작 방식
 * - 개발 빌드(__DEV__): Google 공식 Android 테스트 배너(TestIds.BANNER)로 자동 표시 → 실제 수익/계정 정지 걱정 없음.
 * - 프로덕션 빌드: .env 의 EXPO_PUBLIC_ADMOB_BANNER_ID (실제 "배너 광고 단위 ID")를 사용.
 *   값이 비어 있으면 배너를 아예 표시하지 않음(노옵스) — 앱은 정상 동작.
 * - Expo Go / 웹 등 네이티브 광고 모듈이 없는 런타임: `RNGoogleMobileAdsModule` 유무를 먼저 확인해
 *   모듈 로드를 try/catch 로 감싸 → 절대 크래시하지 않음.
 *   개발 중에는 작은 플레이스홀더만, 프로덕션에서는 아무것도 그리지 않음.
 * - App ID 교체 위치: app.json → plugins → ["react-native-google-mobile-ads", { "androidAppId": ... }]
 *   현재 값은 Google 공식 테스트 App ID(ca-app-pub-3940256099942544~3347511713)입니다.
 *   배포 전 반드시 본인 AdMob App ID 로 바꾸세요. (GOOGLE_PLAY_LAUNCH.md 참고)
 * - 전면광고 · 앱오프닝 광고는 넣지 않습니다. (하단 배너 + 목록 사이 슬림 배너 + 보상형만)
 */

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
