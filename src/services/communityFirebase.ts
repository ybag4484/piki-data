import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import * as firebaseAuthModule from 'firebase/auth';
import {
  GoogleAuthProvider,
  getAuth,
  initializeAuth,
  signInWithCredential,
  signOut as fbSignOut,
  type Auth,
  type Persistence,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

import { PIKI_GUIDE_NICKNAME, PIKI_GUIDE_UID } from '../data/pikiGuideSeeds';
import {
  ANSWER_COOLDOWN_MS,
  MISSION_DEFS,
  MISSION_REWARD_POINTS,
  QUESTION_COOLDOWN_MS,
  REPORT_AUTO_HIDE_COUNT,
  REPORT_CATEGORIES,
  buildGuideQuestions,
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
import { getFirebaseConfig } from './firebaseConfig';

/**
 * `가짜 AI` 커뮤니티 — Firebase 실서비스 엔진 (Firebase Auth Google 로그인 + Cloud Firestore)
 *
 * - EXPO_PUBLIC_FIREBASE_API_KEY / PROJECT_ID / APP_ID 가 설정된 경우에만 호출됩니다.
 * - 보안 규칙은 저장소 루트의 `firestore.rules` 와 동일한 전제를 따릅니다.
 */

const PENDING_MISSIONS_KEY = '@piki_ssalmeok/community-pending-missions/v1';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

function ensureFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  const cfg = getFirebaseConfig();
  if (!cfg) throw new Error('Firebase 설정이 없어요. 미리보기 모드로 동작합니다.');
  if (!appInstance) {
    appInstance = getApps().length > 0 ? getApp() : initializeApp({
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket,
      messagingSenderId: cfg.messagingSenderId,
      appId: cfg.appId,
    });
  }
  if (!authInstance) {
    try {
      // React Native 번들(@firebase/auth rn 빌드)에는 getReactNativePersistence 가 포함되어 있지만
      // 타입 정의(브라우저 기준)에는 없어서 런타임에 안전하게 꺼내 씁니다.
      const getRnPersistence = (
        firebaseAuthModule as unknown as {
          getReactNativePersistence?: (storage: unknown) => Persistence;
        }
      ).getReactNativePersistence;
      authInstance = getRnPersistence
        ? initializeAuth(appInstance, { persistence: getRnPersistence(AsyncStorage) })
        : getAuth(appInstance);
    } catch {
      authInstance = getAuth(appInstance);
    }
  }
  if (!dbInstance) {
    try {
      // React Native 에서는 롱폴링이 안정적입니다.
      dbInstance = initializeFirestore(appInstance, { experimentalForceLongPolling: true });
    } catch {
      dbInstance = getFirestore(appInstance);
    }
  }
  return { app: appInstance, auth: authInstance, db: dbInstance };
}

function mapFirebaseError(err: unknown): Error {
  const e = err as { code?: string; message?: string };
  const code = e?.code ?? '';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return new Error('권한이 없어요. firestore.rules 가 게시됐는지 확인해 주세요.');
  }
  if (code === 'auth/network-request-failed' || code === 'unavailable') {
    return new Error('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  if (err instanceof Error) return err;
  return new Error(String(err));
}

async function withError<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw mapFirebaseError(err);
  }
}

function currentUid(): string {
  const { auth } = ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('먼저 구글로 로그인해 주세요');
  return uid;
}

function mapUser(uid: string, data: Record<string, unknown> | undefined, fallbackEmail?: string | null): CommunityUser {
  const d = data ?? {};
  const missionsRaw = (d.missions && typeof d.missions === 'object' ? d.missions : {}) as Partial<Record<MissionKey, boolean>>;
  const missions = emptyMissions();
  for (const def of MISSION_DEFS) missions[def.key] = Boolean(missionsRaw[def.key]);
  return {
    uid,
    nickname: typeof d.nickname === 'string' && d.nickname.trim() ? d.nickname : null,
    email: typeof d.email === 'string' ? d.email : fallbackEmail ?? null,
    points: Number(d.points ?? 0),
    missions,
    termsAcceptedAtMs: d.termsAcceptedAtMs ? Number(d.termsAcceptedAtMs) : null,
    lastQuestionAtMs: Number(d.lastQuestionAtMs ?? 0),
    lastAnswerAtMs: Number(d.lastAnswerAtMs ?? 0),
    createdAtMs: Number(d.createdAtMs ?? Date.now()),
  };
}

