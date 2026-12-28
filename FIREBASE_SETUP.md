# 🔥 Firebase 설정 가이드 (무료 Spark 플랜) — `가짜 AI` 커뮤니티 · FCM 푸시

`가짜 AI` 탭과 0원 FCM 토픽 푸시는 **Firebase 설정을 하지 않아도 미리보기 모드(로컬)** 로 바로 동작합니다.
아래 순서대로 하면 **Google 로그인 · Cloud Firestore · FCM 푸시**가 실제로 연결됩니다. 모두 **무료 Spark 플랜** 범위에서 시작할 수 있어요.

> 지금 당장 Expo Go에서 테스트 가능한 것 — 질문·답변·좋아요·랭킹·신고·차단·쿨타임(질문 1시간 · 답변 1시간)·미션·보상형 광고 시뮬레이션·인피드 슬림 배너 플레이스홀더·게임 슬롯 광고 안내
> Firebase 설정 후 실서비스되는 것 — 실제 Google 로그인(여러 기기에서 같은 계정), Firestore에 저장되는 공용 게시판/랭킹, FCM 토픽 푸시 수신(개발/배포 빌드)

---

## 0. 준비물

- Google 계정 (AdMob·Play Console 공용)
- <https://console.firebase.google.com> 에서 새 프로젝트 만들기 (요금제: **Spark(무료)**)
- Android 패키지명: **`com.piki.ssalmeok`** (app.json 의 `expo.android.package`)

---

## 1. Firebase 프로젝트 생성

1. <https://console.firebase.google.com> → **프로젝트 만들기** → 이름(예: `piki-ssalmeok`) → Google 애널리틱스는 꺼도 됨 → 만들기.
2. 왼쪽 **빌드 → Authentication → 시작하기**.
3. **Sign-in method → Google → 사용 설정** → 지원 이메일 선택 → 저장.
4. 같은 화면의 **웹 SDK 구성**에서 **Web client ID**(`…apps.googleusercontent.com`)를 복사해 둡니다
   → `.env` 의 `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` 에 들어갑니다.

## 2. Android 앱 등록 · google-services.json

1. 프로젝트 개요 → **앱 추가(Android)**:
   - Android 패키지 이름: `com.piki.ssalmeok`
   - 앱 닉네임: `쌀먹비서 피키`
2. **SHA-1** 지문을 등록합니다. (Google 로그인이 동작하려면 필수)
   - 개발/디버그 키: `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android`
   - EAS 빌드 키: `eas credentials` → Android → Keystore → SHA-1 fingerprint 확인
   - Firebase 콘솔 → 프로젝트 설정 → 일반 → 내 앱 → **SHA 인증서 지문 추가**
3. `google-services.json` 다운로드 → **`apps/piki-android/google-services.json`** 에 저장 (절대 공개 저장소에 올리지 마세요).
4. Firebase 콘솔의 앱 설정에서 **Android 클라이언트 ID** 도 확인 → `.env` 의 `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` 에 넣습니다.

## 3. Cloud Firestore 생성 + 보안 규칙 게시

1. 왼쪽 **빌드 → Firestore Database → 데이터베이스 만들기**
   - **프로덕션 모드**로 시작 → 위치: `asia-northeast3(서울)` 권장 → 사용 설정.
2. **규칙** 탭 → 저장소 루트의 **`firestore.rules`** 전체를 붙여 넣고 **게시**.
   (CLI를 쓴다면 `firebase deploy --only firestore:rules` 도 가능합니다.)

`firestore.rules` 에 들어 있는 서버 검증:

