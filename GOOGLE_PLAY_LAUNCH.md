# 쌀먹비서 피키 — Google Play 출시 가이드

> 대상: `/workspace/apps/piki-android/` (Expo SDK 58 · React Native · TypeScript · Android)
> 브랜드: **쌀먹비서 피키** · 한 줄 소개: **게임 점검 · 라이브 요약 · 쿠폰 10분 자동 알림**
> 패키지명: `com.piki.ssalmeok` · 버전: `1.0.0` (versionCode `1`)

이 문서는 **코드를 건드리지 않고 그대로 따라 하면 `.aab` 빌드 → Google Play 제출**까지 갈 수 있게 정리한 순서입니다.
`<...>` 로 표시된 값(계정·URL·이메일 등)은 운영자님이 직접 채워 넣으세요.

---

## 0. 한눈에 보는 순서

1. [ ] Node.js LTS 설치 → `npm install` → `npx expo start` 로 화면 확인
2. [ ] (기본 연결됨) 데이터 주소는 `https://ybag4484.github.io/piki-data` 가 기본값으로 내장됨 — 다른 서버로 바꿀 때만 `.env` 에 `EXPO_PUBLIC_API_URL` 지정 (`backend/README.md` 의 **GitHub Actions + Pages** 참고)
3. [ ] **AdMob 계정 생성 → 실제 App ID / 배너 단위 ID 로 교체** (3장)
4. [ ] `eas init` → `eas build -p android --profile preview` 로 APK 실기기 테스트 (4장)
5. [ ] Google Play Console 가입($25) → 앱 만들기 → 스토어 등록정보 작성 (5장)
6. [ ] 앱 콘텐츠 양식: 개인정보처리방침 URL · **광고 포함 = 예** · 데이터 보안 · 콘텐츠 등급 (5장)
7. [ ] `eas build -p android --profile production` → `.aab` → 내부/비공개 테스트 → 프로덕션 출시
8. [ ] 출시 후: GitHub Actions 10분 스크래퍼가 도는지, 푸시가 오는지 확인 (7장)

---

## 1. 사전 준비물

| 항목 | 비고 |
|---|---|
| Node.js LTS (20 이상) + npm | 이 저장소에는 Node 가 포함되어 있지 않으므로 PC/노트북에 설치 |
| Expo 계정 | https://expo.dev (EAS Build 무료 크레딧으로 시작 가능) |
| Google 계정 | AdMob · Google Play Console 공용 |
| Google Play Console 개발자 등록 | **1회 25달러** (개인 계정) |
| Android 실기기 | 푸시·광고·APK 테스트용 (에뮬레이터는 푸시 제한) |
| 선택: GitHub 저장소 | GitHub Actions $0 스크래퍼 + GitHub Pages 호스팅 + 개인정보처리방침 호스팅용 |

### 1-1. 프로젝트 설치 & 실행

```bash
cd apps/piki-android
npm install
npx expo start          # QR 코드로 Expo Go 실행 (UI 확인용)
npm run typecheck       # TypeScript 검사 (tsc --noEmit)
```

> **Expo Go 의 한계**: Expo Go 에서는 (1) AdMob 네이티브 모듈과 (2) 원격 푸시(Android, SDK 53+)가 동작하지 않습니다.
> 앱은 두 기능 모두 안전하게 비활성(플레이스홀더/안내)으로 떨어지도록 만들어 두었으니 **UI 확인은 Expo Go**,
> **광고·푸시 확인은 `eas build --profile preview` APK** 로 하세요.

### 1-2. `.env` 만들기 (선택)

데이터 주소(`https://ybag4484.github.io/piki-data`)는 앱 코드 기본값 + `eas.json` 에 이미 들어 있어서 **데이터만 보려면 `.env` 가 없어도 됩니다.**
AdMob 배너 ID 등 다른 값을 바꿀 때만 만드세요.

