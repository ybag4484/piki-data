import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { RADIUS, useAppTheme } from '../theme';
import type { CouponItem, GameConfig } from '../types';
import { formatShortDateTime, isCouponExpired, sortCoupons } from '../utils';
import { Badge, Card, CardHead, Chip, EmptyBox, IconButton, PillButton } from './ui';

interface CouponsTabProps {
  coupons: CouponItem[];
  games: GameConfig[];
  onAddCoupon: (game: string, code: string, reward: string) => void;
  onToggleUsed: (id: string) => void;
  onDeleteCoupon: (id: string) => void;
  onCopyCode: (code: string) => void;
  showToast: (message: string) => void;
}

export function CouponsTab({
  coupons,
  games,
  onAddCoupon,
  onToggleUsed,
  onDeleteCoupon,
  onCopyCode,
  showToast,
}: CouponsTabProps) {
  const theme = useAppTheme();
  const [selectedGame, setSelectedGame] = useState<string>('');
  const [code, setCode] = useState('');
  const [reward, setReward] = useState('');

  const gameOptions = useMemo(() => {
    const names = games.map(g => g.name);
    return names.length > 0 ? [...names, '기타 게임'] : ['기타 게임'];
  }, [games]);

  useEffect(() => {
    if (!gameOptions.includes(selectedGame)) {
      setSelectedGame(gameOptions[0]);
    }
  }, [gameOptions, selectedGame]);

  const sorted = useMemo(() => sortCoupons(coupons), [coupons]);
  const usableCount = useMemo(
    () => coupons.filter(c => !c.used && !isCouponExpired(c)).length,
    [coupons],
  );

  const handleSave = () => {
    const clean = code.trim().toUpperCase();
    if (!clean) {
      showToast('쿠폰 코드를 입력해 주세요');
      return;
    }
    onAddCoupon(selectedGame || '기타 게임', clean, reward.trim());
    setCode('');
    setReward('');
  };

  return (
    <View style={{ gap: 14 }}>
      <Card>
        <CardHead title="쿠폰 코드 직접 저장" meta="코드 눌러 복사" />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingBottom: 2 }}
        >
          {gameOptions.map(name => (
            <Chip
              key={name}
              label={name}
              active={selectedGame === name}
              small
              height={36}
              onPress={() => setSelectedGame(name)}
            />
          ))}
        </ScrollView>

        <TextInput
          value={code}
          onChangeText={setCode}
          placeholder="쿠폰 코드 (예: SOLXMAS2026)"
          placeholderTextColor={theme.faint}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={40}
          style={[styles.input, { backgroundColor: theme.fill, color: theme.text }]}
        />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={reward}
            onChangeText={setReward}
            placeholder="보상 / 만료일 메모 (선택)"
            placeholderTextColor={theme.faint}
            maxLength={80}
            style={[styles.input, { backgroundColor: theme.fill, color: theme.text, flex: 1 }]}
          />
          <PillButton label="저장" variant="primary" onPress={handleSave} style={{ height: 44, paddingHorizontal: 18 }} />
        </View>
      </Card>

      <Card>
        <CardHead title="저장된 쿠폰" meta={`사용 가능 ${usableCount} / 전체 ${coupons.length}`} />
        {sorted.length === 0 ? (
          <EmptyBox text="아직 저장된 쿠폰이 없어요. 새 쿠폰이 뜨면 서버가 여기에 넣어 두거나, 위에서 직접 추가할 수 있어요." />
        ) : (
          <View style={{ gap: 6 }}>
            {sorted.map(c => {
              const expired = isCouponExpired(c);
              const badgeLabel = expired
                ? `${c.game} · 마감 지남`
                : c.used
                  ? `${c.game} · 사용 완료`
                  : c.game;
              const badgeTone = expired ? 'red' : c.used ? 'neutral' : 'green';
              return (
                <View
                  key={c.id}
                  style={[
                    styles.couponRow,
                    { backgroundColor: theme.fill, opacity: c.used ? 0.56 : 1 },
                  ]}
                >
                  <Pressable
                    onPress={() => onToggleUsed(c.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: c.used }}
                    accessibilityLabel={`${c.code} 사용 완료 표시`}
                    style={styles.checkHit}
                  >
                    <View
                      style={[
                        styles.checkBox,
                        {
                          borderColor: c.used ? theme.key : theme.quiet,
                          backgroundColor: c.used ? theme.key : 'transparent',
                        },
                      ]}
                    >
                      {c.used ? (
                        <Text style={{ color: theme.onKey, fontSize: 12, fontWeight: '700', lineHeight: 15 }}>
                          ✓
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>

                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View style={styles.couponTop}>
                      <Badge label={badgeLabel} tone={badgeTone} />
                      <Pressable
                        onPress={() => onCopyCode(c.code)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`${c.code} 복사`}
                      >
                        <Text style={[styles.couponCode, { color: c.used ? theme.quiet : theme.text }]}>
                          {c.code}
                        </Text>
                      </Pressable>
                    </View>
                    {c.reward ? (
                      <Text style={{ fontSize: 12, color: theme.quiet, lineHeight: 17 }}>
                        {c.reward}
                      </Text>
                    ) : null}
                    {c.expiresAt ? (
                      <Text style={{ fontSize: 12, color: expired ? theme.red : theme.quiet, lineHeight: 17 }}>
                        {expired ? '마감 지남 · ' : '마감 '}
                        {formatShortDateTime(c.expiresAt)}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.couponActions}>
                    <PillButton
                      label="복사"
                      variant="card"
                      onPress={() => onCopyCode(c.code)}
                      accessibilityLabel={`${c.code} 복사`}
                    />
                    <IconButton
                      glyph="×"
                      size={36}
                      glyphSize={15}
                      background={theme.card}
                      onPress={() => onDeleteCoupon(c.id)}
                      accessibilityLabel={`${c.code} 삭제`}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    height: 44,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  couponRow: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkHit: {
    width: 32,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  couponTop: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  couponCode: {
    fontFamily: 'monospace',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  couponActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
});
