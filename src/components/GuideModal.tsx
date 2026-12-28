import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RADIUS, useAppTheme } from '../theme';
import { IconButton, PillButton } from './ui';

const STEPS: Array<{ title: string; desc: string }> = [
  {
    title: '내 게임 추가 · 한 줄 관리',
    desc: '게임 관리 탭에서 10분마다 자동 수집되는 21개 게임 중 원하는 게임을 검색·추가하세요. 추가된 게임 줄을 탭하면 점검·라이브·쿠폰 스위치를 켜고 끌 수 있어요.',
  },
  {
    title: '10분마다 자동 확인 · 푸시 알림',
    desc: '서버(또는 GitHub Actions)가 10분마다 공식 공지를 확인해 새 소식만 모아요. 게임 관리 탭 아래 ‘푸시 알림 켜기’로 알림 권한을 허용하면 푸시로도 받아요.',
  },
  {
    title: '점검 · 라이브 요약 보기',
    desc: '알림판에서 정기·임시·연장 점검 시작/종료를 확인하세요. 라이브 방송 알림은 ‘내용 요약 보기’를 누르면 핵심 요약이 펼쳐져요.',
  },
  {
    title: '쿠폰 저장 · 사용 체크',
    desc: '새 쿠폰 코드와 마감일이 쿠폰함에 모여요. 코드를 누르면 바로 복사되고, 왼쪽 체크로 ‘사용 완료’를 표시해 두면 놓칠 일이 없어요.',
  },
  {
    title: '⚙️ 설정 · 방해금지 시간 · 가짜 AI',
    desc: '헤더의 ⚙️ 설정에서 푸시 전체/종류별(점검·라이브·쿠폰) ON/OFF, 방해금지 시간(기본 01:00~08:00), 캐시 초기화를 바꿀 수 있어요. ‘가짜 AI’ 탭은 쌀먹 Q&A 커뮤니티로, 읽기는 로그인 없이 되고 질문·답변·좋아요는 로그인 후 이용해요. (질문·답변 쿨타임 각 1시간 · 보상형 광고로 하루 3회까지 바로 초기화)',
  },
];

export function GuideModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="닫기" />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.card,
              paddingBottom: 20 + Math.max(insets.bottom - 8, 0),
              shadowColor: theme.shadow,
            },
          ]}
        >
          <View style={styles.head}>
            <Text style={[styles.title, { color: theme.text }]}>쌀먹비서 피키 사용법</Text>
            <IconButton
              glyph="×"
              size={40}
              glyphSize={18}
              background={theme.fill}
              onPress={onClose}
              accessibilityLabel="사용 설명 닫기"
            />
          </View>

          <ScrollView
            style={{ maxHeight: 420 }}
            contentContainerStyle={{ gap: 10, paddingBottom: 4 }}
            showsVerticalScrollIndicator={false}
          >
            {STEPS.map((step, idx) => (
              <View key={step.title} style={[styles.step, { backgroundColor: theme.fill }]}>
                <View style={[styles.num, { backgroundColor: theme.key }]}>
                  <Text style={{ color: theme.onKey, fontSize: 12, fontWeight: '700' }}>
                    {idx + 1}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.stepTitle, { color: theme.text }]}>{step.title}</Text>
                  <Text style={[styles.stepDesc, { color: theme.quiet }]}>{step.desc}</Text>
                </View>
              </View>
            ))}
          </ScrollView>

          <Text style={{ fontSize: 11, color: theme.faint, lineHeight: 15 }}>
            각 게임명은 해당 권리자의 상표이며, 본 앱은 게임사와 무관한 비공식 정보 알림 도우미입니다.
            최종 내용은 공식 공지를 확인해 주세요.
          </Text>

          <PillButton
            label="확인했어요"
            variant="primary"
            onPress={onClose}
            style={{ height: 46 }}
          />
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
    maxWidth: 460,
    maxHeight: '84%',
    borderTopLeftRadius: RADIUS.hero,
    borderTopRightRadius: RADIUS.hero,
    paddingHorizontal: 20,
    paddingTop: 20,
    gap: 14,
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
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.lg,
  },
  num: {
    width: 24,
    height: 24,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  stepTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 3,
  },
  stepDesc: {
    fontSize: 13,
    lineHeight: 19,
  },
});