```bash
cp .env.example .env
```

```dotenv
# 알림/쿠폰/일정 데이터 주소 (기본값: https://ybag4484.github.io/piki-data — 그대로 둬도 됨)
EXPO_PUBLIC_API_URL=https://ybag4484.github.io/piki-data   # 다른 FastAPI 서버 주소로 바꿀 때만 변경, 원격 끄려면 off
# AdMob 프로덕션 배너 단위 ID (3장에서 발급)
EXPO_PUBLIC_ADMOB_BANNER_ID=ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY
```

`.env` 는 `.gitignore` 에 포함되어 있습니다. **커밋하지 마세요.** (앱 번들에 들어가는 EXPO_PUBLIC_* 값은 비밀번호가 아니라 공개 식별자입니다.)

---

## 2. 앱 설정 확인 (`app.json`)

| 키 | 값 | 설명 |
|---|---|---|
| `expo.name` | `쌀먹비서 피키` | 스토어에 표시할 앱 이름(추후 Play Console 에서 변경 가능) |
| `expo.slug` | `piki-ssalmeok` | Expo 프로젝트 식별자 |
| `expo.android.package` | `com.piki.ssalmeok` | **한 번 정하면 출시 후 변경 불가** |
| `expo.android.versionCode` | `1` | 빌드할 때마다 1씩 증가 (`eas.json` production `autoIncrement: true`) |
| `expo.android.adaptiveIcon` | `./assets/adaptive-icon.png`, `#F7F3E8` | 3D 참새 아이콘(안전 영역 중앙 배치) |
| `expo.plugins` | `expo-notifications`, `expo-splash-screen`, `react-native-google-mobile-ads` | 알림 채널 `alerts`, AdMob App ID |
| `expo.userInterfaceStyle` | `automatic` | 라이트/다크 모드 자동 전환 |

`assets/` 에 들어 있는 이미지:

| 파일 | 크기 | 용도 |
|---|---|---|
| `assets/icon.png` | 1024×1024 | 앱 아이콘(Expo) · 헤더 참새 마크 |
| `assets/adaptive-icon.png` | 1024×1024 | Android 적응형 아이콘 앞면(안전 영역 안) |
| `assets/play-store-icon-512.png` | **512×512** | Play Console 스토어 아이콘(필수) |
| `assets/feature-graphic-1024x500.png` | **1024×500** | Play Console 그래픽 이미지(필수) |

> 스크린샷은 Play Console 에서 **휴대폰 스크린샷 2장 이상**(권장 4장, 16:9 또는 9:16)이 필요합니다.
> preview APK 를 설치한 실기기에서 ① 알림판 ② 게임 관리 ③ 쿠폰함 ④ 사용 설명 모달을 캡처해 올리세요.
> (Play Console 에 1080×1920 이상을 권장)

---

## 3. AdMob 설정 및 수익화 안내

앱에는 **하단 고정 배너 광고**가 이미 붙어 있습니다: `App.tsx` → `<AdBanner bottomInset={insets.bottom} />`
(`src/components/AdBanner.tsx`). Android 시스템 내비게이션 영역(안전 여백) **위**에 배치되어 버튼·탭을 가리지 않습니다.

추가로 **목록 사이 슬림 1줄 배너(인피드)** 와 **보상형 광고**가 들어 있습니다. **전면광고·앱오프닝 광고는 넣지 않았습니다.**