async function loadPendingMissions(): Promise<MissionKey[]> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_MISSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MissionKey[]) : [];
  } catch {
    return [];
  }
}

async function savePendingMissions(list: MissionKey[]): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_MISSIONS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

async function ensureUserDoc(uid: string, email: string | null): Promise<CommunityUser> {
  const { db } = ensureFirebase();
  const userRef = doc(db, 'users', uid);
  await runTransaction(db, async tx => {
    const snap = await tx.get(userRef);
    if (!snap.exists()) {
      tx.set(userRef, {
        uid,
        nickname: null,
        points: 0,
        missions: emptyMissions(),
        termsAcceptedAtMs: null,
        lastQuestionAtMs: 0,
        lastAnswerAtMs: 0,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      });
    }
  });
  const snap = await getDoc(userRef);
  return mapUser(uid, snap.data(), email);
}

// ---------------------------------------------------------------------------
// 세션 · 로그인 · 닉네임
// ---------------------------------------------------------------------------

export async function firebaseLoadSession(): Promise<CommunityUser | null> {
  return withError(async () => {
    const { auth } = ensureFirebase();
    const u = auth.currentUser;
    if (!u) return null;
    const { db } = ensureFirebase();
    const snap = await getDoc(doc(db, 'users', u.uid));
    if (!snap.exists()) return await ensureUserDoc(u.uid, u.email ?? null);
    return mapUser(u.uid, snap.data(), u.email ?? null);
  });
}

export async function firebaseSignInWithGoogleIdToken(idToken: string): Promise<CommunityUser> {
  return withError(async () => {
    const { auth } = ensureFirebase();
    const credential = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(auth, credential);
    const u = result.user;
    let user = await ensureUserDoc(u.uid, u.email ?? null);

    // 로그인 전에 달성해 둔 미션 먼저 지급
    const pending = await loadPendingMissions();
    for (const key of pending) {
      user = (await firebaseRecordMission(key)).user ?? user;
    }
    await savePendingMissions([]);

    // 로그인 미션 (+2P, 1회)
    user = (await firebaseRecordMission('login')).user ?? user;
    return user;
  });
}

export async function firebaseSignOut(): Promise<void> {
  const { auth } = ensureFirebase();
  await fbSignOut(auth);
}

export async function firebaseClaimNickname(
  rawNickname: string,
  opts: { termsAccepted: boolean },
): Promise<CommunityUser> {
  if (!opts.termsAccepted) throw new Error('이용약관 및 개인정보 처리방침에 동의해 주세요');
  const checked = validateNickname(rawNickname);
  if (!checked.ok) throw new Error(checked.error ?? '닉네임을 확인해 주세요');
  const nickname = checked.nickname;
  const key = nicknameKey(nickname);
  if (key === nicknameKey(PIKI_GUIDE_NICKNAME)) throw new Error('이미 사용 중인 닉네임이에요');

  return withError(async () => {
    const uid = currentUid();
    const { db } = ensureFirebase();
    const nickRef = doc(db, 'nicknames', key);
    const userRef = doc(db, 'users', uid);
    const now = Date.now();
    const user = await runTransaction(db, async tx => {
      const nickSnap = await tx.get(nickRef);
      const userSnap = await tx.get(userRef);
      if (nickSnap.exists() && nickSnap.data()?.uid !== uid) {
        throw new Error('이미 사용 중인 닉네임이에요');
      }
      const data = userSnap.data() ?? {};
      if (typeof data.nickname === 'string' && data.nickname && data.nickname !== nickname) {
        throw new Error('닉네임은 한 번 정하면 바꿀 수 없어요');
      }
      tx.set(nickRef, { uid, nickname, createdAtMs: now });
      if (userSnap.exists()) {
        tx.update(userRef, { nickname, termsAcceptedAtMs: now, updatedAtMs: now });
      } else {
        tx.set(userRef, {
          uid,
          nickname,
          points: 0,
          missions: emptyMissions(),
          termsAcceptedAtMs: now,
          lastQuestionAtMs: 0,
          lastAnswerAtMs: 0,
          createdAtMs: now,
          updatedAtMs: now,
        });
      }
      return mapUser(
        uid,
        { ...data, nickname, termsAcceptedAtMs: now },
        ensureFirebase().auth.currentUser?.email ?? null,
      );
    });
    return user;
  });
}

