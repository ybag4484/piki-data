import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { RADIUS, useAppTheme } from '../theme';
import { IconButton } from './ui';

const BRAND_ICON = require('../../assets/icon.png');

export function Header({
  onOpenGuide,
  onOpenSettings,
}: {
  onOpenGuide: () => void;
  onOpenSettings: () => void;
}) {
  const theme = useAppTheme();
  return (
    <View style={[styles.wrap, { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 }]}>
      <View style={styles.brand}>
        <View style={styles.mark}>
          <Image source={BRAND_ICON} style={styles.markImg} resizeMode="cover" />
        </View>
        <View style={styles.titleBox}>
          <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
            쌀먹비서 피키
          </Text>
          <Text style={[styles.sub, { color: theme.quiet }]} numberOfLines={1}>
            게임 점검 · 라이브 요약 · 쿠폰 10분 자동 알림
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        <IconButton glyph="?" onPress={onOpenGuide} accessibilityLabel="사용 설명" />
        <Pressable
          onPress={onOpenSettings}
          accessibilityRole="button"
          accessibilityLabel="설정"
          hitSlop={6}
          style={({ pressed }) => [
            styles.settingsBtn,
            { backgroundColor: theme.card, opacity: pressed ? 0.72 : 1 },
          ]}
        >
          <Text style={[styles.settingsText, { color: theme.text }]} numberOfLines={1}>
            ⚙️ 설정
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  mark: {
    width: 46,
    height: 46,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#F7F3E8',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  markImg: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.22 }],
  },
  titleBox: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.4,
    lineHeight: 26,
  },
  sub: {
    marginTop: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  settingsBtn: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