| 규칙 | 내용 |
|---|---|
| 닉네임 유일성 | `nicknames/{소문자 닉네임}` 문서가 이미 있으면 생성 실패 = 중복 불가 · 한 번 정하면 변경 불가 |
| 1인 1좋아요 | `likes/{uid}_{answerId}` 문서 id 고정 · 같은 답변에 두 번 불가 |
| 자기 답변 좋아요 금지 | `likes` 생성 시 `authorUid != uid`, 답변 `likeCount` 증가도 본인 불가 |
| 신고 카테고리 5종 | `스팸·도배`, `욕설·비방`, `허위정보·사기유도`, `광고·외부링크`, `기타` 만 허용 · 자기 글 신고 불가 · 1인 1신고 |
| 신고 3회 자동 숨김 | `reportCount +1` 과 함께 `hidden = (reportCount >= 3)` 만 허용 |
| 쿨타임 (서버 검증) | **질문 1시간(3,600,000ms) · 답변 1시간(3,600,000ms)** — `users/{uid}.lastQuestionAtMs / lastAnswerAtMs` 와 비교 |
| 첫 가이드 미션 1회 | 미션 완료 개수 × 2P 만큼만 포인트 증가 허용 (재지급 불가) |
| 본인 글 외 수정 금지 | 질문·답변의 제목/본문/내용 수정·삭제는 작성자 본인만 (답변 수 증가·신고 누적만 예외 필드) |

## 4. 웹 앱 등록 → `.env` 값 채우기

1. 프로젝트 개요 → **앱 추가(웹)** → 앱 닉네임(예: `piki-web`) → 등록.
2. 표시되는 `firebaseConfig` 값을 `apps/piki-android/.env` 에 옮깁니다. (`cp .env.example .env`)

```dotenv
EXPO_PUBLIC_FIREBASE_API_KEY=AIza...
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=piki-ssalmeok.firebaseapp.com
EXPO_PUBLIC_FIREBASE_PROJECT_ID=piki-ssalmeok
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=piki-ssalmeok.appspot.com
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789012
EXPO_PUBLIC_FIREBASE_APP_ID=1:123456789012:web:abcdef123456
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=123456789012-xxxx.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=123456789012-yyyy.apps.googleusercontent.com
```

> 이 값들은 앱 식별용 **공개 값**입니다. `google-services.json`·서비스 계정 JSON 처럼 비밀값에 가까운 파일은 `.env` 나 저장소에 커밋하지 마세요.
> `EXPO_PUBLIC_*` 은 빌드 시 번들에 인라인되므로 **값을 바꾸면 앱을 다시 시작(Expo) 또는 다시 빌드(EAS)** 해야 반영됩니다.
> `.env` 에 위 3개(`API_KEY`·`PROJECT_ID`·`APP_ID`)가 채워지면 `가짜 AI` 탭의 **`미리보기 모드`** 배지가 사라지고 실제 로그인 화면이 됩니다.

## 5. Google 로그인 리디렉트 URI

- 앱은 `expo-auth-session` 의 Google ID 토큰 요청을 사용합니다.
- Firebase 콘솔 → Authentication → Google 제공업체의 **웹 SDK 구성**에 승인된 리디렉트 URI가 자동 등록됩니다.
- Android 개발 빌드에서 앱으로 돌아오는 리디렉트는 `com.piki.ssalmeok:/oauthredirect` (expo-auth-session 기본값) 입니다.
  Google Cloud Console → **API 및 서비스 → 사용자 인증 정보 → OAuth 2.0 클라이언트 ID(Android)** 에 패키지명 `com.piki.ssalmeok` + SHA-1 이 등록돼 있어야 합니다.
- Expo Go 에서의 Google 로그인은 제한이 있을 수 있으니, 실서비스 확인은 **`eas build --profile preview` APK** 에서 하세요.

## 6. FCM 토픽 푸시 (`piki_{gameId}_{kind}`)

### 6-1. 앱 (APK / 개발 빌드)

앱 `package.json` 에는 이미 아래 패키지가 들어 있습니다.

- `@react-native-firebase/app` · `@react-native-firebase/messaging`
- `firebase` (Auth · Firestore)

