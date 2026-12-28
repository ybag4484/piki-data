import { getItem, setItem } from './safeStorage';
import {
  PIKI_GUIDE_NICKNAME,
  PIKI_GUIDE_SEEDS,
  PIKI_GUIDE_UID,
} from '../data/pikiGuideSeeds';
import {
  ANSWER_COOLDOWN_MS,
  MISSION_DEFS,
  MISSION_REWARD_POINTS,
  QUESTION_COOLDOWN_MS,
  REPORT_AUTO_HIDE_COUNT,
  REPORT_CATEGORIES,
  buildGuideQuestions,
  completedMissionCount,
  cooldownRemainingMs,
  emptyMissions,
  nicknameKey,
  titleForPoints,
  validateNickname,
  type BlockedUser,
  type CommunityAnswer,
  type CommunityQuestion,
  type CommunityUser,
  type MissionKey,
  type RankingEntry,
  type ReportCategory,
  type ReportTarget,
} from './communityCore';

/**
 * `가짜 AI` 커뮤니티 — 미리보기(로컬 AsyncStorage) 엔진
 *
 * EXPO_PUBLIC_FIREBASE_* 가 비어 있을 때(지금 Expo Go 미리보기) 사용됩니다.
 * 로그인 체험 · 약관 동의 · 중복 불가 닉네임 · 질문/답변 · 좋아요 · 랭킹 · 신고 · 차단 ·
 * 쿨타임 · 미션까지 실제 Firebase 모드와 같은 규칙으로 100% 동작합니다.
 */

export const PREVIEW_STATE_KEY = '@piki_ssalmeok/community-preview/v1';
export const PREVIEW_UID = 'preview-user';
export const PREVIEW_EMAIL = 'preview@example.com';

interface PreviewReport {
  id: string;
  targetType: 'question' | 'answer';
  targetId: string;
  questionId?: string;
  reporterUid: string;
  category: ReportCategory;
  createdAtMs: number;
}

interface PreviewState {
  version: 1;
  seededAtMs?: number;
  currentUid: string | null;
  users: Record<string, CommunityUser>;
  /** uid → 차단한 상대 uid 목록 */
  blocks: Record<string, string[]>;
  /** nicknameKey → uid (닉네임 유일성) */
  nicknames: Record<string, string>;
  questions: CommunityQuestion[];
  /** `${uid}_${answerId}` → true (1인 1좋아요) */
  likes: Record<string, boolean>;
  reports: PreviewReport[];
  /** 로그인 전에 달성한 미션 (로그인 후 자동 지급) */
  pendingMissions: MissionKey[];
}

type PreviewStateSeed = Partial<PreviewState> & { version?: number };

function guideQuestions(): CommunityQuestion[] {
  return buildGuideQuestions();
}

function freshState(): PreviewState {
  return {
    version: 1,
    seededAtMs: Date.now(),
    currentUid: null,
    users: {},
    blocks: {},
    nicknames: {},
    questions: guideQuestions(),
    likes: {},
    reports: [],
    pendingMissions: [],
  };
}

function normalizeState(raw: PreviewStateSeed | null): PreviewState {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.questions)) return freshState();
  const base = freshState();
  const seededGuide = raw.questions.filter(q => q && q.isGuide && String(q.id).startsWith('guide-'));
  const hasAllGuide = PIKI_GUIDE_SEEDS.every(seed => seededGuide.some(q => q.id === seed.id));
  return {
    version: 1,
    seededAtMs: raw.seededAtMs ?? base.seededAtMs,
    currentUid: typeof raw.currentUid === 'string' ? raw.currentUid : null,
    users: raw.users && typeof raw.users === 'object' ? raw.users : {},
    blocks: raw.blocks && typeof raw.blocks === 'object' ? raw.blocks : {},
    nicknames: raw.nicknames && typeof raw.nicknames === 'object' ? raw.nicknames : {},
    questions: hasAllGuide ? raw.questions : [...guideQuestions(), ...raw.questions.filter(q => !q.isGuide)],
    likes: raw.likes && typeof raw.likes === 'object' ? raw.likes : {},
    reports: Array.isArray(raw.reports) ? raw.reports : [],
    pendingMissions: Array.isArray(raw.pendingMissions) ? raw.pendingMissions : [],
  };
}

