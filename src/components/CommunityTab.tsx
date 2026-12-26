import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ANSWER_COOLDOWN_MS,
  MISSION_DEFS,
  MISSION_REWARD_POINTS,
  QUESTION_COOLDOWN_MS,
  REPORT_AUTO_HIDE_COUNT,
  allMissionsDone,
  askQuestion,
  blockUser,
  communityMode,
  completedMissionCount,
  cooldownRemainingMs,
  formatCooldown,
  formatRelativeTime,
  getRanking,
  getUser,
  likedAnswerIds,
  listBlocked,
  listQuestions,
  loadSession,
  postAnswer,
  reportTarget,
  resetCooldown,
  signOutCommunity,
  titleForPoints,
  toggleAnswerLike,
  unblockUser,
  type BlockedUser,
  type CommunityAnswer,
  type CommunityQuestion,
  type CommunityUser,
  type RankingEntry,
  type ReportCategory,
  type ReportTarget,
} from '../services/community';
import { PIKI_GUIDE_UID } from '../data/pikiGuideSeeds';
import {
  DAILY_RESET_LIMIT,
  consumeResetQuota,
  emptyQuota,
  loadResetQuota,
  remainingResets,
  type CooldownResetKind,
  type ResetQuotaState,
} from '../services/rewardedQuota';
import { RADIUS, useAppTheme } from '../theme';
import { InlineBannerAd } from './InlineBannerAd';
import { useRewardedAd } from './RewardedAdModal';
import { Badge, Card, Chip, EmptyBox, PillButton } from './ui';
import { CommunityAuthModal, RankingModal, ReportModal } from './community/CommunityModals';

const GUIDE_ICON = require('../../assets/icon.png');

interface CommunityTabProps {
  showToast: (message: string) => void;
}

type FeedFilter = 'all' | 'guide' | 'user';

function missionPointsOf(user: CommunityUser | null): number {
  return completedMissionCount(user) * MISSION_REWARD_POINTS;
}