`app.json` 에서 **google-services.json 연결**과 **플러그인**을 추가합니다. (파일이 없을 때는 추가하지 마세요 — 현재 Expo Go 미리보기는 그대로 동작합니다.)

```jsonc
{
  "expo": {
    "android": {
      "package": "com.piki.ssalmeok",
      "googleServicesFile": "./google-services.json"
      // … 기존 설정 유지
    },
    "plugins": [
      // … 기존 플러그인 유지
      "@react-native-firebase/app",
      "@react-native-firebase/messaging"
    ]
  }
}
```

그다음 다시 빌드합니다: `npm run eas:preview`

- **Expo Go**: `RNGoogleMobileAdsModule` · `NativeRNFBTurboMessaging` 네이티브 모듈이 없으므로 구독 요청은 자동으로 **로컬 상태 폴백** (크래시 없음). 설정 모달에 "FCM 토픽 구독 N개 연결됨" 대신 Expo Go 안내가 표시됩니다.
- **APK / 개발 빌드**: 설정에서 켜 둔 **게임 × 종류(점검·라이브·쿠폰)** 만큼 실제로 `piki_bt-3967_maint` 같은 토픽을 구독/해제합니다.
  - 토픽 이름 규칙: `piki_{gameId}_{kind}` — `gameId` 는 `bt-{바로템ID}` (예: `piki_bt-3967_maint`) 이고, 백엔드 `backend/fcm_push.py` 와 같은 규칙입니다.
  - 푸시 알림 전체 OFF → 모든 토픽 해제 / 종류별 OFF → 해당 종류 토픽 해제 / 게임별 스위치 OFF → 그 게임·종류 토픽 해제.
  - 방해금지 시간(기본 01:00~08:00)에는 앱이 켜져 있을 때 도착한 알림 배너·소리를 조용히 건너뜁니다.

### 6-2. 백엔드 (GitHub Actions · 0원 경로)

`backend/fcm_push.py` 는 FCM HTTP v1 API 로 새 알림만 `piki_{gameId}_{kind}` 토픽에 발송합니다.

1. Firebase 콘솔 → **프로젝트 설정 → 서비스 계정 → 새 비공개 키 생성** → JSON 다운로드.
2. GitHub 저장소(`ybag4484/piki-data`) → **Settings → Secrets and variables → Actions → New repository secret**
   - 이름: `FCM_SERVICE_ACCOUNT_JSON`
   - 값: 다운로드한 JSON **내용 전체**를 그대로 붙여 넣기 (또는 파일 경로를 넣어도 됨)
   - (선택) `FCM_PROJECT_ID` — 비워 두면 서비스 계정 JSON 의 `project_id` 사용
3. 워크플로 파일을 github.com 에서 **한 번만** 붙여 넣기:
   - 저장소 → `.github/workflows/hourly-scrape.yml` → 연필(편집) 아이콘
   - 이 저장소의 **`docs/hourly-scrape.workflow.yml` 내용 전체**를 복사해 덮어쓰기 → **Commit changes**
   - 이 파일에는 이미 `cron: "*/10 * * * *"` 와 `env: FCM_SERVICE_ACCOUNT_JSON: ${{ secrets.FCM_SERVICE_ACCOUNT_JSON }}` 가 들어 있습니다.
   - (GitHub App 권한상 워크플로 파일은 API로 푸시할 수 없어서, 이 한 단계만 github.com 웹에서 해 주세요.)
4. 동작:
   - `FCM_SERVICE_ACCOUNT_JSON` 이 없으면 발송을 **skip** 하고 스크래퍼는 평소처럼 정상 종료합니다 (0원 · 무에러).
   - 새 알림이 생기면 `public/alerts.json` 의 이전 목록과 비교해 **새 id만** 토픽으로 발송합니다. (`PUSH_ENABLED=0` 이면 발송 안 함 · `--no-push` 옵션도 있음)
   - 가이드: 행동 요령 테스트는 `python3 backend/fcm_push.py --status` / `python3 backend/scraper.py --games sol-enchant --dry-run` 로 확인.

