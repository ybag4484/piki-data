# 쌀먹비서 피키 (Android · Google Play)

> **게임 점검 · 라이브 요약 · 쿠폰 10분 자동 알림**

여러 게임의 공식 공지에서 **점검(정기·임시·연장·시작/완료)**, **라이브 방송 요약**, **새 쿠폰 코드**를
10분마다 모아 알려 주는 Android 앱입니다. Expo(React Native + TypeScript)로 만들었고 Google Play 출시를 목표로 합니다.

| 항목 | 내용 |
|---|---|
| 앱 이름 | 쌀먹비서 피키 |
| 패키지명 | `com.piki.ssalmeok` |
| 플랫폼 | Android 우선 (Google Play) · iOS 설정은 예비 |
| 프레임워크 | Expo SDK 58 · React Native 0.88 · React 19 · TypeScript (strict) |
| 디자인 | 집중 잘 되는 무채색·차콜 + 황금 쌀알(앰버) 포인트 · 라이트/다크 자동 |
| 수익화 | Google AdMob 하단 배너 · 목록 사이 슬림 배너(인피드) · 보상형 광고 (개발 빌드는 테스트 ID, 전면·앱오프닝 광고 없음) |
| 백엔드 | 무료 $0 경로(GitHub Actions + Pages 정적 JSON) 또는 FastAPI + SQLite + 푸시 |

---

## 주요 기능

1. **알림판 탭**
   - 필터 칩: `전체` · `점검` · `라이브` · `쿠폰` (건수 표시)
   - 점검 알림(정기/임시/연장/시작·완료), 라이브 방송 알림 + **`내용 요약 보기`** 펼치기(bullet 요약)
   - 쿠폰 소식, **`공지 원문 보기`** 외부 링크(`expo-linking` → 브라우저)
   - **다가오는 일정 메모** · 아래로 당겨 새로고침 · `지금 새로고침` 버튼
2. **게임 관리 탭**
   - **내 알림 게임**: 한 줄 컴팩트 목록(게임명 + 작은 ON/OFF 알약 `점검 · 라이브 · 쿠폰`) → 줄을 탭하면 세부 스위치 3개 + 게임 삭제(확인 단계) 펼침
   - **자동 수집 게임 21개**: 10분마다 자동 확인되는 게임 21개(`backend/games_registry.json` 의 `live`/`partial` 게임)만 표시 · 실시간 검색(초성 검색 지원: `ㄹㄴㅈ` → 리니지), 초성 칩(`전체`, `ㄱ~ㅎ`, `1~A`), 원탭 추가/빼기, 바로템 링크
   - **푸시 알림** 카드: 알림 권한 요청 + Expo Push Token 발급 + 서버 등록
3. **쿠폰함 탭**
   - 쿠폰 직접 추가(게임 선택 · 코드 · 보상/마감 메모)
   - 미사용 우선 정렬, 마감 지남 표시, **코드/복사 버튼 탭 → 네이티브 클립보드 복사(`expo-clipboard`)**, 사용 완료 체크, 삭제
4. **`가짜 AI` 탭 (4번째 탭 · 쌀먹 Q&A 커뮤니티)**
   - 상단 탭 바: `알림판` | `게임 관리` | `쿠폰함` | `가짜 AI` (4개 균등 너비)
   - 눈팅은 로그인 없이, 질문·답변·좋아요·신고할 때만 **Google 로그인 → 이용약관 동의 → 중복 불가 닉네임 설정**
   - `EXPO_PUBLIC_FIREBASE_*` 가 없으면 **미리보기 모드**(기기 로컬 AsyncStorage)로 모든 흐름이 동일하게 동작 · 설정하면 Firebase Auth + Cloud Firestore 실서비스 ([FIREBASE_SETUP.md](./FIREBASE_SETUP.md))
   - `피키 가이드` 공식 FAQ 시드 20건(참새 아이콘 + `피키 가이드` 배지) · 답변 좋아요 1개 = +1P(자기 답변/중복 불가)
   - 랭킹·칭호(`쌀알` 0~9P · `참새` 10~29P · `황금부리` 30~99P · `쌀먹도사` 100P+) · 신고 5개 카테고리(3회 누적 자동 숨김) · 사용자 차단
   - 쿨타임 **질문 1시간 · 답변 1시간(3600초)** — 카운트다운 표시, 보상형 광고로 즉시 초기화(질문/답변 각 하루 3회)
   - 첫 가이드 미션 5개(로그인 · 게임 추가 · 질문 · 답변 · 쿠폰 복사) 각 1회 +2P, 총 +10P
