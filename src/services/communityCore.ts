/**
 * `가짜 AI` 커뮤니티 — 공용 타입 · 상수 · 순수 헬퍼
 * (미리보기 모드와 Firebase 모드가 같은 규칙을 쓰도록 한 곳에 모음)
 */
import { PIKI_GUIDE_NICKNAME, PIKI_GUIDE_SEEDS, PIKI_GUIDE_UID } from '../data/pikiGuideSeeds';

export type CommunityMode = 'firebase' | 'preview';

export type MissionKey = 'login' | 'add_game' | 'ask_question' | 'post_answer' | 'copy_coupon';

export const REPORT_CATEGORIES = [
  '스팸·도배',
  '욕설·비방',
  '허위정보·사기유도',
  '광고·외부링크',
  '기타',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export type ReportTargetType = 'question' | 'answer';

/** 쿨타임 (밀리초) — 질문 1시간 · 답변 1시간 (3600초) */
export const QUESTION_COOLDOWN_SECONDS = 3600;
export const ANSWER_COOLDOWN_SECONDS = 3600;
export const QUESTION_COOLDOWN_MS = QUESTION_COOLDOWN_SECONDS * 1000;
export const ANSWER_COOLDOWN_MS = ANSWER_COOLDOWN_SECONDS * 1000;

/** 신고 누적 자동 숨김 기준 */
export const REPORT_AUTO_HIDE_COUNT = 3;

/** 미션 1개 보상 포인트 */
export const MISSION_REWARD_POINTS = 2;

export interface MissionDef {
  key: MissionKey;
  label: string;
  hint: string;
  reward: number;
}

export const MISSION_DEFS: MissionDef[] = [
  { key: 'login', label: '구글 로그인 완료', hint: '가짜 AI에서 로그인하고 시작하기', reward: 2 },
  { key: 'add_game', label: '게임 관리에서 게임 1개 추가', hint: '게임 관리 탭에서 게임 추가', reward: 2 },
  { key: 'ask_question', label: '가짜 AI에 질문 1개 올리기', hint: '질문 올리기 버튼으로 올리기', reward: 2 },
  { key: 'post_answer', label: '가짜 AI에 답변 1개 달기', hint: '질문을 열고 답변 달기', reward: 2 },
  { key: 'copy_coupon', label: '쿠폰 1개 복사해보기', hint: '쿠폰함에서 코드 누르기', reward: 2 },
];

export const MISSION_TOTAL_POINTS = MISSION_DEFS.reduce((sum, m) => sum + m.reward, 0); // 10

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;
export const NICKNAME_PATTERN = /^[가-힣a-zA-Z0-9_]+$/;

/** 예약어 — 피키 가이드/운영자 사칭 방지 */
export const RESERVED_NICKNAMES = [
  '피키 가이드',
  '피키가이드',
  'pikiguide',
  '피키',
  '운영자',
  '관리자',
  'admin',
  'administrator',
  'system',
  'piki',
];

export interface TitleTier {
  name: string;
  minPoints: number;
}

/** 칭호 배지: 쌀알 0~9P · 참새 10~29P · 황금부리 30~99P · 쌀먹도사 100P+ */
export const TITLE_TIERS: TitleTier[] = [
  { name: '쌀알', minPoints: 0 },
  { name: '참새', minPoints: 10 },
  { name: '황금부리', minPoints: 30 },
  { name: '쌀먹도사', minPoints: 100 },
];

export function titleForPoints(points: number): TitleTier {
  let current = TITLE_TIERS[0];
  for (const tier of TITLE_TIERS) {
    if (points >= tier.minPoints) current = tier;
  }
  return current;
}

export function emptyMissions(): Record<MissionKey, boolean> {
  return { login: false, add_game: false, ask_question: false, post_answer: false, copy_coupon: false };
}

export interface CommunityUser {
  uid: string;
  /** 아직 닉네임을 정하지 않았으면 null */
  nickname: string | null;
  email?: string | null;
  points: number;
  missions: Record<MissionKey, boolean>;
  termsAcceptedAtMs?: number | null;
  lastQuestionAtMs?: number;
  lastAnswerAtMs?: number;
  createdAtMs: number;
}

export interface CommunityAnswer {
  id: string;
  questionId: string;
  authorUid: string;
  authorNickname: string;
  body: string;
  createdAtMs: number;
  likeCount: number;
  reportCount: number;
  hidden: boolean;
  /** 피키 가이드 공식 FAQ 답변 여부 */
  isGuide?: boolean;
}

export interface CommunityQuestion {
  id: string;
  authorUid: string;
  authorNickname: string;
  title: string;
  body: string;
  /** 선택 태그(게임명 등) */
  game?: string;
  createdAtMs: number;
  answerCount?: number;
  reportCount: number;
  hidden: boolean;
  isGuide?: boolean;
  answers: CommunityAnswer[];
}

export interface RankingEntry {
  rank: number;
  uid: string;
  nickname: string;
  points: number;
  title: TitleTier;
  isMe?: boolean;
}

export interface BlockedUser {
  uid: string;
  nickname: string;
  blockedAtMs: number;
}

export interface ReportTarget {
  type: ReportTargetType;
  id: string;
  authorUid: string;
  authorNickname?: string;
  questionId?: string;
  excerpt?: string;
  /** 현재까지 누적된 신고 수 (자동 숨김 판정용) */
  reportCount?: number;
}

export interface CooldownState {
  kind: 'question' | 'answer';
  /** 남은 시간(ms) */
  remainingMs: number;
  totalMs: number;
}

/** 닉네임 정규화(소문자 비교 키) */
export function nicknameKey(nickname: string): string {
  return nickname.trim().toLowerCase().replace(/\s+/g, '');
}

export function validateNickname(raw: string): {
  ok: boolean;
  nickname: string;
  error?: string;
} {
  const nickname = raw.trim().replace(/\s+/g, ' ');
  if (nickname.length < NICKNAME_MIN) {
    return { ok: false, nickname, error: `닉네임은 ${NICKNAME_MIN}자 이상이어야 해요` };
  }
  if (nickname.length > NICKNAME_MAX) {
    return { ok: false, nickname, error: `닉네임은 ${NICKNAME_MAX}자 이하로 정해 주세요` };
  }
  if (!NICKNAME_PATTERN.test(nickname)) {
    return { ok: false, nickname, error: '한글·영문·숫자·밑줄(_)만 쓸 수 있어요' };
  }
  if (RESERVED_NICKNAMES.includes(nickname.toLowerCase()) || RESERVED_NICKNAMES.includes(nicknameKey(nickname))) {
    return { ok: false, nickname, error: '사용할 수 없는 예약된 닉네임이에요' };
  }
  return { ok: true, nickname };
}

/** 남은 쿨타임(ms) — 질문 1시간 / 답변 1시간 (3600초) */
export function cooldownRemainingMs(
  kind: 'question' | 'answer',
  user: Pick<CommunityUser, 'lastQuestionAtMs' | 'lastAnswerAtMs'> | null | undefined,
  now: number = Date.now(),
): number {
  if (!user) return 0;
  const total = kind === 'question' ? QUESTION_COOLDOWN_MS : ANSWER_COOLDOWN_MS;
  const last = (kind === 'question' ? user.lastQuestionAtMs : user.lastAnswerAtMs) ?? 0;
  if (!last) return 0;
  const elapsed = now - last;
  if (elapsed >= total) return 0;
  return Math.max(0, total - elapsed);
}

/** 남은 시간을 "59:42" / "00:58" 처럼 MM:SS 로 표시 (최대 60:00) */
export function formatCooldown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/** 상대 시간 표시: "방금 전" / "12분 전" / "3시간 전" / "12/26 15:30" */
export function formatRelativeTime(ms: number, now: number = Date.now()): string {
  if (!ms) return '';
  const diff = Math.max(0, now - ms);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}일 전`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 완료한 미션 수 */
export function completedMissionCount(user: CommunityUser | null | undefined): number {
  if (!user) return 0;
  return MISSION_DEFS.filter(m => user.missions?.[m.key]).length;
}

export function allMissionsDone(user: CommunityUser | null | undefined): boolean {
  return completedMissionCount(user) === MISSION_DEFS.length;
}

/** 시드 FAQ 20건을 커뮤니티 질문/답변 형태로 변환 (피키 가이드 공식 배지) */
export function buildGuideQuestions(): CommunityQuestion[] {
  return PIKI_GUIDE_SEEDS.map(seed => ({
    id: seed.id,
    authorUid: PIKI_GUIDE_UID,
    authorNickname: PIKI_GUIDE_NICKNAME,
    title: seed.question,
    body: seed.body,
    game: seed.tag,
    createdAtMs: seed.createdAtMs,
    answerCount: 1,
    reportCount: 0,
    hidden: false,
    isGuide: true,
    answers: [
      {
        id: `${seed.id}-a`,
        questionId: seed.id,
        authorUid: PIKI_GUIDE_UID,
        authorNickname: PIKI_GUIDE_NICKNAME,
        body: seed.answer,
        createdAtMs: seed.createdAtMs + 1000,
        likeCount: seed.likes,
        reportCount: 0,
        hidden: false,
        isGuide: true,
      },
    ],
  }));
}