// 세션 동안은 메모리의 최신 상태를 우선 사용 — 저장소가 실패해도 로그인·미션이 유지되도록
let memoryState: PreviewState | null = null;
let loadPromise: Promise<PreviewState> | null = null;

async function loadState(): Promise<PreviewState> {
  if (memoryState) return memoryState;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const rawText = await getItem(PREVIEW_STATE_KEY);
        const state = rawText ? normalizeState(JSON.parse(rawText) as PreviewStateSeed) : freshState();
        memoryState = state;
        return state;
      } catch {
        const state = freshState();
        memoryState = state;
        return state;
      } finally {
        loadPromise = null;
      }
    })();
  }
  return loadPromise;
}

async function saveState(state: PreviewState): Promise<void> {
  memoryState = state;
  await setItem(PREVIEW_STATE_KEY, JSON.stringify(state));
}

function requireUser(state: PreviewState): CommunityUser {
  const uid = state.currentUid;
  const user = uid ? state.users[uid] : undefined;
  if (!user) throw new Error('먼저 구글로 로그인해 주세요');
  return user;
}

function requireProfile(state: PreviewState): CommunityUser {
  const user = requireUser(state);
  if (!user.nickname) throw new Error('닉네임을 먼저 정해 주세요');
  return user;
}

function grantMissionInternal(state: PreviewState, user: CommunityUser, key: MissionKey): boolean {
  if (user.missions?.[key]) return false;
  user.missions = { ...emptyMissions(), ...(user.missions ?? {}), [key]: true };
  user.points = Math.max(0, user.points) + MISSION_REWARD_POINTS;
  return true;
}

function findQuestion(state: PreviewState, questionId: string): CommunityQuestion {
  const q = state.questions.find(item => item.id === questionId);
  if (!q || q.hidden) throw new Error('이미 삭제되었거나 숨김 처리된 질문이에요');
  return q;
}

function findAnswer(state: PreviewState, questionId: string, answerId: string): { q: CommunityQuestion; a: CommunityAnswer } {
  const q = findQuestion(state, questionId);
  const a = q.answers.find(item => item.id === answerId);
  if (!a || a.hidden) throw new Error('이미 숨김 처리된 답변이에요');
  return { q, a };
}