5. **⚙️ 설정 모달 (헤더 `⚙️ 설정` 버튼)**
   - 푸시 알림 전체 ON/OFF + 종류별(점검 · 라이브 · 쿠폰) ON/OFF → FCM 토픽 `piki_{gameId}_{kind}` 구독/해제와 연동
   - 방해금지 시간(기본 01:00~08:00, 30분 단위 조절) · 문의하기·게임 추가 요청 · 개인정보처리방침 · 앱 버전 · 캐시 초기화/즉시 새로고침
   - **게임 슬롯**: 5개까지 무료로 바로 추가, 6번째 게임부터는 게임 1개를 추가할 때마다 **보상형 광고 1회** 시청 후 추가
6. **사용 설명(`?`) 모달** → 단계별 가이드
7. **광고**: 하단 고정 배너(`AdBanner`) + 알림판·가짜 AI 리스트 6~7번째 뒤 슬림 1줄 배너(`InlineBannerAd`) + 보상형 광고(`rewardedAd.ts`, Expo Go는 시뮬레이션 모달) — Expo Go는 `RNGoogleMobileAdsModule` 체크로 크래시 없이 안전 폴백. 전면광고·앱오프닝 광고 없음
8. **0원 FCM 토픽 푸시**: 앱 `src/services/push.ts`(Expo Go 로컬 상태 · APK/개발 빌드 실제 구독) + 백엔드 `backend/fcm_push.py`(FCM HTTP v1, `FCM_SERVICE_ACCOUNT_JSON` 없으면 skip) + 워크플로 cron `*/10 * * * *`
9. **로컬 저장**: `AsyncStorage` (게임 설정 · 쿠폰함 · 설정 · 푸시 구독 상태 · 원격 알림 캐시 · 커뮤니티 미리보기 데이터) — 원격 동기화를 꺼도(`EXPO_PUBLIC_API_URL=off`) 내장 seed 데이터로 동작

---

## 폴더 구조

```text
apps/piki-android/
├── App.tsx                        # 화면 조립(헤더·히어로·탭·패널·배너·토스트·가이드)
├── index.ts                       # registerRootComponent(App)
├── app.json                       # Expo/Android 설정 (package com.piki.ssalmeok, plugins, AdMob 테스트 App ID)
├── eas.json                       # preview(APK) · production(AAB) · submit 프로필
├── package.json · tsconfig.json · expo-env.d.ts · .env.example · .gitignore
├── README.md                      # ← 이 문서
├── GOOGLE_PLAY_LAUNCH.md          # 출시 체크리스트 · AdMob 설정/수익화/데이터 보안 안내
├── privacy-policy.html            # 개인정보처리방침 초안 (Google 로그인·커뮤니티·FCM·AdMob 고지 포함)
├── FIREBASE_SETUP.md              # Firebase 무료 Spark 프로젝트로 가짜 AI 커뮤니티·FCM 연결하기
├── firestore.rules                # Firestore 보안 규칙 (닉네임 유일성·1인 1좋아요·신고·쿨타임·미션)
├── assets/
│   ├── icon.png                   # 1024×1024 앱 아이콘 (헤더 참새 마크로도 사용)
│   ├── adaptive-icon.png          # 1024×1024 Android 적응형 아이콘 앞면
│   ├── play-store-icon-512.png    # 512×512 스토어 아이콘 (Play 필수)
│   └── feature-graphic-1024x500.png  # 1024×500 그래픽 이미지 (Play 필수)
├── src/
│   ├── theme.ts                   # 라이트/다크 토큰 · useAppTheme()
│   ├── types.ts                   # AlertItem · ScheduleItem · GameConfig · CouponItem …
│   ├── utils.ts                   # 정렬/병합/초성 검색/만료 판정/시간 포맷
│   ├── storage.ts                 # AsyncStorage 저장소 헬퍼
│   ├── api.ts                     # /api/* → 정적 *.json 폴백 클라이언트 · 기기 등록
│   ├── notifications.ts           # expo-notifications 권한 · 채널 · Expo Push Token
│   ├── data/
│   │   ├── supportedGames.json    # 자동 수집 지원 게임 21개 (backend/games_registry.json live/partial, 2026-12-28 기준)
│   │   └── seedAlerts.ts          # 첫 실행용 검증 데이터 (개인정보 0)
│   └── components/
│       ├── Header.tsx · HeroCard.tsx · AlertBoard.tsx
│       ├── GamesTab.tsx · CouponsTab.tsx · GuideModal.tsx
│       ├── AdBanner.tsx · InlineBannerAd.tsx · RewardedAdModal.tsx · GameSlotGateModal.tsx
│       ├── SettingsModal.tsx · CommunityTab.tsx · community/CommunityModals.tsx
│       └── ui.tsx                 # Card · Badge · Chip · PillButton · Toggle 등
├── backend/                       # FastAPI + SQLite + APScheduler + 플랫폼 어댑터(자동 수집 21개 게임) + 테스트
├── public/                        # GitHub Pages 정적 JSON (10분마다 갱신 · .nojekyll)
└── .github/workflows/hourly-scrape.yml  # 10분마다 무료 스크래퍼 ($0 경로)
```

