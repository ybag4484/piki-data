import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputInstance,
  View,
} from 'react-native';

import barotemRaw from '../data/barotemGames.json';
import { RADIUS, useAppTheme } from '../theme';
import type { BarotemData, GameConfig } from '../types';
import { barotemUrl, isNumericId, matchesGameQuery } from '../utils';
import { Badge, Card, CardHead, Chip, EmptyBox, IconButton, PillButton, Toggle } from './ui';

const BAROTEM = barotemRaw as unknown as BarotemData;
const HOT_RANK_MAP = new Map<string, number>((BAROTEM.hot || []).map(h => [String(h.id), h.rank]));
const GROUP_ORDER = [
  'HOT', '전체', 'ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ', '1~A',
];
const PAGE_SIZE = 60;

type ToggleField = 'maint' | 'live' | 'coupon';

const TOGGLE_ROWS: Array<{ field: ToggleField; label: string; hint: string }> = [
  { field: 'maint', label: '점검 알림', hint: '정기·임시·연장 · 시작/종료' },
  { field: 'live', label: '라이브 방송 알림', hint: '디렉터 소통·쇼케이스 · 내용 요약' },
  { field: 'coupon', label: '쿠폰 알림', hint: '신규 쿠폰 코드 즉시 알림' },
];

interface GamesTabProps {
  games: GameConfig[];
  onAddGame: (name: string, barotemId?: string) => void;
  onRemoveGame: (id: string) => void;
  onToggleGame: (id: string, field: ToggleField) => void;
  focusSearchKey: number;
  showToast: (message: string) => void;
  onOpenUrl: (url: string) => void;
  pushEnabled: boolean;
  pushBusy: boolean;
  pushMessage: string;
  onEnablePush: () => void;
  apiConfigured: boolean;
}