## 7. Firestore 데이터 구조 (참고)

| 컬렉션 | 필드 | 비고 |
|---|---|---|
| `users/{uid}` | `nickname`, `points`, `missions{login,add_game,ask_question,post_answer,copy_coupon}`, `termsAcceptedAtMs`, `lastQuestionAtMs`, `lastAnswerAtMs`, `createdAtMs`, `updatedAtMs` | 이메일은 저장하지 않음 (Auth 에만) · 공개 읽기(랭킹용) |
| `users/{uid}/blocks/{blockedUid}` | `uid`, `nickname`, `blockedAtMs` | 본인만 읽기/쓰기 |
| `nicknames/{소문자 닉네임}` | `uid`, `nickname`, `createdAtMs` | 유일성 보장 · 수정 불가 |
| `questions/{questionId}` | `authorUid`, `authorNickname`, `title`, `body`, `game`, `createdAtMs`, `answerCount`, `reportCount`, `hidden` | |
| `questions/{questionId}/answers/{answerId}` | `authorUid`, `authorNickname`, `body`, `createdAtMs`, `likeCount`, `reportCount`, `hidden` | |
| `likes/{uid}_{answerId}` | `answerId`, `questionId`, `uid`, `authorUid`, `createdAtMs` | 1인 1좋아요 |
| `reports/{targetType}_{targetId}_{uid}` | `targetType`, `targetId`, `questionId`, `reporterUid`, `targetAuthorUid`, `category`, `createdAtMs` | 클라이언트 읽기 불가 |

- `피키 가이드` FAQ 20건은 Firestore에 넣지 않아도 **앱에 내장된 공식 시드**(`src/data/pikiGuideSeeds.ts`)로 항상 표시됩니다.
- **쿨타임**: 질문 1시간 · 답변 1시간 (3600초). UI 카운트다운은 `59:42 남음` 형태(MM:SS)로 표시됩니다.
- **보상형 광고 쿨타임 초기화**: 질문 3회 / 답변 3회 (하루, 각각) — 기기 로컬 카운터(`src/services/rewardedQuota.ts`)가 날짜가 바뀌면 리셋합니다. 보상 지급 시 `lastQuestionAtMs`(또는 `lastAnswerAtMs`)를 0으로 되돌려 즉시 쿨타임을 해제합니다. (규칙은 이 0 업데이트를 허용)
- **게임 슬롯**: 5개까지 무료, 6번째 게임부터 게임 1개를 추가할 때마다 보상형 광고 1회 시청 후 추가됩니다.

## 8. 관리자 스크립트 (신고 누적 · 스팸/외부링크 정리 초안)

Firebase 연결 후 아래 환경변수를 준 상태에서 실행합니다. (`FCM_SERVICE_ACCOUNT_JSON` 재사용 — Firestore 권한 포함)

```bash
export FCM_SERVICE_ACCOUNT_JSON=/path/to/service-account.json
export FIREBASE_PROJECT_ID=piki-ssalmeok

python3 backend/moderate_reports.py            # 조회만 (dry-run)
python3 backend/moderate_reports.py --json     # JSON 으로 상세 출력
python3 backend/moderate_reports.py --apply    # 신고 3회 누적 · 스팸/외부링크 의심 글을 hidden=true 로 숨김
```

- `--apply` 는 **삭제하지 않고 `hidden=true`** 만 표시합니다 (되돌릴 수 있음).
- 신고 누적 3회 이상, 외부링크·스팸 키워드(카톡/텔레그램/입금/대리작업…), 반복 문자 도배를 감지합니다.
- 환경변수가 없으면 아무것도 하지 않고 `skipped` 안내만 출력합니다.

## 8-1. 무료 Gemini API 요약 (선택 · 0원)