| 광고 | 위치 · 동작 | 코드 |
|---|---|---|
| 하단 배너 | 화면 하단 고정 (`EXPO_PUBLIC_ADMOB_BANNER_ID`) | `src/components/AdBanner.tsx` |
| 목록 사이 슬림 배너(인피드) | 알림판 · 가짜 AI 리스트 6~7번째 항목 뒤에 1개, 높이 약 56px 1줄 (`EXPO_PUBLIC_ADMOB_NATIVE_ID`, 기본 Google 테스트 배너 ID) | `src/components/InlineBannerAd.tsx` |
| 보상형 광고 | ① 가짜 AI 질문/답변 쿨타임 초기화(각 하루 3회) ② 게임 슬롯 6번째부터 게임 1개 추가마다 1회 (`EXPO_PUBLIC_ADMOB_REWARDED_ID`, 기본 Google 테스트 Rewarded ID) | `src/services/rewardedAd.ts` · `src/components/RewardedAdModal.tsx` · `src/components/GameSlotGateModal.tsx` |

- 보상형 광고는 **이용자가 버튼을 눌렀을 때만** 시청하며, Expo Go 미리보기에서는 크래시 없이 시뮬레이션 모달로 같은 흐름을 검증합니다. (`RNGoogleMobileAdsModule` 네이티브 모듈 유무를 먼저 확인 — `src/services/adsModule.ts`)
- 게임 슬롯: **5개까지 무료**, 6번째 게임부터는 게임 1개를 추가할 때마다 보상형 광고 1회 시청 후 슬롯이 늘어납니다.
- AdMob 광고 단위를 형식별로 만들 때: **배너**(하단용), **배너**(인피드 슬림용 — 또는 네이티브), **보상형**(쿨타임 초기화·게임 슬롯용) 각각 발급해 `.env` 에 넣으세요.

### 3-1. 지금 들어 있는 값 (테스트용 — 배포 전 반드시 교체)

| 위치 | 현재 값 | 의미 |
|---|---|---|
| `app.json` → `plugins` → `react-native-google-mobile-ads` → `androidAppId` | `ca-app-pub-3940256099942544~3347511713` | **Google 공식 Android 테스트 App ID** |
| `src/services/adsModule.ts` → `__DEV__` 일 때 | `TestIds.BANNER` (`ca-app-pub-3940256099942544/6300978111`) | **Google 공식 테스트 배너 단위 ID** (하단 · 인피드 공용) |
| `src/services/adsModule.ts` → 보상형 기본값 | `TestIds.REWARDED` (`ca-app-pub-3940256099942544/5224354917`) | **Google 공식 테스트 Rewarded 단위 ID** |
| `.env` → `EXPO_PUBLIC_ADMOB_BANNER_ID` | (비어 있음) | 프로덕션 빌드에서 쓸 **실제 하단 배너 단위 ID** |
| `.env` → `EXPO_PUBLIC_ADMOB_REWARDED_ID` | (비어 있음) | 실제 **보상형** 광고 단위 ID (비우면 테스트 ID) |
| `.env` → `EXPO_PUBLIC_ADMOB_NATIVE_ID` | (비어 있음) | 실제 **인피드 슬림 배너** 광고 단위 ID (비우면 테스트 배너 ID) |

- **개발 빌드(`__DEV__`)**: 항상 Google 테스트 배너가 뜹니다. 클릭해도 수익 0, 계정 정지 위험 없음.
- **프로덕션 빌드**: `EXPO_PUBLIC_ADMOB_BANNER_ID` 가 비어 있으면 배너를 아예 표시하지 않습니다(앱은 정상 동작, 노옵스).
- 테스트 ID 를 그대로 프로덕션에 두면 **광고가 뜨지 않습니다**(또는 무효 노출로 처리). 반드시 아래 순서로 교체하세요.

### 3-2. 실제 AdMob ID 로 교체하는 순서

1. <https://admob.google.com> 에서 Google 계정으로 가입 → 결제·세금·본인 확인 정보 입력(정산 받으려면 필수).
2. **앱 → 앱 추가** → 플랫폼 **Android** → “앱을 스토어에 게시했나요?” → **아니요**(아직 출시 전) → 앱 이름 `쌀먹비서 피키` 입력 → 만들기.
3. 앱 설정 화면의 **App ID** (`ca-app-pub-□□□□□□□□□□□□□□□□~□□□□□□□□□□`) 복사 →
   `app.json` 의 `androidAppId` 값 교체.
