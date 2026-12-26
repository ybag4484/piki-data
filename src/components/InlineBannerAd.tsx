import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { loadAdsModule, resolveInFeedUnitId } from '../services/adsModule';
import { RADIUS, useAppTheme } from '../theme';

/**
 * 목록 사이사이 한 줄짜리 슬림 배너 광고 (알림판 · 가짜 AI 리스트 6~7번째 뒤)
 *
 * - 높이 약 56px 의 얇은 1줄 배너 — 큰 카드형이 아니라 가볍게 삽입됩니다.
 * - Expo Go / 웹 등 `RNGoogleMobileAdsModule` 네이티브 모듈이 없는 환경에서는
 *   크래시 없이 같은 높이의 슬림 플레이스홀더를 보여 줍니다.
 * - APK / 개발 빌드: Google 공식 테스트 배너 ID(또는 EXPO_PUBLIC_ADMOB_NATIVE_ID)로 실제 배너 표시.
 * - 전면광고 · 앱오프닝 광고는 사용하지 않습니다.
 */
export function InlineBannerAd() {
  const theme = useAppTheme();
  const ads = useMemo(() => loadAdsModule(), []);
  const unitId = useMemo(() => resolveInFeedUnitId(ads), [ads]);
  const [failed, setFailed] = useState(false);

  if (Platform.OS === 'web') return null;

  const placeholder = (message: string) => (
    <View
      style={[styles.slim, { backgroundColor: theme.fill, borderColor: theme.border }]}
      accessibilityLabel="광고"
    >
      <View style={[styles.tag, { backgroundColor: theme.fillStrong }]}>
        <Text style={{ fontSize: 10, fontWeight: '800', color: theme.quiet }}>광고</Text>
      </View>
      <Text style={{ flex: 1, fontSize: 11.5, color: theme.faint }} numberOfLines={1}>
        {message}
      </Text>
    </View>
  );

  if (!ads || !unitId) {
    if (!__DEV__) return null;
    return placeholder('한 줄 배너 광고 영역 · 실제 앱 빌드에서 표시돼요');
  }

  if (failed) {
    if (!__DEV__) return null;
    return placeholder('광고를 불러오지 못했어요 · 테스트 배너');
  }

  const { BannerAd, BannerAdSize } = ads;

  return (
    <View style={[styles.slim, styles.adRow, { backgroundColor: theme.fill, borderColor: theme.border }]}>
      <View style={[styles.tag, { backgroundColor: theme.fillStrong }]}>
        <Text style={{ fontSize: 10, fontWeight: '800', color: theme.quiet }}>광고</Text>
      </View>
      <View style={styles.adSlot}>
        <BannerAd
          unitId={unitId}
          size={BannerAdSize.BANNER}
          onAdFailedToLoad={() => setFailed(true)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slim: {
    height: 56,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  adRow: {
    paddingHorizontal: 8,
  },
  tag: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    flexShrink: 0,
  },
  adSlot: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