모든 알림(점검·라이브·쿠폰)의 `내용 요약 보기` 를 무료 티어 Gemini 로 더 깔끔하게 만들 수 있습니다. 규칙 요약을 먼저 즉시 채우고, `GEMINI_API_KEY` 가 있으면 실행당 `GEMINI_MAX_CALLS` 건씩 (요약이 없던 기존 알림 포함) 최신순으로 Gemini 요약으로 승격합니다. 키가 없거나 실패·할당량 초과면 규칙 요약을 그대로 유지하므로 요약이 비는 알림은 없습니다.

1. <https://aistudio.google.com/apikey> 접속 → **Create API key** → 키 복사
2. GitHub 저장소 → **Settings → Secrets and variables → Actions → New repository secret** → 이름 `GEMINI_API_KEY`, 값에 붙여 넣기
3. 워크플로(`docs/hourly-scrape.workflow.yml` 를 github.com 의 `.github/workflows/hourly-scrape.yml` 에 붙여넣기)의 Run hourly scraper `env` 에 `GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}` 줄이 있는지 확인 (이미 들어 있음)

- 모델: `GEMINI_MODEL` 환경변수(기본 `gemini-3.6-flash`) · 실행당 호출 상한 `GEMINI_MAX_CALLS`(기본 8)
- 비용 절약: `alerts.json` 에 `summarySource: "gemini"` / `"curated"` 로 저장된 글은 재요약하지 않고 캐시 재사용 · 수동 큐레이션(`curated`)은 절대 덮어쓰지 않음 · 이미 만든 `rules` 요약은 유지
- 자세한 규칙·한계: `backend/README.md` 의 “요약 정제 · 무료 Gemini 요약” 절

## 9. 문제 해결

| 증상 | 확인 |
|---|---|
| `가짜 AI` 에 `미리보기 모드` 가 계속 보임 | `.env` 의 `EXPO_PUBLIC_FIREBASE_API_KEY`·`PROJECT_ID`·`APP_ID` 를 채웠는지, 앱을 다시 시작/빌드했는지 확인 |
| `권한이 없어요. firestore.rules 가 게시됐는지…` | Firestore 규칙 탭에 `firestore.rules` 전체를 게시했는지 확인 |
| Google 로그인이 열리지 않음 / `DEVELOPER_ERROR` | Android OAuth 클라이언트에 패키지명 `com.piki.ssalmeok` + SHA-1 등록 · `.env` 의 클라이언트 ID 확인 |
| 질문/답변이 "1시간에 1개만" | 정상입니다. 쿨타임 1시간 · 보상형 광고로 즉시 초기화(하루 각 3회) 가능 |
| 푸시가 안 옴 | ① APK/개발 빌드인지(Expo Go는 원격 푸시 제한) ② 알림 권한 ③ 설정 → 푸시 알림 전체/종류 ON ④ 방해금지 시간 ⑤ 워크플로에 `FCM_SERVICE_ACCOUNT_JSON` Secret 전달 여부 |
| GitHub Actions 에서 푸시가 skip | Secret 이 없거나 `PUSH_ENABLED=0` 이면 정상 skip (0원 · 무에러). Secret 이름이 정확히 `FCM_SERVICE_ACCOUNT_JSON` 인지 확인 |

## 10. 비용 메모 (Spark 무료)

- FCM 푸시: **무료** (토픽 구독 포함)
- Firestore: 무료 일일 읽기 5만 · 쓰기 2만 · 삭제 2만 · 저장 1GiB (소규모 커뮤니티에 충분)
- Firebase Authentication(Google 로그인): 무료
- GitHub Actions + GitHub Pages: 공개 저장소 기준 무료
- 주의: Firestore 는 카드 등록 없이 Spark 로 시작하며, 무료 한도를 넘으면 그날은 읽기/쓰기가 제한됩니다. (자동 과금 없음)