4. **광고 단위 → 광고 단위 추가** → 형식 **배너** → 이름(예: `메인 하단 배너`) → 플랫폼 Android → 만들기 →
   **광고 단위 ID**(`ca-app-pub-□□□…/□□□…`) 복사 → `.env` 의 `EXPO_PUBLIC_ADMOB_BANNER_ID` 에 붙여넣기.
5. `eas build --profile preview` 로 APK를 다시 빌드해 실기기 설치.
   - **중요**: 실제 광고를 테스트 중 계속 누르면 “무효 트래픽”으로 계정이 정지될 수 있습니다.
     AdMob → **테스트 기기**에 본인 기기의 광고 ID 를 등록하거나, 개발 빌드(`__DEV__`)의 테스트 배너만 사용하세요.
   - 광고 ID 확인: Android 설정 → Google → 광고 → 광고 ID.
6. 출시 후에는 AdMob 에서 앱을 Play 스토어 앱과 연결(앱 설정 → 앱 스토어 연결)하면 수익 보고가 매핑됩니다.

### 3-3. Google Play Console 필수 신고 (AdMob 사용 시)

| Play Console 위치 | 항목 | 입력 값 |
|---|---|---|
| 앱 콘텐츠 → **광고** | ‘앱에 광고가 포함되어 있나요?’ | **예** |
| 앱 콘텐츠 → **데이터 보안** → 데이터 유형 | 기기 또는 기타 ID | **수집함 · 공유 여부는 AdMob 문서 기준(보통 공유함)** — 광고 ID |
| 〃 | 앱 활동 → 앱 상호작용 | 광고 노출·클릭 측정 목적 |
| 〃 | 앱 정보 및 성능 → 진단 | 광고 SDK 오류·성능 측정 목적 |
| 〃 | 위치(대략적) | IP 기반 대략 위치(광고) |
| 〃 데이터 사용 목적 | **광고 또는 마케팅** | 체크 |
| 〃 데이터 전송 시 암호화 | **예** | HTTPS |
| 앱 콘텐츠 → **개인정보처리방침** | URL | `privacy-policy.html` 을 공개 URL(GitHub Pages 등)로 호스팅한 주소 |

> 데이터 보안 양식은 **실제로 동작하는 앱(광고 SDK 포함) 기준**으로 답해야 합니다.
> AdMob 공식 “데이터 보안 양식 가이드”와 대조해 최종 확정하세요. `privacy-policy.html` 에는 AdMob·광고 ID 고지가 이미 들어가 있습니다.
> 앱 기본 기능은 회원가입이 없지만 `가짜 AI` 커뮤니티에서 **선택적 Google 로그인**(이메일·UID)과 닉네임을 쓰므로, 데이터 보안 양식의 ‘계정 생성’은 **예**로 답하고(또는 로그인 없이 쓰는 핵심 기능 기준으로 Play Console 안내에 따라 판단) 커뮤니티 글·신고 기록 수집 항목을 함께 신고하세요. 계정·데이터 삭제 안내는 `privacy-policy.html` 5-1장에 있습니다.
> 앱에는 **보상형 광고**(이용자가 버튼을 눌러 시청)와 **목록 사이 슬림 배너(인피드)** 외에 전면광고·앱오프닝 광고는 없습니다. 보상형·인피드 광고도 AdMob ‘광고 포함 = 예’ 신고에 포함됩니다.

### 3-4. `app-ads.txt` (광고주 검증 · 수익 안정화)

AdMob → **앱 설정 → app-ads.txt** 에 표시되는 한 줄(예: `google.com, pub-□□□…, DIRECT, f08c47fec0942fa0`)을
운영자 웹사이트 루트의 `https://<도메인>/app-ads.txt` 로 올려야 합니다.

