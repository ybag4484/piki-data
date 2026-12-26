import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  REPORT_CATEGORIES,
  TITLE_TIERS,
  claimNickname,
  signInPreviewAccount,
  signInWithGoogleIdToken,
  type BlockedUser,
  type CommunityMode,
  type CommunityUser,
  type RankingEntry,
  type ReportCategory,
  type ReportTarget,
} from '../../services/community';
import { RADIUS, useAppTheme } from '../../theme';
import { IconButton, PillButton } from '../ui';
import { FirebaseGoogleLoginButton } from './FirebaseGoogleButton';

// ---------------------------------------------------------------------------
// 로그인 체험 → 이용약관 동의 → 중복 불가 닉네임 설정 모달
// ---------------------------------------------------------------------------

export function CommunityAuthModal({
  visible,
  mode,
  user,
  reason,
  onClose,
  onDone,
}: {
  visible: boolean;
  mode: CommunityMode;
  user: CommunityUser | null;
  reason?: string;
  onClose: () => void;
  onDone: (user: CommunityUser, justSetNickname: boolean) => void;
}) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<'login' | 'profile'>('login');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setStep(user && !user.nickname ? 'profile' : 'login');
    setTermsAccepted(false);
    setNickname('');
    setError('');
    setBusy(false);
  }, [visible, user]);

  const handlePreviewLogin = async () => {
    setBusy(true);
    setError('');
    try {
      const signed = await signInPreviewAccount();
      setStep('profile');
      if (signed.nickname) {
        onDone(signed, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '로그인하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleIdToken = async (idToken: string) => {
    setBusy(true);
    setError('');
    try {
      const signed = await signInWithGoogleIdToken(idToken);
      if (signed.nickname) {
        onDone(signed, false);
      } else {
        setStep('profile');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google 로그인에 실패했어요');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimNickname = async () => {
    if (!termsAccepted) {
      setError('이용약관 및 개인정보 처리방침에 동의해 주세요');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const updated = await claimNickname(nickname, { termsAccepted: true });
      onDone(updated, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '닉네임을 저장하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="닫기" />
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
            <Text style={[styles.title, { color: theme.text }]}>
              {step === 'login' ? '가짜 AI 시작하기' : '닉네임 정하기'}
            </Text>
            <IconButton
              glyph="×"
              size={40}
              glyphSize={18}
              background={theme.fill}
              onPress={onClose}
              accessibilityLabel="닫기"
            />
          </View>

          <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
            {step === 'login' ? (
              <>
                {reason ? (
                  <View style={[styles.reasonBox, { backgroundColor: theme.accentRiceBg }]}>
                    <Text style={[styles.reasonText, { color: theme.accentRiceText }]}>{reason}</Text>
                  </View>
                ) : null}
                <View style={[styles.infoBox, { backgroundColor: theme.fill }]}>
                  <Text style={[styles.infoLine, { color: theme.text }]}>· 읽기(눈팅)는 로그인 없이 돼요</Text>
                  <Text style={[styles.infoLine, { color: theme.text }]}>
                    · 질문 · 답변 · 좋아요 · 신고할 때만 로그인이 필요해요
                  </Text>
                  <Text style={[styles.infoLine, { color: theme.quiet }]}>
                    · Google 로그인은 이메일·UID 식별에만 쓰고, 커뮤니티에는 닉네임만 표시돼요
                  </Text>
                  <Text style={[styles.infoLine, { color: theme.quiet }]}>
                    · 로그인 후 이용약관 동의 → 중복 불가 닉네임 설정으로 이어져요
                  </Text>
                </View>

                {mode === 'preview' ? (
                  <View style={[styles.previewBox, { backgroundColor: theme.accentRiceBg }]}>
                    <Text style={[styles.previewTitle, { color: theme.accentRiceText }]}>
                      미리보기 모드예요
                    </Text>
                    <Text style={[styles.previewText, { color: theme.quiet }]}>
                      지금은 실제 Google 계정 대신 <Text style={{ fontWeight: '700' }}>체험 계정</Text>으로
                      로그인돼요. 약관 동의 · 닉네임 · 질문/답변 · 좋아요 · 랭킹 · 신고 · 차단 · 쿨타임 · 미션이 모두
                      똑같이 동작해요. Firebase 설정(EXPO_PUBLIC_FIREBASE_*)을 넣으면 실제 Google 로그인으로 바뀌어요.
                    </Text>
                  </View>
                ) : null}

                {error ? <Text style={[styles.error, { color: theme.red }]}>{error}</Text> : null}

                {mode === 'preview' ? (
                  <PillButton
                    label={busy ? '로그인 중…' : 'Google 로그인 체험하기 (미리보기)'}
                    variant="primary"
                    onPress={handlePreviewLogin}
                    disabled={busy}
                    style={{ height: 48 }}
                  />
                ) : (
                  <FirebaseGoogleLoginButton onIdToken={handleGoogleIdToken} onError={setError} busy={busy} />
                )}
              </>
            ) : (
              <>
                <Text style={[styles.desc, { color: theme.quiet }]}>
                  가짜 AI에서 보여질 닉네임이에요. 2~12자, 한글·영문·숫자·밑줄(_)만 쓸 수 있고 다른 사람과 겹칠 수
                  없어요. 한 번 정하면 바꿀 수 없어요.
                </Text>

                <TextInput
                  value={nickname}
                  onChangeText={text => {
                    setNickname(text);
                    if (error) setError('');
                  }}
                  placeholder="예: 황금참새"
                  placeholderTextColor={theme.faint}
                  maxLength={12}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="닉네임"
                  style={[
                    styles.input,
                    { backgroundColor: theme.fill, color: theme.text, borderColor: theme.border },
                  ]}
                />

                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: termsAccepted }}
                  onPress={() => setTermsAccepted(v => !v)}
                  style={styles.termsRow}
                >
                  <View
                    style={[
                      styles.checkbox,
                      {
                        backgroundColor: termsAccepted ? theme.key : 'transparent',
                        borderColor: termsAccepted ? theme.key : theme.faint,
                      },
                    ]}
                  >
                    {termsAccepted ? (
                      <Text style={{ color: theme.onKey, fontSize: 13, fontWeight: '800', lineHeight: 16 }}>✓</Text>
                    ) : null}
                  </View>
                  <Text style={[styles.termsText, { color: theme.text }]}>
                    [필수] 이용약관 및 개인정보 처리방침에 동의합니다 (만 14세 이상)
                  </Text>
                </Pressable>

                {error ? <Text style={[styles.error, { color: theme.red }]}>{error}</Text> : null}

                <PillButton
                  label={busy ? '저장 중…' : '닉네임 저장하고 시작하기'}
                  variant="primary"
                  onPress={handleClaimNickname}
                  disabled={busy || !termsAccepted || nickname.trim().length < 2}
                  style={{ height: 48 }}
                />
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 신고 모달 (5개 카테고리)
// ---------------------------------------------------------------------------

export function ReportModal({
  visible,
  target,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  target: ReportTarget | null;
  onClose: () => void;
  onSubmit: (category: ReportCategory) => Promise<void>;
}) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<ReportCategory | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelected(null);
      setError('');
      setBusy(false);
    }
  }, [visible, target]);

  const handleSubmit = async () => {
    if (!selected) {
      setError('신고 카테고리를 선택해 주세요');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : '신고하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="닫기" />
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
            <Text style={[styles.title, { color: theme.text }]}>신고하기</Text>
            <IconButton
              glyph="×"
              size={40}
              glyphSize={18}
              background={theme.fill}
              onPress={onClose}
              accessibilityLabel="신고 닫기"
            />
          </View>

          {target?.excerpt ? (
            <Text style={[styles.excerpt, { color: theme.quiet, backgroundColor: theme.fill }]} numberOfLines={3}>
              “{target.excerpt}”
            </Text>
          ) : null}

          <View style={{ gap: 6 }}>
            {REPORT_CATEGORIES.map(cat => {
              const on = selected === cat;
              return (
                <Pressable
                  key={cat}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => setSelected(cat)}
                  style={({ pressed }) => [
                    styles.radioRow,
                    {
                      backgroundColor: on ? theme.key : theme.fill,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text style={{ color: on ? theme.onKey : theme.text, fontSize: 13, fontWeight: '700' }}>
                    {cat}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.footNote, { color: theme.faint }]}>
            같은 글에 신고가 3회 누적되면 자동으로 숨겨져요. 신고 기록은 운영 확인 용도로만 저장돼요.
          </Text>

          {error ? <Text style={[styles.error, { color: theme.red }]}>{error}</Text> : null}

          <PillButton
            label={busy ? '신고 접수 중…' : '신고하기'}
            variant="primary"
            onPress={handleSubmit}
            disabled={busy || !selected}
            style={{ height: 46 }}
          />
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 랭킹 · 칭호 · 차단 목록 모달
// ---------------------------------------------------------------------------

export function RankingModal({
  visible,
  onClose,
  ranking,
  blocked,
  onUnblock,
  onRefresh,
  loading,
}: {
  visible: boolean;
  onClose: () => void;
  ranking: RankingEntry[];
  blocked: BlockedUser[];
  onUnblock: (uid: string) => void;
  onRefresh: () => void;
  loading?: boolean;
}) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="닫기" />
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
            <Text style={[styles.title, { color: theme.text }]}>🏆 포인트 랭킹 · 칭호</Text>
            <IconButton
              glyph="×"
              size={40}
              glyphSize={18}
              background={theme.fill}
              onPress={onClose}
              accessibilityLabel="랭킹 닫기"
            />
          </View>

          <View style={[styles.tierRow, { backgroundColor: theme.fill }]}>
            {TITLE_TIERS.map((tier, idx) => (
              <View key={tier.name} style={styles.tierItem}>
                <Text style={[styles.tierName, { color: theme.text }]}>{tier.name}</Text>
                <Text style={[styles.tierRange, { color: theme.quiet }]}>
                  {idx === 0
                    ? `${tier.minPoints}~${TITLE_TIERS[1].minPoints - 1}P`
                    : idx === TITLE_TIERS.length - 1
                      ? `${tier.minPoints}P+`
                      : `${tier.minPoints}~${TITLE_TIERS[idx + 1].minPoints - 1}P`}
                </Text>
              </View>
            ))}
          </View>

          <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 6 }} showsVerticalScrollIndicator={false}>
            {ranking.length === 0 ? (
              <Text style={[styles.desc, { color: theme.quiet }]}>
                아직 랭킹이 없어요. 답변에 좋아요를 받아 첫 +1P를 모아 보세요!
              </Text>
            ) : (
              ranking.map(entry => (
                <View
                  key={entry.uid}
                  style={[
                    styles.rankRow,
                    { backgroundColor: entry.isMe ? theme.accentRiceBg : theme.fill },
                  ]}
                >
                  <Text style={[styles.rankNum, { color: theme.text }]}>{entry.rank}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.rankName, { color: theme.text }]} numberOfLines={1}>
                      {entry.nickname} {entry.isMe ? '(나)' : ''}
                    </Text>
                    <Text style={[styles.rankTitle, { color: theme.quiet }]}>{entry.title.name}</Text>
                  </View>
                  <Text style={[styles.rankPoints, { color: theme.accentRiceText }]}>{entry.points}P</Text>
                </View>
              ))
            )}
          </ScrollView>

          {blocked.length > 0 ? (
            <View style={{ gap: 6 }}>
              <Text style={[styles.sectionLabel, { color: theme.text }]}>차단한 사용자</Text>
              {blocked.map(b => (
                <View key={b.uid} style={[styles.rankRow, { backgroundColor: theme.fill }]}>
                  <Text style={[styles.rankName, { color: theme.text, flex: 1 }]} numberOfLines={1}>
                    {b.nickname}
                  </Text>
                  <PillButton label="차단 해제" variant="card" onPress={() => onUnblock(b.uid)} />
                </View>
              ))}
            </View>
          ) : null}

          <PillButton
            label={loading ? '불러오는 중…' : '랭킹 새로고침'}
            variant="card"
            onPress={onRefresh}
            disabled={loading}
            style={{ height: 44 }}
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
    maxWidth: 480,
    maxHeight: '88%',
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
  infoBox: {
    borderRadius: RADIUS.lg,
    padding: 13,
    gap: 6,
  },
  reasonBox: {
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  reasonText: {
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 17,
  },
  infoLine: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  previewBox: {
    borderRadius: RADIUS.lg,
    padding: 13,
    gap: 4,
  },
  previewTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  previewText: {
    fontSize: 12,
    lineHeight: 17,
  },
  desc: {
    fontSize: 13,
    lineHeight: 19,
  },
  input: {
    height: 48,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: '600',
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  termsText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    flex: 1,
  },
  error: {
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 17,
  },
  excerpt: {
    fontSize: 12.5,
    lineHeight: 18,
    padding: 10,
    borderRadius: RADIUS.md,
  },
  radioRow: {
    minHeight: 44,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  footNote: {
    fontSize: 11,
    lineHeight: 15,
  },
  tierRow: {
    flexDirection: 'row',
    borderRadius: RADIUS.lg,
    padding: 10,
    gap: 6,
  },
  tierItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  tierName: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  tierRange: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  rankNum: {
    width: 22,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  rankName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  rankTitle: {
    fontSize: 11.5,
    marginTop: 1,
  },
  rankPoints: {
    fontSize: 14,
    fontWeight: '800',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 4,
  },
});