---

## 빠르게 시작하기

```bash
cd apps/piki-android
npm install
npx expo start               # 별도 .env 없이 바로 라이브 JSON 연결 (기본 주소 내장)
npm run typecheck            # TypeScript 검사
```

> **기본 데이터 주소 내장**: 따로 설정하지 않아도 `https://ybag4484.github.io/piki-data` 의 라이브 JSON을 읽습니다.
> **Firebase 없이도 미리보기 가능**: `가짜 AI` 탭은 Firebase 환경변수가 없으면 기기 로컬 미리보기 모드로 동작합니다.
> 실제 Google 로그인·Firestore·FCM 푸시 연결은 **[FIREBASE_SETUP.md](./FIREBASE_SETUP.md)** 를 보세요.
> `.env` 는 AdMob 배너 ID처럼 다른 값을 바꿀 때만 `cp .env.example .env` 로 만들면 됩니다.

### APK / AAB 빌드

```bash
npm install -g eas-cli
eas login
eas init                                  # app.json extra.eas.projectId 기록 (푸시 토큰에 필요)
npm run eas:preview                       # APK (실기기 테스트)
npm run eas:production                    # AAB (Play Console 업로드용)
```

자세한 출시 절차·AdMob 실제 ID 교체·Play Console 양식은 **[GOOGLE_PLAY_LAUNCH.md](./GOOGLE_PLAY_LAUNCH.md)** 를 따르세요.

---

## 환경변수 (`.env.example`)