- GitHub Pages 를 쓴다면: 저장소의 `public/app-ads.txt` 파일로 추가 → `https://<계정>.github.io/<저장소>/app-ads.txt` 로 노출.
- Play Console 스토어 등록정보의 **개발자 웹사이트**를 같은 도메인(루트)으로 적어야 Google 이 찾습니다.
  (예: `https://<계정>.github.io/` — 저장소 하위 경로인 `/repo/app-ads.txt` 는 루트가 아니라 인식되지 않을 수 있으니,
  커스텀 도메인을 연결하거나 도메인 루트에 `app-ads.txt` 를 두는 것이 가장 안전합니다.)

### 3-5. 수익화 옵션 — 솔직한 메모

| 방식 | 난이도 | 현실적인 기대 | 비고 |
|---|---|---|---|
| **AdMob 배너 1개** (현재 구현) | 낮음 (이미 구현됨) | eCPM 은 국가·시즌·광고주에 따라 크게 달라짐. 신규 개인 앱은 초기에 **월 몇천 원~몇만 원 수준**을 생각하는 게 현실적 | 사용자·노출이 늘어야 의미 있는 금액. 클릭 유도 문구/가짜 클릭은 금지 |
| 전면광고(Interstitial) | 중간 | 배너보다 단가는 높지만 | 알림 확인 흐름을 끊어 재방문·평점을 깎을 수 있어 **지금은 비추천** |
| 보상형 광고 | 중간 | | 보상할 기능(프리미엄 해제 등)이 있어야 설계 가능 |
| 구독 / 후원 패스 | 높음 | 소수의 “응원” 결제 | Play Billing 연동·환불·정기결제 심사·세금 처리 부담. 초기 1인 개발에는 과함 |
| 광고 제거 1회 결제 | 중간 | | Play Billing 인앱 상품 등록 + 영수증 검증 필요 |

**권장**: 1차 출시는 **배너 1개 + GitHub Actions 무료 백엔드 + Play Console $25** 로 비용을 최소화하고,
설치 수·리텐션을 본 뒤 광고 단위/결제를 늘리세요.

> 유럽경제지역(EEA)·영국 사용자에게 노출된다면 Google UMP(동의 메시지) SDK 적용이 필요할 수 있습니다.
> 한국 중심 출시 초기에는 생략 가능하지만, AdMob 콘솔의 “개인정보 및 메시지” 설정에서 요구 여부를 확인하세요.

---

## 4. EAS Build — APK 테스트 → `.aab` 만들기

```bash
npm install -g eas-cli
eas login                       # Expo 계정 로그인
cd apps/piki-android
eas init                        # app.json 에 extra.eas.projectId 자동 기록 (푸시 토큰 발급에 필요!)
npm run eas:preview             # eas build --platform android --profile preview  → APK (내부 배포)
npm run eas:production          # eas build --platform android --profile production → AAB (스토어 제출용)
```

- `eas.json` 프로필:
  - `preview` → **APK** (internal distribution) — 실기기 설치·테스트용
  - `production` → **app-bundle (.aab)** — Play Console 업로드용, `autoIncrement: true` 로 versionCode 자동 증가
  - `submit.production` → `./play-service-account.json` (Play Console 서비스 계정 키; 없으면 Play Console 에 직접 업로드해도 됨)
- `eas init` 후 `app.json` 에 `extra.eas.projectId` 가 생기고, `src/notifications.ts` 가 이 값을 읽어 Expo Push Token 을 발급합니다.
  (`EXPO_PUBLIC_EAS_PROJECT_ID` 환경변수로 대체해도 됩니다.)
- 첫 빌드 시 Expo 가 Android 서명 키(keystore)를 만들어 Expo 서버에 보관합니다. **이 키를 잃으면 앱 업데이트 불가**이므로 `eas credentials` 로 백업/보관을 확인하세요.

### 4-1. 실기기에서 확인할 것 (preview APK)

