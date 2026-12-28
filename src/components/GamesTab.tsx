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

import supportedRaw from '../data/supportedGames.json';
import { RADIUS, useAppTheme } from '../theme';
import type { GameConfig, SupportedGamesData } from '../types';
import { barotemUrl, isNumericId, matchesGameQuery } from '../utils';
import { Badge, Card, CardHead, Chip, EmptyBox, IconButton, PillButton, Toggle } from './ui';

const DIRECTORY = supportedRaw as unknown as SupportedGamesData;
const DIRECTORY_GAMES = DIRECTORY.games || [];
const CHOSUNG_ORDER = ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ', '1~A'];
const GROUP_ORDER = [
  '전체',
  ...CHOSUNG_ORDER.filter(g => DIRECTORY_GAMES.some(item => item.group === g)),
];

type ToggleField = 'maint' | 'live' | 'coupon';

const TOGGLE_ROWS: Array<{ field: ToggleField; label: string; hint: string }> = [
  { field: 'maint', label: '점검 알림', hint: '정기·임시·연장 · 시작/종료' },
  { field: 'live', label: '라이브 방송 알림', hint: '디렉터 소통·쇼케이스 · 내용 요약' },
  { field: 'coupon', label: '쿠폰 알림', hint: '신규 쿠폰 코드 즉시 알림' },
];

interface GamesTabProps {
  games: GameConfig[];
  /** true = 바로 추가됨 / false = 중복이거나 보상형 광고 안내 대기(6번째 이후) */
  onAddGame: (name: string, barotemId?: string) => boolean;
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
  const [group, setGroup] = useState('전체');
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

  // ----- 자동 수집 게임 (backend/games_registry.json 의 live/partial 21개) -----
  const source = useMemo(() => {
    const q = query.trim();
    if (q) {
      return DIRECTORY_GAMES.filter(g => matchesGameQuery(g.name, q));
    }
    if (group === '전체') {
      return DIRECTORY_GAMES;
    }
    return DIRECTORY_GAMES.filter(g => g.group === group);
  }, [query, group]);

  const dirMeta = query.trim()
    ? `검색 결과 ${source.length}개`
    : group === '전체'
      ? `자동 수집 ${source.length}개 · 10분마다 확인`
      : `${source.length}개 / 전체 ${DIRECTORY_GAMES.length}개`;

  const shown = source;

  const addByName = (rawName: string, barotemId?: string) => {
    const name = rawName.trim();
    if (!name) return;
    if (games.some(g => g.name.toLowerCase() === name.toLowerCase())) {
      showToast('이미 추가된 게임이에요');
      return;
    }
    const added = onAddGame(name, barotemId);
    if (added) showToast(`${name} 추가했어요`);
    // false 인 경우: App 이 6번째 이후 슬롯 안내(보상형 광고) 모달을 띄웁니다.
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
    const exact = DIRECTORY_GAMES.find(g => g.name.toLowerCase() === q.toLowerCase());
    if (exact) {
      addByName(exact.name, exact.id);
      setQuery('');
    } else if (source.length === 0) {
      showToast('자동 수집 중인 게임 목록에 없는 게임이에요');
    }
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
          <EmptyBox text="아직 선택된 게임이 없어요. 아래 자동 수집 게임에서 탭해서 추가해 주세요." />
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

      {/* ---------------- 자동 수집 게임 ---------------- */}
      <Card>
        <CardHead title="자동 수집 게임" meta={dirMeta} />

        <View style={styles.searchRow}>
          <TextInput
            ref={searchRef}
            value={query}
            onChangeText={text => {
              setQuery(text);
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
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingBottom: 2 }}
        >
          {GROUP_ORDER.map(grp => {
            const active = !query.trim() && group === grp;
            return (
              <Chip
                key={grp}
                label={grp === '전체' ? `전체 ${DIRECTORY_GAMES.length}` : grp}
                active={active}
                small
                onPress={() => {
                  setGroup(grp);
                  setQuery('');
                }}
              />
            );
          })}
        </ScrollView>

        {shown.length === 0 ? (
          <EmptyBox text="일치하는 자동 수집 게임이 없어요. 10분마다 자동 확인되는 게임만 목록에 나와요." />
        ) : (
          <View style={{ gap: 6 }}>
            {shown.map(item => {
              const added =
                selectedBIds.has(String(item.id)) || selectedNames.has(item.name.toLowerCase());
              const link = barotemUrl(item.id);
              return (
                <View key={`${item.id}-${item.name}`} style={[styles.dirRow, { backgroundColor: theme.fill }]}>
                  <View style={styles.dirInfo}>
                    {item.status === 'partial' ? <Badge label="일부 수집" tone="amber" /> : null}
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
