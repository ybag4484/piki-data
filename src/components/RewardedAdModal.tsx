import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  REWARDED_PREVIEW_MESSAGE,
  isRewardedPreviewMode,
  showRewardedAd,
  type RewardedAdOutcome,
} from '../services/rewardedAd';
import { RADIUS, useAppTheme } from '../theme';
import { IconButton, PillButton } from './ui';

/**
 * 보상형 광고 — Expo Go 미리보기용 시뮬레이션 모달
 * - 실제 빌드에서는 AdMob Rewarded 광고가 표시되고, 이 모달은 쓰이지 않습니다.
 * - 미리보기에서는 3초 카운트다운 후 "보상 받기"로 동일한 보상 흐름을 검증할 수 있어요.
 */
export function RewardedAdPreviewModal({
  visible,
  title,
  subtitle,
  onClose,
  onReward,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onReward: () => void;
}) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const [remaining, setRemaining] = useState(3);

  useEffect(() => {
    if (!visible) return;
    setRemaining(3);
    const timer = setInterval(() => {
      setRemaining(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [visible]);

  const ready = remaining <= 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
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
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.eyebrow, { color: theme.accentRiceText }]}>광고 · 보상형 (미리보기)</Text>
              <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
              {subtitle ? (
                <Text style={[styles.subtitle, { color: theme.quiet }]}>{subtitle}</Text>
              ) : null}
            </View>
            <IconButton
              glyph="×"
              size={40}
              glyphSize={18}
              background={theme.fill}
              onPress={onClose}
              accessibilityLabel="광고 닫기"
            />
          </View>

          <View style={[styles.adBox, { backgroundColor: theme.heroBg }]}>
            <Text style={{ color: theme.heroQuiet, fontSize: 12, fontWeight: '700' }}>
              {ready ? '광고 시청 완료' : '광고 재생 중…'}
            </Text>
            <Text style={{ color: theme.heroText, fontSize: 34, fontWeight: '800' }}>
              {ready ? '✓' : remaining}
            </Text>
            <Text style={{ color: theme.heroQuiet, fontSize: 11.5, textAlign: 'center', lineHeight: 16 }}>
              실제 앱 빌드에서는 Google AdMob 보상형 광고가 이 자리에 표시돼요.
            </Text>
          </View>

          <View style={[styles.noticeBox, { backgroundColor: theme.accentRiceBg }]}>
            <Text style={[styles.noticeText, { color: theme.accentRiceText }]}>
              {REWARDED_PREVIEW_MESSAGE}
            </Text>
          </View>

          <PillButton
            label={ready ? '보상 받기' : `광고 시청 중… ${remaining}초`}
            variant="primary"
            onPress={onReward}
            disabled={!ready}
            style={{ height: 48 }}
          />
          <PillButton label="보상 없이 닫기" variant="card" onPress={onClose} style={{ height: 42 }} />
        </View>
      </View>
    </Modal>
  );
}

/**
 * 보상형 광고를 요청하는 공용 훅
 * - 네이티브 빌드: `showRewardedAd()` 실행 → 보상 시 `onReward`
 * - Expo Go 미리보기: 시뮬레이션 모달을 띄우고 "보상 받기" 시 `onReward`
 * 반환값의 `modal` 을 컴포넌트 트리에 렌더하면 됩니다.
 */
export function useRewardedAd({
  onReward,
  showToast,
  previewTitle = '광고 시청 (미리보기)',
  previewSubtitle,
}: {
  onReward: (outcome: RewardedAdOutcome) => void | Promise<void>;
  showToast: (message: string) => void;
  previewTitle?: string;
  previewSubtitle?: string;
}) {
  const [previewVisible, setPreviewVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const onRewardRef = useRef(onReward);
  const showToastRef = useRef(showToast);
  onRewardRef.current = onReward;
  showToastRef.current = showToast;

  const requestAd = useCallback(async () => {
    if (isRewardedPreviewMode()) {
      setPreviewVisible(true);
      return;
    }
    setBusy(true);
    try {
      const outcome = await showRewardedAd();
      if (outcome.rewarded) {
        await onRewardRef.current(outcome);
      } else if (outcome.message) {
        showToastRef.current(outcome.message);
      }
    } catch (err) {
      showToastRef.current(err instanceof Error ? err.message : '광고를 표시하지 못했어요');
    } finally {
      setBusy(false);
    }
  }, []);

  const handlePreviewReward = useCallback(() => {
    setPreviewVisible(false);
    void onRewardRef.current({
      rewarded: true,
      simulated: true,
      message: REWARDED_PREVIEW_MESSAGE,
    });
  }, []);

  const modal = (
    <RewardedAdPreviewModal
      visible={previewVisible}
      title={previewTitle}
      subtitle={previewSubtitle}
      onClose={() => setPreviewVisible(false)}
      onReward={handlePreviewReward}
    />
  );

  return { requestAd, busy, modal };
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
    alignItems: 'flex-start',
    gap: 10,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    marginTop: 2,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  adBox: {
    borderRadius: RADIUS.lg,
    minHeight: 150,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 8,
  },
  noticeBox: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  noticeText: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
});