- [ ] 앱 아이콘·스플래시(어두운 배경 + 참새) 정상 표시
- [ ] 알림판: 필터 칩(전체/점검/라이브/쿠폰), `내용 요약 보기` 펼침, `공지 원문 보기` 외부 브라우저 열림
- [ ] 게임 관리: 내 게임 줄 탭 → 점검/라이브/쿠폰 스위치, 게임 삭제 확인, 자동 수집 게임 21개 검색·초성 칩·추가/빼기
- [ ] 쿠폰함: 코드 입력 저장 → 코드/복사 버튼 탭 → Android 클립보드 복사 토스트, 사용 완료 체크, 삭제
- [ ] `?` 사용 설명 모달 4단계 정상 표시
- [ ] 하단 AdMob **테스트 배너** 표시(개발 빌드) — 내비게이션 바를 가리지 않음
- [ ] `푸시 알림 켜기` → 권한 허용 → 토스트/상태 메시지 확인 (서버 미설정이면 토큰만 받았다는 안내)
- [ ] 다크 모드 전환 시 색감 정상

---

## 5. Google Play Console 등록

### 5-1. 계정 · 앱 만들기

1. <https://play.google.com/console> → 개발자 계정 등록(**25달러 1회**), 본인 확인·결제 프로필·세금 정보 입력.
2. **앱 만들기**:
   - 앱 이름: `쌀먹비서 피키`
   - 기본 언어: 한국어
   - 앱 또는 게임: **앱**
   - 무료/유료: **무료** (광고 포함)
   - 선언: 정책·수출 규정 체크

### 5-2. 스토어 등록정보 (예시 문구)

- **앱 이름** (30자 이내): `쌀먹비서 피키`
- **짧은 설명** (80자 이내): `게임 점검 · 라이브 요약 · 쿠폰 10분 자동 알림`
- **자세한 설명** (초안):

```text
쌀먹비서 피키는 여러 게임의 점검, 라이브 방송, 쿠폰 소식을 한곳에서 챙기는 알림 도우미입니다.

■ 이런 걸 해요
· 알림판 — 정기·임시·연장 점검(시작/종료), 라이브 방송 요약, 새 쿠폰을 한눈에
· 게임 관리 — 10분마다 자동 수집되는 게임 21개 중 원하는 게임을 검색해 추가, 게임별 점검·라이브·쿠폰 알림 스위치
· 쿠폰함 — 쿠폰 코드를 누르면 복사, 사용 완료 체크, 마감일 표시
· 10분 자동 확인 — 공식 공지 게시판을 10분마다 확인해 새 소식을 모아요

■ 참고
· 회원가입·로그인 없이 바로 쓸 수 있어요.
· 각 게임명과 상표는 해당 권리자의 자산이며, 본 앱은 게임사와 무관한 비공식 정보 알림 도우미입니다.
· 점검·방송·쿠폰 내용은 지연되거나 변경될 수 있으니 최종 내용은 공식 공지를 확인해 주세요.
· 앱에는 광고가 포함되어 있습니다.
```

- **그래픽**:
  - 앱 아이콘: `assets/play-store-icon-512.png` (512×512 PNG)
  - 그래픽 이미지: `assets/feature-graphic-1024x500.png` (1024×500 PNG)
  - 휴대폰 스크린샷 2장 이상 (실기기 캡처)
- **개발자 웹사이트**: 개인정보처리방침·app-ads.txt 를 올린 도메인
- **카테고리**: 게임 (또는 도구 — 정보 정리 앱의 성격에 맞게 선택)
- **연락처 이메일**: 운영자 이메일 (`<연락처 이메일>`)

### 5-3. 앱 콘텐츠 양식

