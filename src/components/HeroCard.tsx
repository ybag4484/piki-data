import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { RADIUS, useAppTheme } from '../theme';

interface HeroCardProps {
  gamesCount: number;
  maintOn: number;
  liveOn: number;
  couponOn: number;
  unusedCoupons: number;
  badgeLabel: string;
  syncNote: string;
}

export function HeroCard({
  gamesCount,
  maintOn,
  liveOn,
  couponOn,
  unusedCoupons,
  badgeLabel,
  syncNote,
}: HeroCardProps) {
  const theme = useAppTheme();
  const stats: Array<{ label: string; value: number }> = [
    { label: '점검 알림', value: maintOn },
    { label: '라이브 알림', value: liveOn },
    { label: '쿠폰 알림', value: couponOn },
    { label: '미사용 쿠폰', value: unusedCoupons },
  ];

  return (
    <View style={[styles.hero, { backgroundColor: theme.heroBg, shadowColor: theme.shadow }]}>
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: theme.heroQuiet }]}>모니터링 대상 게임</Text>
          <View style={styles.figureRow}>
            <Text style={[styles.figure, { color: theme.heroText }]}>{gamesCount}</Text>
            <Text style={[styles.unit, { color: theme.heroQuiet }]}>개</Text>
          </View>
        </View>
        <View style={[styles.badge, { backgroundColor: theme.heroBadgeBg }]}>
          <Text style={styles.badgeText}>{badgeLabel}</Text>
        </View>
      </View>

      <View style={styles.stats}>
        {stats.map(s => (
          <View key={s.label} style={[styles.stat, { backgroundColor: theme.heroCardBg }]}>
            <Text style={[styles.statLabel, { color: theme.heroQuiet }]} numberOfLines={1}>
              {s.label}
            </Text>
            <Text style={[styles.statVal, { color: theme.heroText }]}>{s.value}</Text>
          </View>
        ))}
      </View>

      <Text style={[styles.note, { color: theme.heroQuiet }]}>{syncNote}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: RADIUS.hero,
    padding: 20,
    gap: 16,
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  label: {
    fontSize: 13,
    marginBottom: 6,
  },
  figureRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  figure: {
    fontSize: 32,
    fontWeight: '700',
    lineHeight: 35,
    letterSpacing: -0.5,
  },
  unit: {
    fontSize: 18,
    fontWeight: '500',
    marginLeft: 4,
    marginBottom: 3,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  stats: {
    flexDirection: 'row',
    gap: 8,
  },
  stat: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 8,
    minWidth: 0,
  },
  statLabel: {
    fontSize: 11,
    marginBottom: 4,
  },
  statVal: {
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 22,
  },
  note: {
    fontSize: 12,
    lineHeight: 17,
  },
});
