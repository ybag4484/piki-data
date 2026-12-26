import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  PUSH_KINDS,
  PUSH_KIND_LABEL,
  describeQuiet,
  shiftHm,
} from '../services/settings';
import type { PushTransport } from '../services/push';
import { RADIUS, useAppTheme } from '../theme';
import type { PushKind, PushSettings } from '../types';
import { IconButton, PillButton, Toggle } from './ui';

interface SettingsModalProps {
  visible: boolean;
  onClose: () => void;
  settings: PushSettings;
  onChangeSettings: (next: PushSettings) => void;
  pushTransport: PushTransport;
  subscribedTopicCount: number;
  appVersion: string;
  onOpenPrivacy: () => void;
  onClearCache: () => void;
  onRefreshNow: () => void;
  refreshing: boolean;
  showToast: (message: string) => void;
}

const KIND_HINT: Record<PushKind, string> = {
  maint: '정기·임시·연장 · 시작/종료',
  live: '디렉터 소통·쇼케이스 · 내용 요약',
  coupon: '신규 쿠폰 코드 즉시 알림',
};

const TIME_STEP_MINUTES = 30;

function TimeRow({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  const theme = useAppTheme();
  return (
    <View style={styles.timeRow}>
      <Text style={[styles.hint, { color: theme.quiet, width: 36 }]}>{label}</Text>
      <View style={styles.stepper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} 30분 앞당기기`}
          disabled={disabled}
          onPress={() => onChange(shiftHm(value, -TIME_STEP_MINUTES))}
          style={({ pressed }) => [
            styles.stepBtn,
            { backgroundColor: theme.fill, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
          ]}
        >
          <Text style={[styles.stepGlyph, { color: theme.text }]}>−</Text>
        </Pressable>
        <View style={[styles.timeValue, { backgroundColor: theme.fillStrong }]}>
          <Text style={[styles.timeText, { color: theme.text }]}>{value}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} 30분 늦추기`}
          disabled={disabled}
          onPress={() => onChange(shiftHm(value, TIME_STEP_MINUTES))}
          style={({ pressed }) => [
            styles.stepBtn,
            { backgroundColor: theme.fill, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
          ]}
        >
          <Text style={[styles.stepGlyph, { color: theme.text }]}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function SettingsModal({
  visible,
  onClose,
  settings,
  onChangeSettings,
  pushTransport,
  subscribedTopicCount,
  appVersion,
  onOpenPrivacy,
  onClearCache,
  onRefreshNow,
  refreshing,
  showToast,
}: SettingsModalProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  const patch = (next: Partial<PushSettings>) => onChangeSettings({ ...settings, ...next });
  const kindsEnabled = settings.pushEnabled;

  const toggleKind = (kind: PushKind) => {
    if (!kindsEnabled) {
      showToast('푸시 알림 전체를 먼저 켜 주세요');
      return;
    }
    patch({ kinds: { ...settings.kinds, [kind]: !settings.kinds[kind] } });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="설정 닫기" />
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
            <Text style={[styles.title, { color: theme.text }]}>⚙️ 설정</Text>
            <IconButton
              glyph="×"
              size={40}
              glyphSize={18}
              background={theme.fill}
              onPress={onClose}
              accessibilityLabel="설정 닫기"
            />
          </View>

          <ScrollView
            style={{ maxHeight: 520 }}
            contentContainerStyle={{ gap: 12, paddingBottom: 4 }}
            showsVerticalScrollIndicator={false}
          >
            {/* ---------------- 푸시 알림 ---------------- */}
            <View style={[styles.section, { backgroundColor: theme.fill }]}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>푸시 알림</Text>
              <View style={styles.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.rowLabel, { color: theme.text }]}>푸시 알림 전체</Text>
                  <Text style={[styles.hint, { color: theme.quiet }]}>
                    {settings.pushEnabled ? '새 소식을 푸시로 받아요' : '모든 푸시를 끄고 받지 않아요'}
                  </Text>
                </View>
                <Toggle
                  value={settings.pushEnabled}
                  onValueChange={() => patch({ pushEnabled: !settings.pushEnabled })}
                  accessibilityLabel="푸시 알림 전체"
                />
              </View>

              <View style={[styles.divider, { backgroundColor: theme.border }]} />

              {PUSH_KINDS.map(kind => {
                const on = settings.kinds[kind];
                return (
                  <View
                    key={kind}
                    style={[styles.row, { opacity: kindsEnabled ? 1 : 0.42 }]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.rowLabel, { color: theme.text }]}>
                        {PUSH_KIND_LABEL[kind]} 푸시
                      </Text>
                      <Text style={[styles.hint, { color: theme.quiet }]}>{KIND_HINT[kind]}</Text>
                    </View>
                    <Toggle
                      value={kindsEnabled && on}
                      onValueChange={() => toggleKind(kind)}
                      accessibilityLabel={`${PUSH_KIND_LABEL[kind]} 푸시`}
                    />
                  </View>
                );
              })}

              <Text style={[styles.footNote, { color: theme.faint }]}>
                {pushTransport === 'fcm'
                  ? `FCM 토픽 구독 ${subscribedTopicCount}개 연결됨 · piki_{게임}_{종류}`
                  : 'Expo Go 미리보기: 구독 상태를 기기에 저장해요. APK·개발 빌드에서 실제 FCM 구독이 연결돼요.'}
              </Text>
            </View>

            {/* ---------------- 방해금지 시간 ---------------- */}
            <View style={[styles.section, { backgroundColor: theme.fill }]}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>방해금지 시간</Text>
              <View style={styles.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.rowLabel, { color: theme.text }]}>조용한 시간</Text>
                  <Text style={[styles.hint, { color: theme.quiet }]}>{describeQuiet(settings)}</Text>
                </View>
                <Toggle
                  value={settings.quietEnabled}
                  onValueChange={() => patch({ quietEnabled: !settings.quietEnabled })}
                  accessibilityLabel="방해금지 시간"
                />
              </View>

              {settings.quietEnabled ? (
                <View style={{ gap: 8, opacity: 1 }}>
                  <TimeRow
                    label="시작"
                    value={settings.quietStart}
                    disabled={false}
                    onChange={next => patch({ quietStart: next })}
                  />
                  <TimeRow
                    label="종료"
                    value={settings.quietEnd}
                    disabled={false}
                    onChange={next => patch({ quietEnd: next })}
                  />
                  <Text style={[styles.footNote, { color: theme.faint }]}>
                    이 시간에는 알림 배너와 소리를 조용히 건너뛰어요. 30분 단위로 조절되며 23:00~07:00 처럼 자정을
                    넘는 구간도 돼요.
                  </Text>
                </View>
              ) : null}
            </View>

            {/* ---------------- 문의 · 개인정보 · 버전 ---------------- */}
            <View style={[styles.section, { backgroundColor: theme.fill }]}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>앱 정보</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => showToast('링크 준비 중이에요')}
                style={({ pressed }) => [
                  styles.linkRow,
                  { backgroundColor: theme.card, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.rowLabel, { color: theme.text }]}>
                    문의하기 · 게임 추가 요청
                  </Text>
                  <Text style={[styles.hint, { color: theme.quiet }]}>
                    불편한 점이나 추가하고 싶은 게임을 알려 주세요
                  </Text>
                </View>
                <Text style={[styles.chevron, { color: theme.quiet }]}>›</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={onOpenPrivacy}
                style={({ pressed }) => [
                  styles.linkRow,
                  { backgroundColor: theme.card, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.rowLabel, { color: theme.text }]}>개인정보처리방침</Text>
                  <Text style={[styles.hint, { color: theme.quiet }]}>
                    수집하는 정보와 광고·푸시 고지
                  </Text>
                </View>
                <Text style={[styles.chevron, { color: theme.quiet }]}>›</Text>
              </Pressable>

              <View style={styles.row}>
                <Text style={[styles.rowLabel, { color: theme.text, flex: 1 }]}>앱 버전</Text>
                <Text style={[styles.version, { color: theme.quiet }]}>v{appVersion}</Text>
              </View>
            </View>

            {/* ---------------- 캐시 · 새로고침 ---------------- */}
            <View style={[styles.section, { backgroundColor: theme.fill }]}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>캐시 · 새로고침</Text>
              <View style={styles.btnRow}>
                <PillButton
                  label="캐시 초기화 · 즉시 새로고침"
                  variant="primary"
                  onPress={onClearCache}
                  disabled={refreshing}
                  style={{ flex: 1, height: 44 }}
                />
                <PillButton
                  label={refreshing ? '불러오는 중…' : '새로고침'}
                  variant="card"
                  onPress={onRefreshNow}
                  disabled={refreshing}
                  style={{ height: 44 }}
                />
              </View>
              <Text style={[styles.footNote, { color: theme.faint }]}>
                로컬 캐시(알림·일정)를 비우고 서버에서 최신 소식을 바로 받아와요. 게임 설정·쿠폰함·설정은
                그대로 유지돼요.
              </Text>
            </View>
          </ScrollView>

          <PillButton label="닫기" variant="card" onPress={onClose} style={{ height: 46 }} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    padding: 16,
    paddingBottom: 0,
  },
  sheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '90%',
    borderTopLeftRadius: RADIUS.hero,
    borderTopRightRadius: RADIUS.hero,
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 12,
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
    flex: 1,
  },
  section: {
    borderRadius: RADIUS.lg,
    padding: 13,
    gap: 10,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  hint: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  divider: {
    height: 1,
  },
  footNote: {
    fontSize: 11,
    lineHeight: 15,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  stepBtn: {
    width: 40,
    height: 38,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 20,
  },
  timeValue: {
    flex: 1,
    height: 38,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
  },
  chevron: {
    fontSize: 20,
    fontWeight: '600',
    lineHeight: 22,
  },
  version: {
    fontSize: 13,
    fontWeight: '700',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
});