| 양식 | 답 |
|---|---|
| 개인정보처리방침 URL | `privacy-policy.html` 을 GitHub Pages 등에 올린 공개 주소 |
| 광고 포함 여부 | **예** (AdMob 배너) |
| 앱 액세스 | ‘모든 기능이 제한 없이 사용 가능’ (로그인 없음) |
| 데이터 보안 | 3-3 표 참고 — 광고 ID·앱 상호작용·진단·대략 위치 수집, 목적 “광고 또는 마케팅”, 암호화 예 |
| 콘텐츠 등급 설문 | 게임 정보 요약 앱 — 폭력성·성적 콘텐츠 없음 → 전체 이용가 수준이 나오도록 응답 |
| 타깃층 | **18세 이상** 권장 (게임·광고 포함 앱, 아동 대상 아님) |
| 뉴스 앱 여부 | 아니요 |
| 정부/정치/건강 등 특수 선언 | 해당 없음 |

### 5-4. 테스트 트랙과 개인 개발자 계정 테스트 요구사항

- **내부 테스트(Internal testing)**: 테스터 이메일 등록 → 업로드한 `.aab` 설치 링크 배포. 가장 먼저 여태로 통과.
- **비공개 테스트(Closed testing)**: 개인 개발자 계정으로 새 앱을 등록한 경우, 프로덕션 출시 전에
  비공개 테스트와 일정 인원·기간의 테스트가 요구될 수 있습니다(과거: 테스터 12명 · 14일 연속 참여 → 이후 정책이 수시 변경).
  **정확한 조건은 제출 시점의 Play Console 안내(정책 센터)를 반드시 확인하세요.** 이 문서는 “제출 시점 정책 확인 필요”를 전제로 합니다.
- **프로덕션 출시**: 프로덕션 트랙 생성 → `.aab` 업로드 → 출시 노트 작성 → 검토 제출.
  첫 심사는 보통 며칠(최대 7일 이상) 걸릴 수 있습니다.

### 5-5. 업로드 방법 (둘 중 하나)

```bash
# 방법 A: EAS Submit (서비스 계정 JSON 필요 — Play Console → 설정 → API 액세스)
eas submit --platform android --profile production

# 방법 B: Play Console 웹에서 직접
#   프로덕션(또는 내부 테스트) → 새 버전 만들기 → eas build 가 만든 .aab 업로드
```

---

## 6. 개인정보처리방침 & `app-ads.txt` 호스팅 (무료)

GitHub Pages 로 한 번에 올리는 예시:

```bash
# 저장소 루트가 apps/piki-android 인 경우 (GitHub Actions workflow 사용 시 Pages Source: GitHub Actions)
# public/ 폴더에 그대로 두면 https://<계정>.github.io/<저장소>/privacy-policy.html 로 노출됩니다.
cp privacy-policy.html public/privacy-policy.html
# app-ads.txt 는 3-4 에서 발급받은 한 줄을 public/app-ads.txt 로 추가
```

`privacy-policy.html` 안의 `[ ]` 자리표시자를 **실제 운영자 정보·이메일·시행일**로 바꾼 뒤 올리세요.

---

## 7. 출시 후 운영 체크리스트

- [ ] GitHub Actions `Hourly scrape → public JSON` 워크플로가 10분마다 성공하는지 확인 (`backend/README.md` 참고)
- [ ] GitHub Pages 에 `https://<계정>.github.io/<저장소>/alerts.json` 이 최신인지 확인
- [ ] 앱의 `EXPO_PUBLIC_API_URL` (기본값 또는 `.env`) 이 위 주소인지 확인 → 알림판 `지금 새로고침` 테스트
- [ ] 푸시: 앱에서 `푸시 알림 켜기` → 서버에 기기 등록 확인(`GET /health` → `devices`) → 새 소식이 잡히면 푸시 수신 확인
  - GitHub Actions 무료 경로는 **정적 JSON 만 갱신**합니다. 푸시 발송은 FastAPI 서버(무료/저가 호스팅) 또는 Expo 공식 푸시 발송을 붙여야 동작합니다.
