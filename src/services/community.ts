import { isFirebaseConfigured } from './firebaseConfig';
import {
  firebaseAskQuestion,
  firebaseBlockUser,
  firebaseClaimNickname,
  firebaseGetRanking,
  firebaseGetUser,
  firebaseLikedAnswerIds,
  firebaseListBlocked,
  firebaseListQuestions,
  firebaseLoadSession,
  firebasePostAnswer,
  firebaseRecordMission,
  firebaseReportTarget,
  firebaseResetCooldown,
  firebaseSignInWithGoogleIdToken,
  firebaseSignOut,
  firebaseToggleLike,
  firebaseUnblockUser,
} from './communityFirebase';
import {
  previewAskQuestion,
  previewBlockUser,
  previewClaimNickname,
  previewGetRanking,
  previewGetUser,
  previewLikedAnswerIds,
  previewListBlocked,
  previewListQuestions,
  previewLoadSession,
  previewPostAnswer,
  previewRecordMission,
  previewReportTarget,
  previewResetCooldown,
  previewSignIn,
  previewSignOut,
  previewToggleLike,
  previewUnblockUser,
} from './communityPreview';
import type {
  BlockedUser,
  CommunityAnswer,
  CommunityMode,
  CommunityQuestion,
  CommunityUser,
  MissionKey,
  RankingEntry,
  ReportCategory,
  ReportTarget,
} from './communityCore';

export * from './communityCore';

/**
 * `가짜 AI` 커뮤니티 파사드
 *
 * - `EXPO_PUBLIC_FIREBASE_*` 설정이 있으면 Firebase Auth(Google) + Cloud Firestore 모드
 * - 없으면(지금 Expo Go 미리보기) 로컬 AsyncStorage 미리보기 모드 — 모든 흐름 동일하게 동작
 */

export function getCommunityMode(): CommunityMode {
  return isFirebaseConfigured ? 'firebase' : 'preview';
}

export const communityMode: CommunityMode = getCommunityMode();

export async function loadSession(): Promise<CommunityUser | null> {
  return communityMode === 'firebase' ? firebaseLoadSession() : previewLoadSession();
}

/** 미리보기 모드 전용: Google 로그인 "체험" 계정으로 로그인 */
export async function signInPreviewAccount(): Promise<CommunityUser> {
  if (communityMode === 'firebase') throw new Error('Firebase 모드에서는 Google 로그인을 사용해 주세요');
  return previewSignIn();
}

/** Firebase 모드 전용: Google OAuth ID 토큰으로 Firebase Auth 로그인 */
export async function signInWithGoogleIdToken(idToken: string): Promise<CommunityUser> {
  if (communityMode !== 'firebase') return previewSignIn();
  return firebaseSignInWithGoogleIdToken(idToken);
}

export async function signOutCommunity(): Promise<void> {
  return communityMode === 'firebase' ? firebaseSignOut() : previewSignOut();
}

export async function claimNickname(
  rawNickname: string,
  opts: { termsAccepted: boolean },
): Promise<CommunityUser> {
  return communityMode === 'firebase'
    ? firebaseClaimNickname(rawNickname, opts)
    : previewClaimNickname(rawNickname, opts);
}

export async function listQuestions(): Promise<CommunityQuestion[]> {
  return communityMode === 'firebase' ? firebaseListQuestions() : previewListQuestions();
}

export async function likedAnswerIds(): Promise<string[]> {
  return communityMode === 'firebase' ? firebaseLikedAnswerIds() : previewLikedAnswerIds();
}

export async function askQuestion(input: {
  title: string;
  body: string;
  game?: string;
}): Promise<CommunityQuestion> {
  return communityMode === 'firebase' ? firebaseAskQuestion(input) : previewAskQuestion(input);
}

export async function postAnswer(questionId: string, body: string): Promise<CommunityAnswer> {
  return communityMode === 'firebase'
    ? firebasePostAnswer(questionId, body)
    : previewPostAnswer(questionId, body);
}

export async function toggleAnswerLike(
  questionId: string,
  answer: CommunityAnswer,
): Promise<{ liked: boolean; likeCount: number; pointsDelta: number }> {
  return communityMode === 'firebase'
    ? firebaseToggleLike(questionId, answer)
    : previewToggleLike(questionId, answer.id);
}

export async function reportTarget(
  target: ReportTarget,
  category: ReportCategory,
): Promise<{ reportCount: number; hidden: boolean }> {
  return communityMode === 'firebase'
    ? firebaseReportTarget(target, category)
    : previewReportTarget(target, category);
}

export async function blockUser(uid: string, nickname?: string): Promise<void> {
  return communityMode === 'firebase'
    ? firebaseBlockUser(uid, nickname)
    : previewBlockUser(uid, nickname);
}

export async function unblockUser(uid: string): Promise<void> {
  return communityMode === 'firebase' ? firebaseUnblockUser(uid) : previewUnblockUser(uid);
}

export async function listBlocked(): Promise<BlockedUser[]> {
  return communityMode === 'firebase' ? firebaseListBlocked() : previewListBlocked();
}

export async function getRanking(): Promise<RankingEntry[]> {
  return communityMode === 'firebase' ? firebaseGetRanking() : previewGetRanking();
}

export async function recordMission(
  key: MissionKey,
): Promise<{ user: CommunityUser | null; granted: boolean }> {
  return communityMode === 'firebase' ? firebaseRecordMission(key) : previewRecordMission(key);
}

/** 보상형 광고 보상: 질문/답변 쿨타임 즉시 초기화 */
export async function resetCooldown(kind: 'question' | 'answer'): Promise<CommunityUser> {
  return communityMode === 'firebase' ? firebaseResetCooldown(kind) : previewResetCooldown(kind);
}

export async function getUser(): Promise<CommunityUser | null> {
  return communityMode === 'firebase' ? firebaseGetUser() : previewGetUser();
}