function visibleQuestions(state: PreviewState): CommunityQuestion[] {
  const uid = state.currentUid;
  const blocked = new Set(uid ? state.blocks[uid] ?? [] : []);
  return state.questions
    .filter(q => !q.hidden && !blocked.has(q.authorUid))
    .map(q => ({
      ...q,
      answers: q.answers.filter(a => !a.hidden && !blocked.has(a.authorUid)),
      answerCount: q.answers.filter(a => !a.hidden && !blocked.has(a.authorUid)).length,
    }))
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

// ---------------------------------------------------------------------------
// 세션 · 가입 (로그인 체험 → 약관 동의 → 중복 불가 닉네임)
// ---------------------------------------------------------------------------

export async function previewLoadSession(): Promise<CommunityUser | null> {
  const state = await loadState();
  if (!state.currentUid) return null;
  return state.users[state.currentUid] ?? null;
}

/** 미리보기 "Google 로그인 체험" — 실제 Google 인증 대신 체험 계정으로 로그인 */
export async function previewSignIn(): Promise<CommunityUser> {
  const state = await loadState();
  let user = state.users[PREVIEW_UID];
  if (!user) {
    user = {
      uid: PREVIEW_UID,
      nickname: null,
      email: PREVIEW_EMAIL,
      points: 0,
      missions: emptyMissions(),
      termsAcceptedAtMs: null,
      lastQuestionAtMs: 0,
      lastAnswerAtMs: 0,
      createdAtMs: Date.now(),
    };
    state.users[PREVIEW_UID] = user;
  }
  state.currentUid = PREVIEW_UID;

  // 로그인 전에 쌓아 둔 미션(게임 추가 · 쿠폰 복사) 먼저 지급
  for (const key of state.pendingMissions) {
    grantMissionInternal(state, user, key);
  }
  state.pendingMissions = [];
  // 로그인 미션 (+2P, 1회)
  grantMissionInternal(state, user, 'login');

  await saveState(state);
  return user;
}

export async function previewSignOut(): Promise<void> {
  const state = await loadState();
  state.currentUid = null;
  await saveState(state);
}

export async function previewClaimNickname(
  rawNickname: string,
  opts: { termsAccepted: boolean },
): Promise<CommunityUser> {
  if (!opts.termsAccepted) throw new Error('이용약관 및 개인정보 처리방침에 동의해 주세요');
  const checked = validateNickname(rawNickname);
  if (!checked.ok) throw new Error(checked.error ?? '닉네임을 확인해 주세요');
  const state = await loadState();
  const user = requireUser(state);
  const key = nicknameKey(checked.nickname);

  if (key === nicknameKey(PIKI_GUIDE_NICKNAME)) {
    throw new Error('이미 사용 중인 닉네임이에요');
  }
  const owner = state.nicknames[key];
  if (owner && owner !== user.uid) {
    throw new Error('이미 사용 중인 닉네임이에요');
  }
  if (user.nickname && nicknameKey(user.nickname) === key) {
    // 같은 닉네임 재확인 — 그대로 저장
  }
  if (user.nickname) {
    // 닉네임은 1회만 설정 (변경 불가)
    throw new Error('닉네임은 한 번 정하면 바꿀 수 없어요');
  }
  state.nicknames[key] = user.uid;
  user.nickname = checked.nickname;
  user.termsAcceptedAtMs = Date.now();
  state.users[user.uid] = user;
  await saveState(state);
  return user;
}

// ---------------------------------------------------------------------------
// 피드 · 질문 · 답변
// ---------------------------------------------------------------------------

export async function previewListQuestions(): Promise<CommunityQuestion[]> {
  const state = await loadState();
  return visibleQuestions(state);
}

export async function previewAskQuestion(input: {
  title: string;
  body: string;
  game?: string;
}): Promise<CommunityQuestion> {
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 2) throw new Error('질문 제목을 2자 이상 적어 주세요');
  if (body.length < 2) throw new Error('질문 내용을 2자 이상 적어 주세요');
  if (title.length > 80) throw new Error('질문 제목은 80자 이하로 적어 주세요');
  if (body.length > 1000) throw new Error('질문 내용은 1000자 이하로 적어 주세요');

  const state = await loadState();
  const user = requireProfile(state);
  const remaining = cooldownRemainingMs('question', user, Date.now());
  if (remaining > 0) {
    throw new Error('질문은 1시간에 1개만 올릴 수 있어요');
  }
  const now = Date.now();
  const question: CommunityQuestion = {
    id: `q-${now.toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
    authorUid: user.uid,
    authorNickname: user.nickname ?? '',
    title,
    body,
    game: input.game?.trim() || undefined,
    createdAtMs: now,
    answerCount: 0,
    reportCount: 0,
    hidden: false,
    answers: [],
  };
  state.questions.unshift(question);
  user.lastQuestionAtMs = now;
  grantMissionInternal(state, user, 'ask_question');
  state.users[user.uid] = user;
  await saveState(state);
  return { ...question };
}

export async function previewPostAnswer(questionId: string, rawBody: string): Promise<CommunityAnswer> {
  const body = rawBody.trim();
  if (body.length < 2) throw new Error('답변을 2자 이상 적어 주세요');
  if (body.length > 1000) throw new Error('답변은 1000자 이하로 적어 주세요');

  const state = await loadState();
  const user = requireProfile(state);
  const remaining = cooldownRemainingMs('answer', user, Date.now());
  if (remaining > 0) {
    throw new Error('답변은 1시간에 1개만 달 수 있어요');
  }
  const question = findQuestion(state, questionId);
  const now = Date.now();
  const answer: CommunityAnswer = {
    id: `a-${now.toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`,
    questionId,
    authorUid: user.uid,
    authorNickname: user.nickname ?? '',
    body,
    createdAtMs: now,
    likeCount: 0,
    reportCount: 0,
    hidden: false,
  };
  question.answers.push(answer);
  question.answerCount = question.answers.length;
  user.lastAnswerAtMs = now;
  grantMissionInternal(state, user, 'post_answer');
  state.users[user.uid] = user;
  await saveState(state);
  return answer;
}

// ---------------------------------------------------------------------------
// 좋아요 (+1P, 자기 답변 불가, 1인 1좋아요)
// ---------------------------------------------------------------------------

export async function previewToggleLike(
  questionId: string,
  answerId: string,
): Promise<{ liked: boolean; likeCount: number; pointsDelta: number }> {
  const state = await loadState();
  const user = requireProfile(state);
  const { a: answer } = findAnswer(state, questionId, answerId);
  if (answer.authorUid === user.uid) {
    throw new Error('자기 답변에는 좋아요를 누를 수 없어요');
  }
  const key = `${user.uid}_${answerId}`;
  const already = Boolean(state.likes[key]);
  let pointsDelta = 0;

  if (already) {
    delete state.likes[key];
    answer.likeCount = Math.max(0, answer.likeCount - 1);
    // 좋아요 취소 시 받았던 +1P도 함께 회수 (재좋아요 어뷰징 방지)
    const author = state.users[answer.authorUid];
    if (author) {
      author.points = Math.max(0, author.points - 1);
      state.users[author.uid] = author;
      pointsDelta = -1;
    }
  } else {
    state.likes[key] = true;
    answer.likeCount += 1;
    const author = state.users[answer.authorUid];
    if (author) {
      author.points = Math.max(0, author.points) + 1;
      state.users[author.uid] = author;
      pointsDelta = 1;
    }
  }
  await saveState(state);
  return { liked: !already, likeCount: answer.likeCount, pointsDelta };
}

export async function previewHasLikedAnswer(questionId: string, answerId: string): Promise<boolean> {
  const state = await loadState();
  const uid = state.currentUid;
  if (!uid) return false;
  return Boolean(state.likes[`${uid}_${answerId}`]);
}

/** 내가 좋아요 누른 답변 id 목록 (화면 표시용) */
export async function previewLikedAnswerIds(): Promise<string[]> {
  const state = await loadState();
  const uid = state.currentUid;
  if (!uid) return [];
  const prefix = `${uid}_`;
  return Object.keys(state.likes)
    .filter(k => k.startsWith(prefix) && state.likes[k])
    .map(k => k.slice(prefix.length));
}

// ---------------------------------------------------------------------------
// 신고 (5개 카테고리 · 3회 누적 자동 숨김) · 차단
// ---------------------------------------------------------------------------

export async function previewReportTarget(
  target: ReportTarget,
  category: ReportCategory,
): Promise<{ reportCount: number; hidden: boolean }> {
  if (!REPORT_CATEGORIES.includes(category)) throw new Error('신고 카테고리를 선택해 주세요');
  const state = await loadState();
  const user = requireProfile(state);
  if (target.authorUid === PIKI_GUIDE_UID) {
    throw new Error('피키 가이드 글은 신고할 수 없어요');
  }
  if (target.authorUid === user.uid) throw new Error('내 글은 신고할 수 없어요');

  const reportId = `${target.type}_${target.id}_${user.uid}`;
  if (state.reports.some(r => r.id === reportId)) {
    throw new Error('이미 신고한 글이에요');
  }

  let reportCount = 0;
  let hidden = false;
  if (target.type === 'question') {
    const q = state.questions.find(item => item.id === target.id);
    if (!q) throw new Error('신고할 질문을 찾지 못했어요');
    q.reportCount += 1;
    q.hidden = q.reportCount >= REPORT_AUTO_HIDE_COUNT;
    reportCount = q.reportCount;
    hidden = q.hidden;
  } else {
    const { a } = findAnswer(state, target.questionId ?? '', target.id);
    a.reportCount += 1;
    a.hidden = a.reportCount >= REPORT_AUTO_HIDE_COUNT;
    reportCount = a.reportCount;
    hidden = a.hidden;
  }

  state.reports.push({
    id: reportId,
    targetType: target.type,
    targetId: target.id,
    questionId: target.questionId,
    reporterUid: user.uid,
    category,
    createdAtMs: Date.now(),
  });
  await saveState(state);
  return { reportCount, hidden };
}

export async function previewBlockUser(uid: string, nickname?: string): Promise<void> {
  if (!uid || uid === PIKI_GUIDE_UID) throw new Error('이 사용자는 차단할 수 없어요');
  const state = await loadState();
  const user = requireProfile(state);
  if (uid === user.uid) throw new Error('나 자신은 차단할 수 없어요');
  const list = new Set(state.blocks[user.uid] ?? []);
  list.add(uid);
  state.blocks[user.uid] = [...list];
  await saveState(state);
  void nickname;
}

export async function previewUnblockUser(uid: string): Promise<void> {
  const state = await loadState();
  const user = requireProfile(state);
  state.blocks[user.uid] = (state.blocks[user.uid] ?? []).filter(id => id !== uid);
  await saveState(state);
}

export async function previewListBlocked(): Promise<BlockedUser[]> {
  const state = await loadState();
  const uid = state.currentUid;
  if (!uid) return [];
  const ids = state.blocks[uid] ?? [];
  return ids.map(id => {
    const q = state.questions.find(item => item.authorUid === id);
    const a = state.questions.flatMap(item => item.answers).find(item => item.authorUid === id);
    const u = state.users[id];
    return {
      uid: id,
      nickname: u?.nickname ?? q?.authorNickname ?? a?.authorNickname ?? '알 수 없음',
      blockedAtMs: Date.now(),
    };
  });
}

// ---------------------------------------------------------------------------
// 랭킹 · 미션 · 포인트
// ---------------------------------------------------------------------------

export async function previewGetRanking(): Promise<RankingEntry[]> {
  const state = await loadState();
  const me = state.currentUid;
  return Object.values(state.users)
    .filter(u => Boolean(u.nickname))
    .sort((a, b) => b.points - a.points || a.createdAtMs - b.createdAtMs)
    .slice(0, 50)
    .map((u, index) => ({
      rank: index + 1,
      uid: u.uid,
      nickname: u.nickname ?? '',
      points: u.points,
      title: titleForPoints(u.points),
      isMe: u.uid === me,
    }));
}

export async function previewRecordMission(
  key: MissionKey,
): Promise<{ user: CommunityUser | null; granted: boolean }> {
  if (!MISSION_DEFS.some(m => m.key === key)) return { user: null, granted: false };
  const state = await loadState();
  const uid = state.currentUid;
  const user = uid ? state.users[uid] : undefined;
  if (!user) {
    // 로그인 전이면 저장해 두었다가 로그인 직후 지급
    if (!state.pendingMissions.includes(key)) {
      state.pendingMissions.push(key);
      await saveState(state);
    }
    return { user: null, granted: false };
  }
  const granted = grantMissionInternal(state, user, key);
  state.users[user.uid] = user;
  await saveState(state);
  return { user, granted };
}

/** 보상형 광고 보상: 질문/답변 쿨타임 즉시 초기화 (하루 사용 한도는 UI 쪽 rewardedQuota 가 관리) */
export async function previewResetCooldown(kind: 'question' | 'answer'): Promise<CommunityUser> {
  const state = await loadState();
  const user = requireProfile(state);
  if (kind === 'question') user.lastQuestionAtMs = 0;
  else user.lastAnswerAtMs = 0;
  state.users[user.uid] = user;
  await saveState(state);
  return user;
}

export async function previewGetUser(): Promise<CommunityUser | null> {
  const state = await loadState();
  if (!state.currentUid) return null;
  return state.users[state.currentUid] ?? null;
}

export { completedMissionCount, QUESTION_COOLDOWN_MS, ANSWER_COOLDOWN_MS };