// ---------------------------------------------------------------------------
// 피드 · 질문 · 답변
// ---------------------------------------------------------------------------

function mapAnswer(questionId: string, id: string, data: Record<string, unknown>): CommunityAnswer {
  return {
    id,
    questionId,
    authorUid: String(data.authorUid ?? ''),
    authorNickname: String(data.authorNickname ?? '알 수 없음'),
    body: String(data.body ?? ''),
    createdAtMs: Number(data.createdAtMs ?? 0),
    likeCount: Number(data.likeCount ?? 0),
    reportCount: Number(data.reportCount ?? 0),
    hidden: Boolean(data.hidden),
  };
}

export async function firebaseListQuestions(): Promise<CommunityQuestion[]> {
  return withError(async () => {
    const { db } = ensureFirebase();
    const uid = ensureFirebase().auth.currentUser?.uid ?? null;
    const blocked = new Set((await firebaseListBlocked()).map(b => b.uid));
    const likedIds = uid ? new Set(await firebaseLikedAnswerIds()) : new Set<string>();

    const qSnap = await getDocs(
      query(collection(db, 'questions'), orderBy('createdAtMs', 'desc'), limit(60)),
    );
    const remote: CommunityQuestion[] = [];
    for (const qDoc of qSnap.docs) {
      const d = qDoc.data();
      if (d.hidden === true) continue;
      if (blocked.has(String(d.authorUid ?? ''))) continue;
      const aSnap = await getDocs(
        query(collection(db, 'questions', qDoc.id, 'answers'), orderBy('createdAtMs', 'asc'), limit(100)),
      );
      const answers = aSnap.docs
        .map(aDoc => mapAnswer(qDoc.id, aDoc.id, aDoc.data()))
        .filter(a => !a.hidden && !blocked.has(a.authorUid));
      remote.push({
        id: qDoc.id,
        authorUid: String(d.authorUid ?? ''),
        authorNickname: String(d.authorNickname ?? '알 수 없음'),
        title: String(d.title ?? ''),
        body: String(d.body ?? ''),
        game: typeof d.game === 'string' && d.game ? d.game : undefined,
        createdAtMs: Number(d.createdAtMs ?? 0),
        answerCount: answers.length,
        reportCount: Number(d.reportCount ?? 0),
        hidden: false,
        answers,
      });
    }

    // 피키 가이드 시드 FAQ 20건은 Firebase 연결 후에도 공식 FAQ 로 항상 함께 표시
    const guide = buildGuideQuestions().map(q => ({
      ...q,
      answers: q.answers.map(a => ({
        ...a,
        likeCount: a.likeCount + (likedIds.has(a.id) ? 1 : 0),
      })),
    }));

    return [...guide, ...remote].sort((a, b) => b.createdAtMs - a.createdAtMs);
  });
}