function MiniPill({ label, on }: { label: string; on: boolean }) {
  const theme = useAppTheme();
  return (
    <View
      style={{
        paddingHorizontal: 6,
        paddingVertical: 3,
        borderRadius: RADIUS.pill,
        backgroundColor: on ? theme.key : theme.card,
      }}
    >
      <Text
        style={{
          fontSize: 11,
          fontWeight: '700',
          lineHeight: 13,
          color: on ? theme.onKey : theme.quiet,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

export function GamesTab({
  games,
  onAddGame,
  onRemoveGame,
  onToggleGame,
  focusSearchKey,
  showToast,
  onOpenUrl,
  pushEnabled,
  pushBusy,
  pushMessage,
  onEnablePush,
  apiConfigured,
}: GamesTabProps) {
  const theme = useAppTheme();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('HOT');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const searchRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (focusSearchKey > 0) {
      setTimeout(() => searchRef.current?.focus(), 120);
    }
  }, [focusSearchKey]);

  // ----- 내 알림 게임 -----
  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (pendingDeleteId === id) setPendingDeleteId(null);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // ----- 바로템 전체 게임 -----
  const source = useMemo(() => {
    const q = query.trim();
    const toItem = (g: { id: string; name: string }) => ({
      id: g.id,
      name: g.name,
      rank: HOT_RANK_MAP.get(String(g.id)),
    });
    if (q) {
      return (BAROTEM.games || []).filter(g => matchesGameQuery(g.name, q)).map(toItem);
    }
    if (group === 'HOT') {
      return (BAROTEM.hot || []).map(h => ({ id: h.id, name: h.name, rank: h.rank }));
    }
    if (group === '전체') {
      return (BAROTEM.games || []).map(toItem);
    }
    return (BAROTEM.games || []).filter(g => g.group === group).map(toItem);
  }, [query, group]);

  const dirMeta = query.trim()
    ? `검색 결과 ${source.length}개`
    : group === 'HOT'
      ? `HOT ${source.length}개 · ${BAROTEM.fetchedAt} 기준`
      : `${source.length}개 / 전체 ${(BAROTEM.games || []).length}개`;

  const shown = source.slice(0, limit);
  const remain = source.length - shown.length;

  const addByName = (rawName: string, barotemId?: string) => {
    const name = rawName.trim();
    if (!name) return;
    if (games.some(g => g.name.toLowerCase() === name.toLowerCase())) {
      showToast('이미 추가된 게임이에요');
      return;
    }
    onAddGame(name, barotemId);
    showToast(`${name} 추가했어요`);
  };

  const toggleDirectoryItem = (item: { id: string; name: string }) => {
    const existing = games.find(
      g =>
        String(g.barotemId || '') === String(item.id) ||
        g.name.toLowerCase() === item.name.toLowerCase(),
    );
    if (existing) {
      onRemoveGame(existing.id);
      showToast(`${item.name} 뺐어요`);
    } else {
      addByName(item.name, isNumericId(item.id) ? item.id : undefined);
    }
  };

  const submitSearch = () => {
    const q = query.trim();
    if (!q) return;
    const exact = (BAROTEM.games || []).find(g => g.name.toLowerCase() === q.toLowerCase());
    if (exact) {
      addByName(exact.name, exact.id);
      setQuery('');
      setLimit(PAGE_SIZE);
    }
  };

  const addCustom = () => {
    const val = query.trim();
    if (!val) {
      showToast('게임 이름을 먼저 입력해 주세요');
      searchRef.current?.focus();
      return;
    }
    addByName(val);
    setQuery('');
    setLimit(PAGE_SIZE);
  };

  const selectedNames = useMemo(() => new Set(games.map(g => g.name.toLowerCase())), [games]);
  const selectedBIds = useMemo(
    () => new Set(games.map(g => String(g.barotemId || '')).filter(Boolean)),
    [games],
  );

  return (
    <View style={{ gap: 14 }}>
      {/* ---------------- 내 알림 게임 ---------------- */}
      <Card>
        <CardHead title="내 알림 게임" meta={`${games.length}개 선택됨 · 눌러서 세부 설정`} />
        {games.length === 0 ? (
          <EmptyBox text="아직 선택된 게임이 없어요. 아래 바로템 전체 게임에서 탭해서 추가해 주세요." />
        ) : (
          <View style={{ gap: 6 }}>
            {games.map(g => {
              const isOpen = expandedIds.has(g.id) || pendingDeleteId === g.id;
              return (
                <View
                  key={g.id}
                  style={[styles.myGameItem, { backgroundColor: theme.fill }]}
                >
                  <Pressable
                    onPress={() => toggleExpand(g.id)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    style={({ pressed }) => [styles.myGameHead, { opacity: pressed ? 0.72 : 1 }]}
                  >
                    <Text style={[styles.myGameTitle, { color: theme.text }]} numberOfLines={1}>
                      {g.name}
                    </Text>
                    <View style={styles.myGameRight}>
                      <View style={styles.pillRow}>
                        <MiniPill label="점검" on={g.maint} />
                        <MiniPill label="라이브" on={g.live} />
                        <MiniPill label="쿠폰" on={g.coupon} />
                      </View>
                      <Text
                        style={[
                          styles.chevron,
                          { color: theme.quiet },
                          isOpen ? { transform: [{ rotate: '90deg' }] } : null,
                        ]}
                      >
                        ›
                      </Text>
                    </View>
                  </Pressable>

                  {isOpen ? (
                    <View style={[styles.myGameDetail, { borderTopColor: theme.border }]}>
                      {TOGGLE_ROWS.map(row => (
                        <View key={row.field} style={styles.toggleRow}>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={[styles.toggleLabel, { color: theme.text }]}>
                              {row.label}
                            </Text>
                            <Text style={[styles.toggleHint, { color: theme.quiet }]}>
                              {row.hint}
                            </Text>
                          </View>
                          <Toggle
                            value={g[row.field]}
                            onValueChange={() => onToggleGame(g.id, row.field)}
                            accessibilityLabel={`${g.name} ${row.label}`}
                          />
                        </View>
                      ))}

                      <View style={styles.detailFoot}>
                        {pendingDeleteId === g.id ? (
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            <PillButton
                              label="취소"
                              variant="card"
                              onPress={() => setPendingDeleteId(null)}
                            />
                            <PillButton
                              label="목록에서 삭제"
                              variant="danger"
                              onPress={() => {
                                onRemoveGame(g.id);
                                setPendingDeleteId(null);
                                setExpandedIds(prev => {
                                  const next = new Set(prev);
                                  next.delete(g.id);
                                  return next;
                                });
                                showToast('게임을 목록에서 뺐어요');
                              }}
                            />
                          </View>
                        ) : (
                          <PillButton
                            label="게임 삭제"
                            variant="card"
                            onPress={() => setPendingDeleteId(g.id)}
                          />
                        )}
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </Card>

      {/* ---------------- 바로템 전체 게임 ---------------- */}
      <Card>
        <CardHead title="바로템 전체 게임" meta={dirMeta} />

        <View style={styles.searchRow}>
          <TextInput
            ref={searchRef}
            value={query}
            onChangeText={text => {
              setQuery(text);
              setLimit(PAGE_SIZE);
            }}
            onSubmitEditing={submitSearch}
            returnKeyType="search"
            placeholder="게임 이름 검색 (예: 리니지, 오딘, 아이온2)"
            placeholderTextColor={theme.faint}
            maxLength={40}
            autoCorrect={false}
            style={[
              styles.input,
              { backgroundColor: theme.fill, color: theme.text },
            ]}
          />
          <PillButton label="직접 추가" variant="ghost" onPress={addCustom} />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingBottom: 2 }}
        >
          {GROUP_ORDER.map(grp => {
            const label = grp === 'HOT' ? 'HOT 10' : grp;
            const active = !query.trim() && group === grp;
            return (
              <Chip
                key={grp}
                label={label}
                active={active}
                small
                onPress={() => {
                  setGroup(grp);
                  setQuery('');
                  setLimit(PAGE_SIZE);
                }}
              />
            );
          })}
        </ScrollView>

        {shown.length === 0 ? (
          <EmptyBox text="일치하는 게임이 없어요. 위 직접 추가 버튼으로 추가할 수 있어요." />
        ) : (
          <View style={{ gap: 6 }}>
            {shown.map(item => {
              const added =
                selectedBIds.has(String(item.id)) || selectedNames.has(item.name.toLowerCase());
              const link = barotemUrl(item.id);
              return (
                <View key={`${item.id}-${item.name}`} style={[styles.dirRow, { backgroundColor: theme.fill }]}>
                  <View style={styles.dirInfo}>
                    {item.rank ? <Badge label={`HOT ${item.rank}`} tone="amber" /> : null}
                    <Text style={[styles.dirName, { color: theme.text }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                  </View>
                  <View style={styles.dirActions}>
                    {link ? (
                      <IconButton
                        glyph="↗"
                        size={38}
                        glyphSize={15}
                        background={theme.card}
                        onPress={() => onOpenUrl(link)}
                        accessibilityLabel={`${item.name} 바로템 보기`}
                      />
                    ) : null}
                    <PillButton
                      label={added ? '추가됨' : '추가'}
                      variant={added ? 'card' : 'primary'}
                      onPress={() => toggleDirectoryItem(item)}
                      accessibilityLabel={`${item.name} ${added ? '빼기' : '추가'}`}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {remain > 0 ? (
          <PillButton
            label={`더 보기 (${remain}개 남음)`}
            variant="ghost"
            onPress={() => setLimit(prev => prev + PAGE_SIZE)}
            style={{ height: 44 }}
          />
        ) : null}
      </Card>

      {/* ---------------- 푸시 알림 ---------------- */}
      <Card>
        <CardHead title="푸시 알림" meta={pushEnabled ? '켜짐' : '꺼짐'} />
        <Text style={[styles.pushDesc, { color: theme.quiet }]}>
          게임별 점검·라이브·쿠폰 스위치를 켜 두면, 서버가 새 소식을 확인했을 때 푸시로 알려 드려요.
          {apiConfigured
            ? ''
            : ' 지금은 서버 주소가 설정되지 않아 앱 안 알림판에만 표시돼요.'}
        </Text>
        {pushMessage ? (
          <Text style={[styles.pushMsg, { color: theme.faint }]}>{pushMessage}</Text>
        ) : null}
        <PillButton
          label={
            pushBusy ? '연결 중…' : pushEnabled ? '푸시 토큰 다시 등록' : '푸시 알림 켜기'
          }
          variant="primary"
          disabled={pushBusy}
          onPress={onEnablePush}
          style={{ height: 44 }}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  myGameItem: {
    borderRadius: RADIUS.md,
    overflow: 'hidden',
  },
  myGameHead: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  myGameTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
    minWidth: 0,
  },
  myGameRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chevron: {
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 20,
  },
  myGameDetail: {
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  toggleRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  toggleLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  toggleHint: {
    fontSize: 12,
    marginTop: 1,
  },
  detailFoot: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingTop: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    fontSize: 14,
    minWidth: 0,
  },
  dirRow: {
    minHeight: 48,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dirInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  dirName: {
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  dirActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  pushDesc: {
    fontSize: 13,
    lineHeight: 19,
  },
  pushMsg: {
    fontSize: 12,
    lineHeight: 17,
  },
});