- [ ] AdMob 콘솔에서 노출·수익 확인, `app-ads.txt` 상태 “확인됨” 확인
- [ ] Play Console → Android vitals(비정상 종료 0%) · 사용자 의견 모니터링

---

## 8. 자주 겪는 문제

| 증상 | 원인 · 해결 |
|---|---|
| Expo Go 에서 배너 자리에 “광고 배너 영역 · 개발 빌드에서 표시돼요” | 정상입니다. Expo Go 에는 광고 네이티브 모듈이 없어요 → `eas build --profile preview` APK 로 확인 |
| Expo Go 에서 푸시 토큰 오류 | Android Expo Go 는 SDK 53+ 부터 원격 푸시 미지원 → 개발/배포 빌드 사용 |
| “EAS 프로젝트 ID가 아직 없어요” | `eas init` 을 실행해 `app.json` 에 `extra.eas.projectId` 를 기록하거나 `.env` 에 `EXPO_PUBLIC_EAS_PROJECT_ID` 설정 |
| 프로덕션 빌드에서 배너가 안 보임 | `EXPO_PUBLIC_ADMOB_BANNER_ID` 가 비어 있음(노옵스) 또는 AdMob 광고 단위 ID 오타. App ID 와 **배너 단위 ID 는 서로 다름**(`~` vs `/`) |
| 실제 광고에 “테스트 광고” 표시 | 개발 빌드(`__DEV__`)는 테스트 배너가 맞습니다. 프로덕션 빌드(.aab)로 확인하세요 |
| Play Console “광고 ID 포함” 경고 | 광고 포함 = 예, 데이터 보안의 기기 ID·광고 목적 신고를 빠짐없이 입력 |
| 알림판이 기본 데이터만 보임 | `EXPO_PUBLIC_API_URL=off` 로 꺼 둔 경우, 또는 빌드 시 env 반영 안 됨 → env 변경 후 **다시 빌드** 필요(JS 번들에 인라인됨). 기본값은 `https://ybag4484.github.io/piki-data` |
| `eas build` 실패: package already exists | `com.piki.ssalmeok` 이 이미 다른 앱에서 사용 중 → 원하지 않으면 `app.json` 의 package 를 `com.<본인식별>.ssalmeok` 로 바꾸고 `eas.json`·문서도 맞추세요(출시 후에는 변경 불가) |

---

## 9. 저장소 파일 맵 (빠른 참고)

```text
apps/piki-android/
├── App.tsx                       # 화면 조립 · 상태/동기화/푸시/토스트 · 하단 <AdBanner />
├── app.json / eas.json / package.json / tsconfig.json
├── .env.example                  # EXPO_PUBLIC_API_URL · EXPO_PUBLIC_ADMOB_BANNER_ID 등
├── GOOGLE_PLAY_LAUNCH.md         # ← 이 문서
├── privacy-policy.html           # 개인정보처리방침 초안 (AdMob·광고 ID 고지 포함)
├── README.md
├── assets/                       # icon · adaptive-icon · play-store-icon-512 · feature-graphic-1024x500
├── src/
│   ├── theme.ts / types.ts / utils.ts / storage.ts / api.ts / notifications.ts
│   ├── data/supportedGames.json  # 자동 수집 지원 게임 21개 (backend/games_registry.json live/partial)
│   ├── data/seedAlerts.ts        # 첫 실행용 검증 데이터 (개인정보 없음)
│   └── components/               # Header · HeroCard · AlertBoard · GamesTab · CouponsTab · GuideModal · AdBanner · ui
├── backend/                      # FastAPI + SQLite + APScheduler + 스타터 어댑터 + README.md
├── public/                       # GitHub Pages 정적 JSON (alerts/coupons/schedules · .nojekyll)
└── .github/workflows/hourly-scrape.yml   # 10분마다 무료 스크래퍼
```