export async function firebaseAskQuestion(input: {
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

  return withError(async () => {
    const uid = currentUid();
    const { db } = ensureFirebase();
    const user = await firebaseGetUser();
    if (!user?.nickname) throw new Error('닉네임을 먼저 정해 주세요');
    const remaining = cooldownRemainingMs('question', user, Date.now());
    if (remaining > 0) throw new Error('질문은 1시간에 1개만 올릴 수 있어요');

    const now = Date.now();
    const qRef = doc(collection(db, 'questions'));
    const batch = writeBatch(db);
    const question: CommunityQuestion = {
      id: qRef.id,
      authorUid: uid,
      authorNickname: user.nickname,
      title,
      body,
      game: input.game?.trim() || undefined,
      createdAtMs: now,
      answerCount: 0,
      reportCount: 0,
      hidden: false,
      answers: [],
    };
    batch.set(qRef, {
      authorUid: uid,
      authorNickname: user.nickname,
      title,
      body,
      game: question.game ?? null,
      createdAtMs: now,
      answerCount: 0,
      reportCount: 0,
      hidden: false,
    });
    batch.update(doc(db, 'users', uid), { lastQuestionAtMs: now, updatedAtMs: now });
    await batch.commit();
    await firebaseRecordMission('ask_question');
    return question;
  });
}

export async function firebasePostAnswer(questionId: string, rawBody: string): Promise<CommunityAnswer> {
  const body = rawBody.trim();
  if (body.length < 2) throw new Error('답변을 2자 이상 적어 주세요');
  if (body.length > 1000) throw new Error('답변은 1000자 이하로 적어 주세요');

  return withError(async () => {
    const uid = currentUid();
    const { db } = ensureFirebase();
    const user = await firebaseGetUser();
    if (!user?.nickname) throw new Error('닉네임을 먼저 정해 주세요');
    const remaining = cooldownRemainingMs('answer', user, Date.now());
    if (remaining > 0) throw new Error('답변은 1시간에 1개만 달 수 있어요');

    const now = Date.now();
    const aRef = doc(collection(db, 'questions', questionId, 'answers'));
    const batch = writeBatch(db);
    const answer: CommunityAnswer = {
      id: aRef.id,
      questionId,
      authorUid: uid,
      authorNickname: user.nickname,
      body,
      createdAtMs: now,
      likeCount: 0,
      reportCount: 0,
      hidden: false,
    };
    batch.set(aRef, {
      authorUid: uid,
      authorNickname: user.nickname,
      body,
      createdAtMs: now,
      likeCount: 0,
      reportCount: 0,
      hidden: false,
    });
    batch.update(doc(db, 'questions', questionId), { answerCount: increment(1) });
    batch.update(doc(db, 'users', uid), { lastAnswerAtMs: now, updatedAtMs: now });
    await batch.commit();
    await firebaseRecordMission('post_answer');
    return answer;
  });
}

// ---------------------------------------------------------------------------
// 좋아요 (+1P · 자기 답변 불가 · 1인 1좋아요)
// ---------------------------------------------------------------------------

export async function firebaseToggleLike(
  questionId: string,
  answer: CommunityAnswer,
): Promise<{ liked: boolean; likeCount: number; pointsDelta: number }> {
  return withError(async () => {
    const uid = currentUid();
    const { db } = ensureFirebase();
    if (answer.authorUid === uid) throw new Error('자기 답변에는 좋아요를 누를 수 없어요');

    const likeRef = doc(db, 'likes', `${uid}_${answer.id}`);

    // 피키 가이드 FAQ 좋아요: 좋아요 기록만 남기고 포인트/문서 수정은 없음
    if (answer.isGuide || answer.authorUid === PIKI_GUIDE_UID) {
      const snap = await getDoc(likeRef);
      if (snap.exists()) {
        await deleteDoc(likeRef);
        return { liked: false, likeCount: Math.max(0, answer.likeCount - 1), pointsDelta: 0 };
      }
      await setDoc(likeRef, {
        answerId: answer.id,
        questionId,
        uid,
        authorUid: answer.authorUid,
        createdAtMs: Date.now(),
      });
      return { liked: true, likeCount: answer.likeCount + 1, pointsDelta: 0 };
    }

    return runTransaction(db, async tx => {
      const likeSnap = await tx.get(likeRef);
      const answerRef = doc(db, 'questions', questionId, 'answers', answer.id);
      const answerSnap = await tx.get(answerRef);
      if (!answerSnap.exists()) throw new Error('답변을 찾지 못했어요');
      const authorRef = doc(db, 'users', answer.authorUid);
      const authorSnap = await tx.get(authorRef);
      const currentLikes = Math.max(0, Number(answerSnap.data()?.likeCount ?? 0));

      if (likeSnap.exists()) {
        tx.delete(likeRef);
        tx.update(answerRef, { likeCount: Math.max(0, currentLikes - 1) });
        if (authorSnap.exists()) {
          tx.update(authorRef, {
            points: Math.max(0, Number(authorSnap.data()?.points ?? 0) - 1),
          });
        }
        return { liked: false, likeCount: Math.max(0, currentLikes - 1), pointsDelta: authorSnap.exists() ? -1 : 0 };
      }
      tx.set(likeRef, {
        answerId: answer.id,
        questionId,
        uid,
        authorUid: answer.authorUid,
        createdAtMs: Date.now(),
      });
      tx.update(answerRef, { likeCount: currentLikes + 1 });
      if (authorSnap.exists()) {
        tx.update(authorRef, {
          points: Math.max(0, Number(authorSnap.data()?.points ?? 0)) + 1,
        });
      }
      return { liked: true, likeCount: currentLikes + 1, pointsDelta: authorSnap.exists() ? 1 : 0 };
    });
  });
}

export async function firebaseLikedAnswerIds(): Promise<string[]> {
  const { db, auth } = ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const snap = await getDocs(query(collection(db, 'likes'), where('uid', '==', uid)));
  return snap.docs.map(d => String(d.data().answerId ?? ''));
}

// ---------------------------------------------------------------------------
// 신고 · 차단
// ---------------------------------------------------------------------------

export async function firebaseReportTarget(
  target: ReportTarget,
  category: ReportCategory,
): Promise<{ reportCount: number; hidden: boolean }> {
  if (!REPORT_CATEGORIES.includes(category)) throw new Error('신고 카테고리를 선택해 주세요');
  return withError(async () => {
    const uid = currentUid();
    const { db } = ensureFirebase();
    const me = await firebaseGetUser();
    if (!me?.nickname) throw new Error('닉네임을 먼저 정해 주세요');
    if (target.authorUid === PIKI_GUIDE_UID) throw new Error('피키 가이드 글은 신고할 수 없어요');
    if (target.authorUid === uid) throw new Error('내 글은 신고할 수 없어요');

    const reportRef = doc(db, 'reports', `${target.type}_${target.id}_${uid}`);
    const nextCount = Math.max(0, target.reportCount ?? 0) + 1;
    const hidden = nextCount >= REPORT_AUTO_HIDE_COUNT;
    const batch = writeBatch(db);
    batch.set(reportRef, {
      targetType: target.type,
      targetId: target.id,
      questionId: target.questionId ?? null,
      reporterUid: uid,
      targetAuthorUid: target.authorUid,
      category,
      createdAtMs: Date.now(),
    });
    if (target.type === 'question') {
      batch.update(doc(db, 'questions', target.id), { reportCount: nextCount, hidden });
    } else {
      batch.update(doc(db, 'questions', target.questionId ?? '', 'answers', target.id), {
        reportCount: nextCount,
        hidden,
      });
    }
    await batch.commit();
    return { reportCount: nextCount, hidden };
  });
}

export async function firebaseBlockUser(uid: string, nickname?: string): Promise<void> {
  if (!uid || uid === PIKI_GUIDE_UID) throw new Error('이 사용자는 차단할 수 없어요');
  return withError(async () => {
    const me = currentUid();
    if (uid === me) throw new Error('나 자신은 차단할 수 없어요');
    const { db } = ensureFirebase();
    await setDoc(doc(db, 'users', me, 'blocks', uid), {
      uid,
      nickname: nickname ?? null,
      blockedAtMs: Date.now(),
    });
  });
}

export async function firebaseUnblockUser(uid: string): Promise<void> {
  return withError(async () => {
    const me = currentUid();
    const { db } = ensureFirebase();
    await deleteDoc(doc(db, 'users', me, 'blocks', uid));
  });
}

export async function firebaseListBlocked(): Promise<BlockedUser[]> {
  const { db, auth } = ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const snap = await getDocs(collection(db, 'users', uid, 'blocks'));
  return snap.docs.map(d => ({
    uid: String(d.data().uid ?? d.id),
    nickname: String(d.data().nickname ?? '알 수 없음'),
    blockedAtMs: Number(d.data().blockedAtMs ?? 0),
  }));
}

// ---------------------------------------------------------------------------
// 랭킹 · 미션 · 포인트
// ---------------------------------------------------------------------------

export async function firebaseGetRanking(): Promise<RankingEntry[]> {
  return withError(async () => {
    const { db } = ensureFirebase();
    const me = ensureFirebase().auth.currentUser?.uid ?? null;
    const snap = await getDocs(query(collection(db, 'users'), orderBy('points', 'desc'), limit(50)));
    const entries: RankingEntry[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const nickname = typeof data.nickname === 'string' ? data.nickname : '';
      if (!nickname) continue;
      const points = Number(data.points ?? 0);
      entries.push({
        rank: entries.length + 1,
        uid: d.id,
        nickname,
        points,
        title: titleForPoints(points),
        isMe: d.id === me,
      });
    }
    return entries;
  });
}

export async function firebaseRecordMission(
  key: MissionKey,
): Promise<{ user: CommunityUser | null; granted: boolean }> {
  if (!MISSION_DEFS.some(m => m.key === key)) return { user: null, granted: false };
  const { auth } = ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid) {
    const pending = await loadPendingMissions();
    if (!pending.includes(key)) {
      pending.push(key);
      await savePendingMissions(pending);
    }
    return { user: null, granted: false };
  }
  return withError(async () => {
    const { db } = ensureFirebase();
    const userRef = doc(db, 'users', uid);
    return runTransaction(db, async tx => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) return { user: null, granted: false };
      const data = snap.data();
      const missions = { ...emptyMissions(), ...(data.missions ?? {}) } as Record<MissionKey, boolean>;
      if (missions[key]) {
        return { user: mapUser(uid, data, auth.currentUser?.email ?? null), granted: false };
      }
      missions[key] = true;
      const points = Math.max(0, Number(data.points ?? 0)) + MISSION_REWARD_POINTS;
      tx.update(userRef, { [`missions.${key}`]: true, points, updatedAtMs: Date.now() });
      return {
        user: mapUser(
          uid,
          { ...data, missions, points },
          auth.currentUser?.email ?? null,
        ),
        granted: true,
      };
    });
  });
}

/** 보상형 광고 보상: 질문/답변 쿨타임 즉시 초기화 (하루 사용 한도는 UI 쪽 rewardedQuota 가 관리) */
export async function firebaseResetCooldown(kind: 'question' | 'answer'): Promise<CommunityUser> {
  return withError(async () => {
    const uid = currentUid();
    const { db } = ensureFirebase();
    const userRef = doc(db, 'users', uid);
    const field = kind === 'question' ? 'lastQuestionAtMs' : 'lastAnswerAtMs';
    await updateDoc(userRef, { [field]: 0, updatedAtMs: Date.now() });
    const snap = await getDoc(userRef);
    return mapUser(uid, snap.data(), ensureFirebase().auth.currentUser?.email ?? null);
  });
}

export async function firebaseGetUser(): Promise<CommunityUser | null> {
  const { auth } = ensureFirebase();
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  return withError(async () => {
    const { db } = ensureFirebase();
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return mapUser(uid, snap.data(), auth.currentUser?.email ?? null);
  });
}

export { ANSWER_COOLDOWN_MS, QUESTION_COOLDOWN_MS };
