import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { RADIUS, useAppTheme } from '../theme';
import type { AlertFilter, AlertItem, AlertKind, GameConfig, ScheduleItem } from '../types';
import { isValidHttpUrl, kindLabel, sortAlerts, sortSchedules } from '../utils';
import { InlineBannerAd } from './InlineBannerAd';
import { Badge, Card, CardHead, Chip, EmptyBox, PillButton } from './ui';

interface AlertBoardProps {
  alerts: AlertItem[];
  schedules: ScheduleItem[];
  games: GameConfig[];
  filter: AlertFilter;
  onChangeFilter: (filter: AlertFilter) => void;
  onOpenUrl: (url: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  syncNote: string;
}

const FILTERS: Array<{ key: AlertFilter; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'maint', label: '점검' },
  { key: 'live', label: '라이브' },
  { key: 'coupon', label: '쿠폰' },
];

export function AlertBoard({
  alerts,
  schedules,
  games,
  filter,
  onChangeFilter,
  onOpenUrl,
  onRefresh,
  refreshing,
  syncNote,
}: AlertBoardProps) {
  const theme = useAppTheme();
  const [expandedSummaries, setExpandedSummaries] = useState<Set<string>>(new Set());

  const sorted = useMemo(() => sortAlerts(alerts), [alerts]);
  const counts = useMemo(() => {
    const map: Record<AlertKind, number> = { maint: 0, live: 0, coupon: 0 };
    for (const a of sorted) {
      if (a.kind in map) map[a.kind] += 1;
    }
    return map;
  }, [sorted]);

  const filtered = useMemo(
    () => (filter === 'all' ? sorted : sorted.filter(a => a.kind === filter)),
    [sorted, filter],
  );

  const activeNames = useMemo(() => new Set(games.map(g => g.name)), [games]);
  const visibleSchedules = useMemo(() => {
    const active = schedules.filter(s => activeNames.size === 0 || activeNames.has(s.game));
    return sortSchedules(active);
  }, [schedules, activeNames]);

  const toggleSummary = (id: string) => {
    setExpandedSummaries(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <View style={{ gap: 14 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingBottom: 2 }}
      >
        {FILTERS.map(f => {
          const count = f.key === 'all' ? sorted.length : counts[f.key as AlertKind];
          return (
            <Chip
              key={f.key}
              label={count > 0 ? `${f.label} ${count}` : f.label}
              active={filter === f.key}
              onPress={() => onChangeFilter(f.key)}
            />
          );
        })}
      </ScrollView>

      <Card>
        <CardHead title="최근 점검 · 방송 · 쿠폰 소식" meta={`${filtered.length}건`} />
        {filtered.length === 0 ? (
          <EmptyBox text="이 분류에 기록된 알림이 아직 없어요. 새 점검·라이브·쿠폰이 뜨면 여기에 쌓여요." />
        ) : (
          <View style={{ gap: 6 }}>
            {filtered.map((alert, index) => {
              // 실질적인 핵심 줄이 없으면(빈 배열·공백) '내용 요약 보기' 버튼을 숨김
              const hasSummary = Array.isArray(alert.summary)
                ? alert.summary.some(line => String(line).trim().length > 0)
                : typeof alert.summary === 'string' && alert.summary.trim().length > 0;
              const open = hasSummary && expandedSummaries.has(alert.id);
              return (
                <React.Fragment key={alert.id}>
                <View
                  key={alert.id}
                  style={[styles.row, { backgroundColor: theme.fill }]}
                >
                  <View style={styles.rowTop}>
                    <Badge label={`${kindLabel(alert.kind)} · ${alert.status}`} tone={alert.tone} />
                    <Text style={[styles.meta, { color: theme.quiet }]} numberOfLines={1}>
                      {alert.game}
                      {alert.time ? ` · ${alert.time}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.title, { color: theme.text }]}>{alert.title}</Text>
                  {alert.detail ? (
                    <Text style={[styles.detail, { color: theme.quiet }]}>{alert.detail}</Text>
                  ) : null}

                  {(hasSummary || isValidHttpUrl(alert.url)) && (
                    <View style={styles.actionsRow}>
                      {hasSummary ? (
                        <Pressable
                          onPress={() => toggleSummary(alert.id)}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: open }}
                          style={({ pressed }) => [
                            styles.summaryBtn,
                            { backgroundColor: theme.card, opacity: pressed ? 0.78 : 1 },
                          ]}
                        >
                          <Text style={[styles.summaryBtnText, { color: theme.text }]}>
                            {open ? '요약 접기' : '내용 요약 보기'}
                          </Text>
                        </Pressable>
                      ) : null}
                      {isValidHttpUrl(alert.url) ? (
                        <Pressable
                          onPress={() => onOpenUrl(alert.url as string)}
                          accessibilityRole="link"
                          hitSlop={6}
                          style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
                        >
                          <Text style={[styles.linkText, { color: theme.text }]}>
                            공지 원문 보기 ›
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  )}

                  {open && hasSummary ? (
                    <View style={[styles.summaryBox, { backgroundColor: theme.card }]}>
                      {Array.isArray(alert.summary) ? (
                        alert.summary.map((line, idx) => (
                          <View key={idx} style={styles.bulletRow}>
                            <Text style={[styles.bulletDot, { color: theme.accentRiceText }]}>•</Text>
                            <Text style={[styles.bulletText, { color: theme.text }]}>{line}</Text>
                          </View>
                        ))
                      ) : (
                        <Text style={[styles.bulletText, { color: theme.text }]}>
                          {String(alert.summary)}
                        </Text>
                      )}
                    </View>
                  ) : null}
                </View>
                {/* 리스트 6번째 항목 뒤에만 슬림 1줄 배너 광고 1개 */}
                {index === 5 ? <InlineBannerAd /> : null}
                </React.Fragment>
              );
            })}
          </View>
        )}
      </Card>

      <Card>
        <CardHead title="다가오는 일정 메모" meta="예정 순" />
        {visibleSchedules.length === 0 ? (
          <EmptyBox text="모니터링 중인 게임의 예정 일정이 없어요." />
        ) : (
          <View style={{ gap: 6 }}>
            {visibleSchedules.map(s => {
              const isPast = s.at ? Date.parse(s.at) < Date.now() : false;
              return (
                <View
                  key={s.id}
                  style={[styles.row, { backgroundColor: theme.fill, opacity: isPast ? 0.55 : 1 }]}
                >
                  <View style={styles.rowTop}>
                    <Badge label={`${kindLabel(s.kind)} · ${s.status}`} tone={s.tone} />
                    <Text style={[styles.meta, { color: theme.quiet }]} numberOfLines={1}>
                      {s.game} · {s.time}
                    </Text>
                  </View>
                  <Text style={[styles.title, { color: theme.text }]}>{s.title}</Text>
                  {s.detail ? (
                    <Text style={[styles.detail, { color: theme.quiet }]}>{s.detail}</Text>
                  ) : null}
                  {isValidHttpUrl(s.url) ? (
                    <Pressable
                      onPress={() => onOpenUrl(s.url as string)}
                      accessibilityRole="link"
                      hitSlop={6}
                      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, marginTop: 2 })}
                    >
                      <Text style={[styles.linkText, { color: theme.text }]}>관련 공지 ›</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}

        <View style={[styles.syncBar, { borderTopColor: theme.border }]}>
          <Text style={[styles.syncText, { color: theme.quiet }]}>{syncNote}</Text>
          <PillButton
            label={refreshing ? '새로고침 중…' : '지금 새로고침'}
            variant="primary"
            onPress={onRefresh}
            disabled={refreshing}
          />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  meta: {
    fontSize: 12,
    flexShrink: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  detail: {
    fontSize: 12,
    lineHeight: 17,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 4,
  },
  summaryBtn: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  linkText: {
    fontSize: 12,
    fontWeight: '700',
  },
  summaryBox: {
    marginTop: 6,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 5,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  bulletDot: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '700',
  },
  bulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  syncBar: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  syncText: {
    flex: 1,
    minWidth: 170,
    fontSize: 12,
    lineHeight: 17,
  },
});