export function CommunityTab({ showToast }: CommunityTabProps) {
  const theme = useAppTheme();
  const mode = communityMode;

  const [user, setUser] = useState<CommunityUser | null>(null);
  const [questions, setQuestions] = useState<CommunityQuestion[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [qTitle, setQTitle] = useState('');
  const [qBody, setQBody] = useState('');
  const [qGame, setQGame] = useState('');

  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const [authVisible, setAuthVisible] = useState(false);
  const [authReason, setAuthReason] = useState('');

  const [reportTargetItem, setReportTargetItem] = useState<ReportTarget | null>(null);
  const [reportVisible, setReportVisible] = useState(false);

  const [rankingVisible, setRankingVisible] = useState(false);
  const [ranking, setRanking] = useState<RankingEntry[]>([]);
  const [rankingLoading, setRankingLoading] = useState(false);

  const [missionCollapsed, setMissionCollapsed] = useState(false);
  const missionAutoCollapsed = useRef(false);

  // 보상형 광고: 질문/답변 쿨타임 초기화 하루 한도 (각각 3회)
  const [quota, setQuota] = useState<ResetQuotaState>(() => emptyQuota());
  const pendingResetKindRef = useRef<CooldownResetKind | null>(null);

  // 1초마다 쿨타임 카운트다운 갱신
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const reloadFeed = useCallback(async () => {
    try {
      const [list, liked] = await Promise.all([listQuestions(), likedAnswerIds()]);
      setQuestions(list);
      setLikedIds(new Set(liked));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '피드를 불러오지 못했어요');
    }
  }, [showToast]);

  const reloadAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const [session, blocks] = await Promise.all([loadSession(), listBlocked()]);
      setUser(session);
      setBlocked(blocks);
      await reloadFeed();
    } finally {
      setRefreshing(false);
    }
  }, [reloadFeed]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [session, blocks, list, liked, quotaState] = await Promise.all([
        loadSession(),
        listBlocked(),
        listQuestions(),
        likedAnswerIds(),
        loadResetQuota(),
      ]);
      if (cancelled) return;
      setUser(session);
      setBlocked(blocks);
      setQuestions(list);
      setLikedIds(new Set(liked));
      setQuota(quotaState);
      setLoading(false);
    })().catch(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 미션 전부 완료 시 자동 접힘 (한 번 자동 접힌 뒤에는 사용자가 다시 펼칠 수 있음)
  useEffect(() => {
    if (allMissionsDone(user) && !missionAutoCollapsed.current) {
      missionAutoCollapsed.current = true;
      setMissionCollapsed(true);
    }
  }, [user]);

  const openAuth = useCallback((reason: string) => {
    setAuthReason(reason);
    setAuthVisible(true);
  }, []);

  const hasProfile = Boolean(user?.nickname);
  const requireProfile = useCallback(
    (reason: string): boolean => {
      if (!user) {
        openAuth(reason);
        return false;
      }
      if (!user.nickname) {
        openAuth(reason);
        return false;
      }
      return true;
    },
    [openAuth, user],
  );

  const handleAuthDone = useCallback(
    async (updated: CommunityUser, justSetNickname: boolean) => {
      setUser(updated);
      setAuthVisible(false);
      showToast(
        justSetNickname
          ? `${updated.nickname} 닉네임 설정 완료! 가짜 AI에 오신 걸 환영해요`
          : `환영해요, ${updated.nickname}님!`,
      );
      await reloadAll();
    },
    [reloadAll, showToast],
  );

  const refreshUser = useCallback(async () => {
    try {
      const latest = await getUser();
      if (latest) setUser(latest);
      return latest;
    } catch {
      return null;
    }
  }, []);

  // ----- 보상형 광고: 쿨타임 즉시 초기화 (질문/답변 각각 하루 3회) -----
  const rewardedReset = useRewardedAd({
    showToast,
    previewTitle: '쿨타임 초기화 (보상형 광고)',
    previewSubtitle: '광고 1회 시청 후 질문 또는 답변 쿨타임을 바로 초기화해요',
    onReward: async () => {
      const kind = pendingResetKindRef.current;
      pendingResetKindRef.current = null;
      if (!kind) return;
      const consumed = await consumeResetQuota(kind);
      if (!consumed) {
        setQuota(await loadResetQuota());
        showToast('오늘은 쿨타임 초기화를 3번 모두 사용했어요. 날짜가 바뀌면 다시 3회!');
        return;
      }
      setQuota(consumed.state);
      try {
        const updated = await resetCooldown(kind);
        setUser(updated);
        setNow(Date.now());
        showToast(
          `광고 시청 완료! ${kind === 'question' ? '질문' : '답변'} 쿨타임이 초기화됐어요 (오늘 ${consumed.used}/${DAILY_RESET_LIMIT[kind]})`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : '쿨타임을 초기화하지 못했어요');
      }
    },
  });

  const requestCooldownReset = (kind: CooldownResetKind) => {
    if (remainingResets(quota, kind) <= 0) {
      showToast(`오늘 ${kind === 'question' ? '질문' : '답변'} 쿨타임 초기화를 3번 모두 사용했어요`);
      return;
    }
    if (!requireProfile('쿨타임 초기화는 구글 로그인과 닉네임이 필요해요')) return;
    pendingResetKindRef.current = kind;
    void rewardedReset.requestAd();
  };

  const handleSignOut = async () => {
    try {
      await signOutCommunity();
      setUser(null);
      showToast('로그아웃했어요. 눈팅은 계속 로그인 없이 돼요');
      await reloadFeed();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '로그아웃하지 못했어요');
    }
  };

  // ----- 쿨타임 -----
  const questionRemain = cooldownRemainingMs('question', user, now);
  const answerRemain = cooldownRemainingMs('answer', user, now);
  const qResetsLeft = remainingResets(quota, 'question');
  const aResetsLeft = remainingResets(quota, 'answer');

  // ----- 질문 올리기 -----
  const handleAsk = async () => {
    if (!requireProfile('질문을 올리려면 구글 로그인과 닉네임이 필요해요')) return;
    if (questionRemain > 0) {
      showToast(`질문 쿨타임이 ${formatCooldown(questionRemain)} 남았어요 · 광고로 바로 초기화할 수 있어요`);
      return;
    }
    if (qTitle.trim().length < 2) {
      showToast('질문 제목을 2자 이상 적어 주세요');
      return;
    }
    if (qBody.trim().length < 2) {
      showToast('질문 내용을 2자 이상 적어 주세요');
      return;
    }
    const wasMissionDone = Boolean(user?.missions?.ask_question);
    setBusy('ask');
    try {
      await askQuestion({ title: qTitle, body: qBody, game: qGame.trim() || undefined });
      const updated = await refreshUser();
      setQTitle('');
      setQBody('');
      setQGame('');
      setComposerOpen(false);
      await reloadFeed();
      if (updated && !wasMissionDone && updated.missions.ask_question) {
        showToast(`질문을 올렸어요! 첫 가이드 미션 완료 +${MISSION_REWARD_POINTS}P`);
      } else {
        showToast('질문을 올렸어요');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '질문을 올리지 못했어요');
    } finally {
      setBusy(null);
    }
  };

  // ----- 답변 달기 -----
  const handlePostAnswer = async (questionId: string) => {
    if (!requireProfile('답변을 달려면 구글 로그인과 닉네임이 필요해요')) return;
    if (answerRemain > 0) {
      showToast(`답변 쿨타임이 ${formatCooldown(answerRemain)} 남았어요 · 광고로 바로 초기화할 수 있어요`);
      return;
    }
    const draft = (answerDrafts[questionId] ?? '').trim();
    if (draft.length < 2) {
      showToast('답변을 2자 이상 적어 주세요');
      return;
    }
    const wasMissionDone = Boolean(user?.missions?.post_answer);
    setBusy(`answer-${questionId}`);
    try {
      await postAnswer(questionId, draft);
      const updated = await refreshUser();
      setAnswerDrafts(prev => ({ ...prev, [questionId]: '' }));
      await reloadFeed();
      if (updated && !wasMissionDone && updated.missions.post_answer) {
        showToast(`답변을 달았어요! 첫 가이드 미션 완료 +${MISSION_REWARD_POINTS}P`);
      } else {
        showToast('답변을 달았어요');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '답변을 달지 못했어요');
    } finally {
      setBusy(null);
    }
  };

  // ----- 좋아요 (+1P) -----
  const handleToggleLike = async (question: CommunityQuestion, answer: CommunityAnswer) => {
    if (!requireProfile('좋아요를 누르려면 구글 로그인과 닉네임이 필요해요')) return;
    if (answer.authorUid === user?.uid) {
      showToast('자기 답변에는 좋아요를 누를 수 없어요');
      return;
    }
    setBusy(`like-${answer.id}`);
    try {
      const res = await toggleAnswerLike(question.id, answer);
      setLikedIds(prev => {
        const next = new Set(prev);
        if (res.liked) next.add(answer.id);
        else next.delete(answer.id);
        return next;
      });
      setQuestions(prev =>
        prev.map(q =>
          q.id !== question.id
            ? q
            : {
                ...q,
                answers: q.answers.map(a =>
                  a.id === answer.id ? { ...a, likeCount: res.likeCount } : a,
                ),
              },
        ),
      );
      if (res.liked) {
        showToast('좋아요! 답변 작성자에게 +1P');
      } else {
        showToast('좋아요를 취소했어요');
      }
      void refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '좋아요를 누르지 못했어요');
    } finally {
      setBusy(null);
    }
  };

  // ----- 신고 / 차단 -----
  const openReport = (target: ReportTarget) => {
    if (!requireProfile('신고하려면 구글 로그인과 닉네임이 필요해요')) return;
    setReportTargetItem(target);
    setReportVisible(true);
  };

  const handleReportSubmit = async (category: ReportCategory) => {
    if (!reportTargetItem) return;
    const res = await reportTarget(reportTargetItem, category);
    setReportVisible(false);
    setReportTargetItem(null);
    await reloadFeed();
    showToast(
      res.hidden
        ? `신고가 ${res.reportCount}회 누적되어 자동으로 숨김 처리됐어요`
        : `신고가 접수됐어요 (${res.reportCount}/${REPORT_AUTO_HIDE_COUNT})`,
    );
  };

  const handleBlock = async (targetUid: string, nickname: string) => {
    if (!requireProfile('차단하려면 구글 로그인과 닉네임이 필요해요')) return;
    try {
      await blockUser(targetUid, nickname);
      await reloadAll();
      showToast(`${nickname}님을 차단했어요. 글과 답변이 가려져요`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '차단하지 못했어요');
    }
  };

  const handleUnblock = async (uid: string) => {
    try {
      await unblockUser(uid);
      const blocks = await listBlocked();
      setBlocked(blocks);
      await reloadFeed();
      showToast('차단을 해제했어요');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '차단을 해제하지 못했어요');
    }
  };

  // ----- 랭킹 -----
  const openRanking = async () => {
    setRankingVisible(true);
    setRankingLoading(true);
    try {
      const [rank, blocks] = await Promise.all([getRanking(), listBlocked()]);
      setRanking(rank);
      setBlocked(blocks);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '랭킹을 불러오지 못했어요');
    } finally {
      setRankingLoading(false);
    }
  };

  const refreshRanking = async () => {
    setRankingLoading(true);
    try {
      setRanking(await getRanking());
    } catch (err) {
      showToast(err instanceof Error ? err.message : '랭킹을 불러오지 못했어요');
    } finally {
      setRankingLoading(false);
    }
  };

  // ----- 표시 목록 -----
  const filtered = useMemo(() => {
    if (feedFilter === 'guide') return questions.filter(q => q.isGuide);
    if (feedFilter === 'user') return questions.filter(q => !q.isGuide);
    return questions;
  }, [feedFilter, questions]);

  const guideCount = useMemo(() => questions.filter(q => q.isGuide).length, [questions]);
  const userQuestionCount = questions.length - guideCount;

  const myTitle = titleForPoints(user?.points ?? 0);
  const missionDone = completedMissionCount(user);

  const renderAuthorBadge = (authorUid: string, authorNickname: string, small = false) => {
    if (authorUid === PIKI_GUIDE_UID) {
      return (
        <View style={styles.guideRow}>
          <View style={[styles.guideIconWrap, { backgroundColor: '#F7F3E8' }]}>
            <Image source={GUIDE_ICON} style={styles.guideIcon} resizeMode="cover" />
          </View>
          <View style={[styles.guideBadge, { backgroundColor: theme.accentRiceBg }]}>
            <Text style={[styles.guideBadgeText, { color: theme.accentRiceText }]}>
              피키 가이드
            </Text>
          </View>
        </View>
      );
    }
    return (
      <Text
        style={[
          small ? styles.authorSmall : styles.author,
          { color: theme.text },
        ]}
        numberOfLines={1}
      >
        {authorNickname}
      </Text>
    );
  };

  if (loading) {
    return (
      <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
        <ActivityIndicator color={theme.accentRice} />
        <Text style={{ color: theme.quiet, fontSize: 13, marginTop: 8 }}>가짜 AI를 불러오는 중…</Text>
      </Card>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {/* ---------------- 커뮤니티 헤더 ---------------- */}
      <Card style={{ gap: 10 }}>
        <View style={styles.headRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.headTitleRow}>
              <Text style={[styles.headTitle, { color: theme.text }]}>가짜 AI</Text>
              {mode === 'preview' ? (
                <View style={[styles.modePill, { backgroundColor: theme.fillStrong }]}>
                  <Text style={[styles.modePillText, { color: theme.quiet }]}>미리보기 모드</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.headSub, { color: theme.quiet }]}>
              AI가 아닌 사용자 Q&A 커뮤니티 · 읽기는 로그인 없이, 글쓰기·좋아요는 로그인 후
            </Text>
          </View>
          <PillButton label="🏆 랭킹" variant="card" onPress={openRanking} />
        </View>

        <View style={[styles.profileRow, { backgroundColor: theme.fill }]}>
          {hasProfile && user ? (
            <>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.nickname, { color: theme.text }]} numberOfLines={1}>
                    {user.nickname}
                  </Text>
                  <View style={[styles.titleBadge, { backgroundColor: theme.key }]}>
                    <Text style={{ color: theme.onKey, fontSize: 10.5, fontWeight: '800' }}>
                      {myTitle.name}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.pointsLine, { color: theme.quiet }]}>
                  {user.points}P · 미션 {missionDone}/{MISSION_DEFS.length}
                </Text>
              </View>
              <PillButton label="로그아웃" variant="card" onPress={handleSignOut} />
            </>
          ) : (
            <>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.nickname, { color: theme.text }]}>로그인하지 않음</Text>
                <Text style={[styles.pointsLine, { color: theme.quiet }]}>
                  질문·답변·좋아요를 누를 때만 Google 로그인이 필요해요
                </Text>
              </View>
              <PillButton
                label={mode === 'preview' ? '로그인 체험' : 'Google 로그인'}
                variant="primary"
                onPress={() => openAuth('질문·답변·좋아요를 누르려면 로그인이 필요해요')}
              />
            </>
          )}
        </View>
      </Card>

      {/* ---------------- 첫 가이드 미션 체크리스트 ---------------- */}
      <Card style={{ gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !missionCollapsed }}
          onPress={() => setMissionCollapsed(v => !v)}
          style={styles.missionHead}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              첫 가이드 미션{' '}
              <Text style={{ color: theme.accentRiceText }}>
                {missionDone}/{MISSION_DEFS.length} · +{missionPointsOf(user)}P
              </Text>
            </Text>
            <Text style={[styles.sectionSub, { color: theme.quiet }]}>
              {allMissionsDone(user)
                ? '모든 미션 완료! 눌러서 다시 보기'
                : '각 1회 · 완료할 때마다 +2P (총 +10P)'}
            </Text>
          </View>
          <Text style={[styles.collapseGlyph, { color: theme.quiet }]}>
            {missionCollapsed ? '▸' : '▾'}
          </Text>
        </Pressable>

        {!missionCollapsed ? (
          <View style={{ gap: 6 }}>
            {MISSION_DEFS.map(mission => {
              const done = Boolean(user?.missions?.[mission.key]);
              return (
                <View key={mission.key} style={[styles.missionRow, { backgroundColor: theme.fill }]}>
                  <View
                    style={[
                      styles.missionCheck,
                      {
                        backgroundColor: done ? theme.key : 'transparent',
                        borderColor: done ? theme.key : theme.faint,
                      },
                    ]}
                  >
                    {done ? (
                      <Text style={{ color: theme.onKey, fontSize: 12, fontWeight: '800' }}>✓</Text>
                    ) : null}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={[
                        styles.missionLabel,
                        { color: done ? theme.quiet : theme.text },
                        done ? styles.doneText : null,
                      ]}
                    >
                      {mission.label}
                    </Text>
                    {!done ? (
                      <Text style={[styles.missionHint, { color: theme.faint }]}>{mission.hint}</Text>
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.missionReward,
                      { color: done ? theme.faint : theme.accentRiceText },
                    ]}
                  >
                    +{mission.reward}P
                  </Text>
                </View>
              );
            })}
            {!hasProfile ? (
              <Text style={[styles.sectionSub, { color: theme.quiet }]}>
                {mode === 'preview'
                  ? '미리보기에서는 "로그인 체험"으로 시작하면 돼요. 게임 추가·쿠폰 복사는 로그인하면 자동으로 인정돼요.'
                  : 'Google 로그인 후 닉네임을 정하면 미션이 시작돼요. 게임 추가·쿠폰 복사는 로그인하면 자동으로 인정돼요.'}
              </Text>
            ) : null}
          </View>
        ) : null}
      </Card>

      {/* ---------------- 질문 올리기 ---------------- */}
      <Card style={{ gap: 10 }}>
        <View style={styles.headRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>질문 · 답변</Text>
            <Text style={[styles.sectionSub, { color: theme.quiet }]}>
              질문 {userQuestionCount}개 · 피키 가이드 FAQ {guideCount}개
            </Text>
          </View>
          <PillButton
            label={composerOpen ? '닫기' : '＋ 질문 올리기'}
            variant={composerOpen ? 'card' : 'primary'}
            onPress={() => {
              if (!composerOpen && !requireProfile('질문을 올리려면 구글 로그인과 닉네임이 필요해요')) {
                return;
              }
              setComposerOpen(v => !v);
            }}
          />
        </View>

        {/* 쿨타임 진행 중 — 보상형 광고로 바로 초기화 (질문/답변 각각 하루 3회) */}
        {questionRemain > 0 || answerRemain > 0 ? (
          <View style={[styles.cooldownBanner, { backgroundColor: theme.accentRiceBg }]}>
            <Text style={[styles.cooldownBannerText, { color: theme.accentRiceText }]}>
              {questionRemain > 0 ? `질문 쿨타임 ${formatCooldown(questionRemain)} 남음` : ''}
              {questionRemain > 0 && answerRemain > 0 ? ' · ' : ''}
              {answerRemain > 0 ? `답변 쿨타임 ${formatCooldown(answerRemain)} 남음` : ''}
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {questionRemain > 0 ? (
                <PillButton
                  label={
                    qResetsLeft > 0 ? `질문 초기화 ${qResetsLeft}/${DAILY_RESET_LIMIT.question}` : `질문 초기화 ${qResetsLeft}/3 사용 완료`
                  }
                  variant="card"
                  onPress={() => requestCooldownReset('question')}
                  disabled={qResetsLeft <= 0 || rewardedReset.busy}
                  style={{ height: 36 }}
                />
              ) : null}
              {answerRemain > 0 ? (
                <PillButton
                  label={
                    aResetsLeft > 0 ? `답변 초기화 ${aResetsLeft}/${DAILY_RESET_LIMIT.answer}` : `답변 초기화 ${aResetsLeft}/3 사용 완료`
                  }
                  variant="card"
                  onPress={() => requestCooldownReset('answer')}
                  disabled={aResetsLeft <= 0 || rewardedReset.busy}
                  style={{ height: 36 }}
                />
              ) : null}
            </View>
            <Text style={[styles.cooldownBannerNote, { color: theme.quiet }]}>
              버튼 = 보상형 광고 1회 시청 후 즉시 초기화 · 숫자는 오늘 남은 횟수(각 3회 · 날짜가 바뀌면 리셋)
            </Text>
          </View>
        ) : null}

        {composerOpen ? (
          <View style={{ gap: 8 }}>
            <TextInput
              value={qTitle}
              onChangeText={setQTitle}
              placeholder="질문 제목 (2~80자)"
              placeholderTextColor={theme.faint}
              maxLength={80}
              accessibilityLabel="질문 제목"
              style={[
                styles.input,
                { backgroundColor: theme.fill, color: theme.text, borderColor: theme.border },
              ]}
            />
            <TextInput
              value={qBody}
              onChangeText={setQBody}
              placeholder="궁금한 점을 자세히 적어 주세요 (예: 점검 보상 기준, 쌀먹 효율…)"
              placeholderTextColor={theme.faint}
              maxLength={1000}
              multiline
              accessibilityLabel="질문 내용"
              style={[
                styles.input,
                styles.multiline,
                { backgroundColor: theme.fill, color: theme.text, borderColor: theme.border },
              ]}
            />
            <TextInput
              value={qGame}
              onChangeText={setQGame}
              placeholder="게임/태그 (선택, 예: 로드나인)"
              placeholderTextColor={theme.faint}
              maxLength={20}
              accessibilityLabel="게임 태그"
              style={[
                styles.input,
                { backgroundColor: theme.fill, color: theme.text, borderColor: theme.border },
              ]}
            />
            <View style={styles.composerFoot}>
              <Text style={[styles.cooldownText, { color: theme.quiet, flex: 1 }]}>
                {questionRemain > 0
                  ? `질문 쿨타임 · ${formatCooldown(questionRemain)} 남음`
                  : `질문 쿨타임 ${QUESTION_COOLDOWN_MS / 3600000}시간 · 1개씩 올릴 수 있어요`}
              </Text>
              <PillButton
                label={busy === 'ask' ? '올리는 중…' : '질문 올리기'}
                variant="primary"
                onPress={handleAsk}
                disabled={busy === 'ask' || questionRemain > 0}
              />
            </View>
            {questionRemain > 0 ? (
              <View style={{ gap: 4 }}>
                <PillButton
                  label={
                    qResetsLeft > 0
                      ? `광고 보고 쿨타임 바로 초기화 (오늘 ${qResetsLeft}/${DAILY_RESET_LIMIT.question})`
                      : `광고 초기화 오늘 ${DAILY_RESET_LIMIT.question}/${DAILY_RESET_LIMIT.question} 사용 완료`
                  }
                  variant="card"
                  onPress={() => requestCooldownReset('question')}
                  disabled={qResetsLeft <= 0 || rewardedReset.busy}
                  style={{ height: 40 }}
                />
                <Text style={[styles.cooldownText, { color: theme.faint }]}>
                  보상형 광고 1회 시청 → 질문 쿨타임 즉시 해제 · 하루 3회(날짜가 바뀌면 리셋)
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* 필터 */}
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <Chip
            label={`전체 ${questions.length}`}
            active={feedFilter === 'all'}
            onPress={() => setFeedFilter('all')}
            small
            height={36}
          />
          <Chip
            label={`피키 가이드 ${guideCount}`}
            active={feedFilter === 'guide'}
            onPress={() => setFeedFilter('guide')}
            small
            height={36}
          />
          <Chip
            label={`유저 질문 ${userQuestionCount}`}
            active={feedFilter === 'user'}
            onPress={() => setFeedFilter('user')}
            small
            height={36}
          />
          <View style={{ flex: 1 }} />
          <PillButton
            label={refreshing ? '새로고침 중…' : '↻ 새로고침'}
            variant="card"
            onPress={reloadAll}
            disabled={refreshing}
            style={{ height: 36 }}
          />
        </View>

        {/* ---------------- 질문 목록 ---------------- */}
        {filtered.length === 0 ? (
          <EmptyBox
            text={
              feedFilter === 'user'
                ? '아직 유저 질문이 없어요. 첫 질문을 올려 +2P 미션을 완료해 보세요!'
                : '표시할 질문이 없어요.'
            }
          />
        ) : (
          <View style={{ gap: 8 }}>
            {filtered.map((q, index) => {
              const expanded = expandedId === q.id;
              const isMine = q.authorUid === user?.uid;
              const answerText = answerDrafts[q.id] ?? '';
              return (
                <React.Fragment key={q.id}>
                <View style={[styles.qCard, { backgroundColor: theme.fill }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    onPress={() => setExpandedId(expanded ? null : q.id)}
                    style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1, gap: 6 })}
                  >
                    <View style={styles.qMetaRow}>
                      {renderAuthorBadge(q.authorUid, q.authorNickname)}
                      {q.game ? <Badge label={q.game} tone="neutral" /> : null}
                      <View style={{ flex: 1 }} />
                      <Text style={[styles.timeText, { color: theme.faint }]}>
                        {formatRelativeTime(q.createdAtMs, now)}
                      </Text>
                    </View>
                    <Text style={[styles.qTitle, { color: theme.text }]}>{q.title}</Text>
                    {!expanded ? (
                      <Text style={[styles.qBody, { color: theme.quiet }]} numberOfLines={2}>
                        {q.body}
                      </Text>
                    ) : null}
                    <View style={styles.qFootRow}>
                      <Text style={[styles.qMeta, { color: theme.quiet }]}>
                        답변 {q.answers.length} · 신고 {q.reportCount}/{REPORT_AUTO_HIDE_COUNT}
                      </Text>
                      <Text style={[styles.qMeta, { color: theme.accentRiceText, fontWeight: '700' }]}>
                        {expanded ? '접기 ▴' : '답변 보기 ▾'}
                      </Text>
                    </View>
                  </Pressable>

                  {expanded ? (
                    <View style={{ gap: 8 }}>
                      <Text style={[styles.qBodyFull, { color: theme.text }]}>{q.body}</Text>

                      {!q.isGuide && !isMine ? (
                        <View style={styles.actionRow}>
                          <PillButton
                            label="질문 신고"
                            variant="card"
                            onPress={() =>
                              openReport({
                                type: 'question',
                                id: q.id,
                                authorUid: q.authorUid,
                                authorNickname: q.authorNickname,
                                excerpt: q.title,
                                reportCount: q.reportCount,
                              })
                            }
                          />
                          <PillButton
                            label={`${q.authorNickname} 차단`}
                            variant="card"
                            onPress={() => handleBlock(q.authorUid, q.authorNickname)}
                          />
                        </View>
                      ) : null}

                      <View style={[styles.divider, { backgroundColor: theme.border }]} />

                      {q.answers.length === 0 ? (
                        <Text style={[styles.qMeta, { color: theme.quiet }]}>
                          아직 답변이 없어요. 첫 답변을 달고 +2P 미션을 완료해 보세요!
                        </Text>
                      ) : (
                        q.answers.map(a => {
                          const liked = likedIds.has(a.id);
                          const likeBusy = busy === `like-${a.id}`;
                          const aMine = a.authorUid === user?.uid;
                          return (
                            <View
                              key={a.id}
                              style={[
                                styles.answerCard,
                                {
                                  backgroundColor: theme.card,
                                  borderColor: a.isGuide ? theme.accentRice : theme.border,
                                },
                              ]}
                            >
                              <View style={styles.qMetaRow}>
                                {renderAuthorBadge(a.authorUid, a.authorNickname, true)}
                                <View style={{ flex: 1 }} />
                                <Text style={[styles.timeText, { color: theme.faint }]}>
                                  {formatRelativeTime(a.createdAtMs, now)}
                                </Text>
                              </View>
                              <Text style={[styles.answerBody, { color: theme.text }]}>{a.body}</Text>
                              <View style={styles.answerFoot}>
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={liked ? '좋아요 취소' : '좋아요'}
                                  disabled={likeBusy}
                                  onPress={() => handleToggleLike(q, a)}
                                  style={({ pressed }) => [
                                    styles.likeBtn,
                                    {
                                      backgroundColor: liked ? theme.accentRiceBg : theme.fill,
                                      opacity: likeBusy ? 0.5 : pressed ? 0.75 : 1,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={{
                                      fontSize: 12.5,
                                      fontWeight: '800',
                                      color: liked ? theme.accentRiceText : theme.quiet,
                                    }}
                                  >
                                    {liked ? '♥' : '♡'} 좋아요 {a.likeCount}
                                  </Text>
                                </Pressable>
                                {aMine ? (
                                  <Text style={[styles.timeText, { color: theme.faint }]}>
                                    내 답변 · 자기 좋아요 불가
                                  </Text>
                                ) : null}
                                {!a.isGuide && !aMine ? (
                                  <>
                                    <View style={{ flex: 1 }} />
                                    <PillButton
                                      label="신고"
                                      variant="card"
                                      onPress={() =>
                                        openReport({
                                          type: 'answer',
                                          id: a.id,
                                          questionId: q.id,
                                          authorUid: a.authorUid,
                                          authorNickname: a.authorNickname,
                                          excerpt: a.body,
                                          reportCount: a.reportCount,
                                        })
                                      }
                                    />
                                    <PillButton
                                      label="차단"
                                      variant="card"
                                      onPress={() => handleBlock(a.authorUid, a.authorNickname)}
                                    />
                                  </>
                                ) : null}
                              </View>
                            </View>
                          );
                        })
                      )}

                      {/* 답변 작성 */}
                      <View style={{ gap: 6 }}>
                        <TextInput
                          value={answerText}
                          onChangeText={text =>
                            setAnswerDrafts(prev => ({ ...prev, [q.id]: text }))
                          }
                          onFocus={() => {
                            if (!hasProfile) {
                              openAuth('답변을 달려면 구글 로그인과 닉네임이 필요해요');
                            }
                          }}
                          placeholder={
                            hasProfile
                              ? '도움이 되는 답변을 적어 주세요 (2자 이상)'
                              : '로그인 후 답변을 달 수 있어요'
                          }
                          placeholderTextColor={theme.faint}
                          maxLength={1000}
                          multiline
                          editable={hasProfile}
                          accessibilityLabel="답변 작성"
                          style={[
                            styles.input,
                            styles.multiline,
                            { backgroundColor: theme.card, color: theme.text, borderColor: theme.border },
                          ]}
                        />
                        <View style={styles.composerFoot}>
                          <Text style={[styles.cooldownText, { color: theme.quiet, flex: 1 }]}>
                            {answerRemain > 0
                              ? `답변 쿨타임 · ${formatCooldown(answerRemain)} 남음`
                              : `답변 쿨타임 ${ANSWER_COOLDOWN_MS / 3600000}시간 · 좋아요 1개당 +1P`}
                          </Text>
                          <PillButton
                            label={
                              busy === `answer-${q.id}` ? '다는 중…' : '답변 달기'
                            }
                            variant="primary"
                            onPress={() => handlePostAnswer(q.id)}
                            disabled={busy === `answer-${q.id}` || answerRemain > 0 || !hasProfile}
                          />
                        </View>
                        {answerRemain > 0 ? (
                          <PillButton
                            label={
                              aResetsLeft > 0
                                ? `광고 보고 쿨타임 바로 초기화 (오늘 ${aResetsLeft}/${DAILY_RESET_LIMIT.answer})`
                                : `광고 초기화 오늘 ${DAILY_RESET_LIMIT.answer}/${DAILY_RESET_LIMIT.answer} 사용 완료`
                            }
                            variant="card"
                            onPress={() => requestCooldownReset('answer')}
                            disabled={aResetsLeft <= 0 || rewardedReset.busy}
                            style={{ height: 40 }}
                          />
                        ) : null}
                      </View>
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

      {/* ---------------- 모달 ---------------- */}
      <CommunityAuthModal
        visible={authVisible}
        mode={mode}
        user={user}
        reason={authReason}
        onClose={() => setAuthVisible(false)}
        onDone={handleAuthDone}
      />

      <ReportModal
        visible={reportVisible}
        target={reportTargetItem}
        onClose={() => {
          setReportVisible(false);
          setReportTargetItem(null);
        }}
        onSubmit={handleReportSubmit}
      />

      {rewardedReset.modal}

      <RankingModal
        visible={rankingVisible}
        onClose={() => setRankingVisible(false)}
        ranking={ranking}
        blocked={blocked}
        onUnblock={handleUnblock}
        onRefresh={refreshRanking}
        loading={rankingLoading}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  modePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  modePillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADIUS.lg,
    padding: 12,
  },
  nickname: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  titleBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  pointsLine: {
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 15,
  },
  missionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionSub: {
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  collapseGlyph: {
    fontSize: 17,
    fontWeight: '700',
  },
  missionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADIUS.md,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  missionCheck: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  missionLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  doneText: {
    textDecorationLine: 'line-through',
  },
  missionHint: {
    fontSize: 11,
    marginTop: 1,
  },
  missionReward: {
    fontSize: 12,
    fontWeight: '800',
  },
  input: {
    minHeight: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: {
    minHeight: 78,
    textAlignVertical: 'top',
  },
  composerFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cooldownText: {
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 15,
  },
  qCard: {
    borderRadius: RADIUS.lg,
    padding: 12,
    gap: 8,
  },
  qMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  guideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  guideIconWrap: {
    width: 22,
    height: 22,
    borderRadius: 7,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideIcon: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.2 }],
  },
  guideBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: RADIUS.pill,
  },
  guideBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  author: {
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  authorSmall: {
    fontSize: 12.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  timeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  qTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  qBody: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  qBodyFull: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  qFootRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  qMeta: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  divider: {
    height: 1,
  },
  answerCard: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 11,
    gap: 7,
  },
  answerBody: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  answerFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  likeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
  },
  cooldownBanner: {
    borderRadius: RADIUS.lg,
    padding: 11,
    gap: 6,
  },
  cooldownBannerText: {
    fontSize: 13,
    fontWeight: '800',
  },
  cooldownBannerNote: {
    fontSize: 11,
    lineHeight: 15,
  },
});