| 변수 | 기본 | 설명 |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `https://ybag4484.github.io/piki-data` | 데이터 주소. 비우거나 `.env` 없이 실행해도 이 라이브 GitHub Pages 주소 사용. 다른 FastAPI 서버 주소로 바꾸거나 `off` 로 원격 동기화를 끌 수 있음 (그때는 내장 seed 데이터만) |
| `EXPO_PUBLIC_EAS_PROJECT_ID` | (없음) | `eas init` 이 `app.json` 에 쓴 projectId 대체용 (푸시 토큰 발급) |
| `EXPO_PUBLIC_ADMOB_BANNER_ID` | (없음) | 프로덕션 하단 배너 광고 단위 ID. 비우면 프로덕션에서 배너 미표시 |
| `EXPO_PUBLIC_ADMOB_REWARDED_ID` | 테스트 Rewarded ID | 보상형 광고 단위 ID (쿨타임 초기화 하루 3회 · 게임 슬롯 6번째부터) |
| `EXPO_PUBLIC_ADMOB_NATIVE_ID` | 테스트 배너 ID | 목록 사이 슬림 배너(인피드) 광고 단위 ID |
| `EXPO_PUBLIC_FIREBASE_API_KEY` · `EXPO_PUBLIC_FIREBASE_PROJECT_ID` · `EXPO_PUBLIC_FIREBASE_APP_ID` 외 | (없음) | `가짜 AI` 커뮤니티 Firebase 실서비스 설정. 비우면 미리보기(로컬) 모드 — [FIREBASE_SETUP.md](./FIREBASE_SETUP.md) |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` · `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` | (없음) | Google 로그인 OAuth 클라이언트 ID |

> 앱이 아닌 **백엔드/GitHub Actions 전용 선택 환경변수**: `FCM_SERVICE_ACCOUNT_JSON`(FCM 토픽 푸시) · `GEMINI_API_KEY`(무료 티어 Gemini 요약, 없으면 규칙 정제 폴백) · `GEMINI_MODEL`(기본 `gemini-2.5-flash`). 발급·등록 방법은 `FIREBASE_SETUP.md` · `backend/README.md`.
>
> `EXPO_PUBLIC_*` 값은 빌드 시 앱 번들에 인라인됩니다. 바꾸면 **다시 빌드**해야 반영됩니다.
> 비밀값(서비스 계정 JSON, API 키)은 여기에 넣지 마세요.

---

## 알림 데이터 (10분 자동 확인)

- **무료 경로 ($0/월)**: GitHub Actions(`.github/workflows/hourly-scrape.yml`)가 10분마다(`*/10 * * * *`) `backend/scraper.py` 를 실행해
  `public/alerts.json` · `coupons.json` · `schedules.json` 을 갱신 → GitHub Pages 로 서빙 → 앱은 기본값 `https://ybag4484.github.io/piki-data` 로 읽음.
  (푸시 발송은 없음 — 앱을 열거나 새로고침할 때 최신 소식 반영. 정적 Pages 에는 기기 등록 서버가 없어 푸시 등록은 FastAPI 서버 경로에서만 동작)
- **서버 경로**: `backend/` FastAPI + SQLite + APScheduler. `GET /api/alerts · /api/coupons · /api/schedules`,
  `POST /api/devices/register`(푸시 토큰·알림 게임 등록). 새 소식이 발견되면 Expo Push API 로 푸시 발송(기본 10분 간격).
- 자동 수집 대상 **21개 게임**(전부 `live`): 리니지M · 리니지 클래식 · 아이온2 · 컴투스프로야구V26 · 로드나인 · SOL:enchant (솔인챈트) · 도깨비의세계 · 제우스:오만의 신 · RF온라인 넥스트 · 메이플스토리 · 패스 오브 엑자일 2 (POE2) · 로스트아크 · 메이플랜드 · 던전앤파이터 · 월드 오브 워크래프트: 포에버 (와우 포에버) · 디아블로2 레저렉션 · 마비노기 · 오딘: 발할라 라이징 · 서든어택 · 리니지 (리마스터) · 이클립스:더 어웨이크닝
  (플랫폼 어댑터·게임별 엔드포인트·확장법은 `backend/README.md`)
- 게임 관리 탭의 `자동 수집 게임` 목록은 위 21개 게임을 `src/data/supportedGames.json` 으로 번들한 것이며, 10분마다 자동 확인되지 않는 게임은 목록에 나오지 않습니다.

---

## 데이터 · 권리 안내

- `src/data/supportedGames.json`: 자동 수집 지원 게임 21개 (2026-12-28 기준, `backend/games_registry.json` 에서 추출한 오프라인 번들)
- `src/data/seedAlerts.ts` / `public/*.json`: 2026-12-26 공식 공지 확인 기준의 초기 데이터
- **개인정보 없음**: 이 저장소의 어떤 파일에도 운영자/사용자의 이름·전화번호·이메일·생년월일 등 개인 데이터가 들어 있지 않습니다.
- 각 게임명·상표는 해당 권리자의 자산이며, 본 앱은 게임사와 무관한 비공식 정보 알림 도우미입니다.

---

## 라이선스 · 사용 메모

- 개인 프로젝트용 소스입니다. 게임사 공지·쿠폰 정보의 저작권은 각 게임사에 있으며, 앱은 **제목·요약·원문 링크**만 표시합니다.
- 외부 공지 게시판은 구조가 바뀔 수 있으므로 스크래퍼 어댑터(`backend/adapters/`)는 주기적으로 점검·확장이 필요합니다.
