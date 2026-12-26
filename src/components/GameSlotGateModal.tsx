import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FREE_GAME_SLOTS } from '../services/rewardedQuota';
import { RADIUS, useAppTheme } from '../theme';
import { IconButton, PillButton } from './ui';

/**
 * 게임 등록 슬롯 안내 모달
 * - 5개까지는 무료로 바로 추가
 * - 6번째 게임부터는 게임 1개를 추가할 때마다 보상형 광고 1회 시청 후 추가
 */
export function GameSlotGateModal({
  visible,
  gameName,
  currentCount,
  onCancel,
  onWatchAd,
}: {
  visible: boolean;
  gameName: string;
  currentCount: number;
  onCancel: () => void;
  onWatchAd: () => void;
}) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="닫기" />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.card,
              paddingBottom: 18 + Math.max(insets.bottom - 8, 0),
              shadowColor: theme.shadow,
            },
          ]}
        >
          <View style={styles.head}>
            <Text style={[styles.title, { color: theme.text }]}>게임 슬롯이 가득 찼어요</Text>
            <IconButton
              glyph="×"
              size={40}
              glyphSize={18}
              background={theme.fill}
              onPress={onCancel}
              accessibilityLabel="닫기"
            />
          </View>

          <View style={[styles.countRow, { backgroundColor: theme.fill }]}>
            <Text style={{ color: theme.quiet, fontSize: 12, fontWeight: '700' }}>무료 슬롯</Text>
            <Text style={{ color: theme.text, fontSize: 20, fontWeight: '800' }}>
              {Math.min(currentCount, FREE_GAME_SLOTS)}/{FREE_GAME_SLOTS}
            </Text>
            <Text style={{ color: theme.quiet, fontSize: 12, fontWeight: '700' }}>
              · 추가하려는 게임: <Text style={{ color: theme.accentRiceText }}>{gameName}</Text>
            </Text>
          </View>

          <Text style={[styles.desc, { color: theme.quiet }]}>
            게임은 <Text style={{ color: theme.text, fontWeight: '700' }}>{FREE_GAME_SLOTS}개까지 무료</Text>로
            바로 추가할 수 있어요. {FREE_GAME_SLOTS + 1}번째 게임부터는 게임 1개를 추가할 때마다{' '}
            <Text style={{ color: theme.text, fontWeight: '700' }}>보상형 광고 1회</Text>를 시청하면 추가돼요.
          </Text>

          <Text style={[styles.note, { color: theme.faint }]}>
            이미 추가한 게임을 조정하거나 빼는 건 자유롭게 할 수 있어요. 전면광고·앱오프닝 광고는 없어요.
          </Text>

          <PillButton label="광고 보고 추가하기" variant="primary" onPress={onWatchAd} style={{ height: 48 }} />
          <PillButton label="취소" variant="card" onPress={onCancel} style={{ height: 42 }} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    borderRadius: RADIUS.hero,
    padding: 18,
    gap: 12,
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    flex: 1,
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    borderRadius: RADIUS.lg,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  desc: {
    fontSize: 13,
    lineHeight: 19,
  },
  note: {
    fontSize: 11.5,
    lineHeight: 16,
  },
});
