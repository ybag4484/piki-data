# 쌀먹비서 피키 — 백엔드 & 무료 10분 스크래퍼

게임 점검 · 라이브 요약 · 쿠폰 소식을 **10분마다** 공식 공지에서 긁어 모아 앱에 공급하는 경량 구성입니다.
두 가지 경로 중 하나(또는 혼합)를 고르면 됩니다.

| 경로 | 비용 | 서버 | 푸시 알림 | 추천 상황 |
|---|---|---|---|---|
| **A. GitHub Actions + GitHub Pages** | **$0/월** | 필요 없음 (정적 JSON) | ✗ (앱 열 때 동기화) | 첫 출시 · 비용 0으로 시작 |
| **B. FastAPI + SQLite + APScheduler** | Fly.io/Railway/Render 무료~저가 | 24시간 서버 | ✓ Expo Push | 푸시 알림까지 자동화 |

앱(`src/api.ts`)은 `EXPO_PUBLIC_API_URL` 하나만 주면 **두 경로를 모두** 지원합니다.
같은 주소에서 `/api/alerts` 를 먼저 시도하고 404 면 `/alerts.json` 을 읽습니다.

```text
backend/
├── app.py              # FastAPI: /api/alerts · /api/coupons · /api/schedules · /api/devices/register
├── scraper.py          # 스크래퍼 실행/CLI: 정적 JSON export + DB 저장 + 새 소식 푸시 (--games 필터)
├── games_registry.json # 31게임 레지스트리: 랭킹 근거·공식 URL·엔드포인트·플랫폼·상태
├── db.py               # SQLite 래퍼 (stdlib sqlite3)
├── push.py             # Expo Push API 발송 + FCM HTTP v1 스텁(선택)
├── adapters/           # 플랫폼별 공식 공지 어댑터 (netmarble_forum·stove·kakaogames·plaync·com2us·html_board·mapleland_rsc·daum_cafe·registry)
├── requirements.txt
├── Dockerfile
├── fly.toml            # Fly.io 배포 예시
└── .env.example
../.github/workflows/hourly-scrape.yml   # 경로 A: 10분마다 무료 스크래퍼
../public/                                 # 경로 A 산출물 (alerts.json · coupons.json · schedules.json)
```

---

## 경로 A — GitHub Actions 무료 스크래퍼 ($0/월)

`.github/workflows/hourly-scrape.yml` 이 **10분마다(`cron: "*/10 * * * *"`, UTC 기준)** 돌면서
`backend/scraper.py --export ../public` 을 실행해 `public/alerts.json` · `coupons.json` · `schedules.json` 을 갱신하고,
(원하면) GitHub Pages 로 배포합니다.

### 준비 순서

1. **저장소 루트 = `apps/piki-android` 폴더**가 되도록 GitHub 저장소를 만들고 push 합니다.
   (`.github/workflows/hourly-scrape.yml` 이 저장소 루트의 `.github/` 아래에 있어야 GitHub 이 인식합니다.)

   ```bash
   cd apps/piki-android
   git init
   git add .
   git commit -m "init: 쌀먹비서 피키 안드로이드 앱"
   git branch -M main
   git remote add origin https://github.com/<계정>/<저장소>.git
   git push -u origin main
   ```

2. **워크플로에 커밋 권한 주기** (필수):
   저장소 → **Settings → Actions → General → Workflow permissions** → **Read and write permissions** 저장.
   (이 설정이 없으면 `git push` 단계가 실패합니다.)

3. **GitHub Pages 자동 배포 (선택, 권장)**:
   - 저장소 → **Settings → Pages → Build and deployment → Source: `GitHub Actions`**
   - 저장소 → **Settings → Secrets and variables → Actions → Variables → New repository variable**
     - 이름: `DEPLOY_PAGES` · 값: `true`
   - `DEPLOY_PAGES` 가 없으면 워크플로는 **JSON 커밋만** 하고 Pages 배포는 건너뜁니다.
   - 배포 후 데이터 주소: `https://<계정>.github.io/<저장소>/alerts.json` (≈ `/api/alerts` 대신 자동 사용)

4. **앱에 주소 연결** (앱 프로젝트 `.env`):

   ```dotenv
   EXPO_PUBLIC_API_URL=https://<계정>.github.io/<저장소>
   ```

   env 를 바꾼 뒤에는 **다시 빌드**(또는 `npx expo start -c`)해야 앱 번들에 반영됩니다.
   앱 알림판의 `지금 새로고침`(또는 아래로 당겨 새로고침)으로 즉시 확인할 수 있습니다.

5. **수동 테스트**: 저장소 → Actions → `Hourly scrape → public JSON` → **Run workflow**.
   로그에 `alerts_found` · `exported` 가 찍히고 `public/*.json` 이 커밋되는지 확인하세요.

6. 선택: `privacy-policy.html` 을 `public/privacy-policy.html` 로 복사하고, AdMob `app-ads.txt` 를 `public/app-ads.txt` 로 두면
   같은 Pages 주소에서 함께 호스팅됩니다.

### 동작 방식 · 한계

- 기존 `public/*.json` 과 새로 긁은 항목을 **id 기준으로 병합**합니다(최근 120개 알림 · 200개 쿠폰 유지).
  수집에 성공한 어댑터가 하나도 없거나 내용이 그대로면 기존 JSON 을 **덮어쓰지 않습니다**(빈 데이터로 망가지거나 불필요한 커밋이 생기지 않음).
- 첫 실행 전에도 `public/` 에 **초기 데이터(2026-12-26 검증 기준)** 가 들어 있어 Pages 를 켜는 즉시 앱이 동작합니다.
- **한계**: 정적 JSON 경로는 **푸시 발송 기능이 없습니다**. 새 소식은 앱을 열거나 새로고침할 때 반영됩니다.
  푸시도 자동으로 보내려면 아래 **경로 B(FastAPI 서버)** 의 `/api/devices/register` + `push.py` 를 사용하세요.
- GitHub 의 `schedule` cron 은 서버 혼잡도에 따라 수 분~수십 분 지연될 수 있고, 60일간 저장소 활동이 없으면 자동 비활성화될 수 있습니다
  (이 워크플로는 매 실행마다 커밋을 시도하므로 보통 유지됩니다. 수동 `Run workflow` 로 되살리세요).
- GitHub Actions 무료 한도(공개 저장소는 무제한, 비공개는 월 2,000분) 안에서 충분히 돌아갑니다(1회 약 1분 미만).

---

## 경로 B — FastAPI 서버 (SQLite + APScheduler + 푸시)

### 로컬 실행

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app:app --host 0.0.0.0 --port 8080 --reload
```

- 서버 시작 후 10초 뒤 첫 스크래핑 → 이후 `SCRAPE_INTERVAL_MINUTES`(기본 10분)마다 반복.
  (구버전 환경변수 `SCRAPE_INTERVAL_HOURS` 도 분으로 환산해 지원합니다.)
- 테스트/개발 중에는 `DISABLE_SCHEDULER=1` 로 자동 실행을 끌 수 있습니다.
- 수동 1회 실행(스크래핑 + 푸시):

```bash
python scraper.py --db ./data/piki.sqlite3           # DB 저장 + 새 소식 푸시
python scraper.py --export ../public                 # 정적 JSON 만 갱신 (경로 A 와 동일)
python scraper.py --dry-run                          # 파일 안 쓰고 수집 결과만 확인
```

### 환경변수 (`backend/.env.example`)

| 변수 | 기본값 | 설명 |
|---|---|---|
| `PORT` | `8080` | 플랫폼이 주는 포트 (Docker CMD 에서 사용) |
| `PIKI_DB_PATH` | `./data/piki.sqlite3` (Docker `/data/piki.sqlite3`) | SQLite 파일 경로 — 볼륨 마운트 권장 |
| `PUBLIC_DIR` | `../public` | DB 가 비었을 때 읽을 정적 JSON 폴더 |
| `SCRAPE_INTERVAL_MINUTES` | `10` | 정기 스크래핑 주기(분). 구버전 `SCRAPE_INTERVAL_HOURS`(시간)도 함께 지원 |
| `DISABLE_SCHEDULER` | `0` | `1` 이면 내장 스케줄러 끔 |
| `SCRAPE_TIMEOUT` | `15` | 게시판 요청 타임아웃(초) |
| `SCRAPE_USER_AGENT` | (내장 UA) | 필요 시 교체 |
| `PUSH_ENABLED` | `1` | `0` 이면 푸시 발송 생략 |
| `EXPO_PUSH_ACCESS_TOKEN` | (없음) | EAS Push security 사용 시에만 |
| `FCM_PROJECT_ID` / `FCM_SERVICE_ACCOUNT_FILE` | (없음) | FCM HTTP v1 직접 발송 스텁 활성화용 (선택) |

### API

| 메서드 · 경로 | 응답 |
|---|---|
| `GET /health` | `{ ok, alerts, coupons, schedules, devices, lastScrapeAt, lastScrapeOkAt, scheduler }` |
| `GET /api/alerts?limit=200` | `{ generatedAt, source, alerts: [...] }` |
| `GET /api/coupons` | `{ generatedAt, source, coupons: [...] }` |
| `GET /api/schedules` | `{ generatedAt, source, schedules: [...] }` |
| `POST /api/devices/register` | `{ token, platform, appVersion, games: [{ id, name, barotemId, maint, live, coupon }] }` → `{ ok, deviceId, updatedAt, gamesCount }` |

```bash
curl http://localhost:8080/health
curl http://localhost:8080/api/alerts | head
curl -X POST http://localhost:8080/api/devices/register \
  -H 'Content-Type: application/json' \
  -d '{"token":"ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]","platform":"android","appVersion":"1.0.0","games":[{"id":"bt-3967","name":"SOL:enchant (솔인챈트)","barotemId":"3967","maint":true,"live":true,"coupon":true}]}'
```

### 배포 (Docker · Fly.io / Railway / Render)

```bash
cd backend
docker build -t piki-ssalmeok-api .
docker run -p 8080:8080 -v piki_data:/data -e PIKI_DB_PATH=/data/piki.sqlite3 piki-ssalmeok-api
```

- **Fly.io**: `fly.toml` 의 `app` 이름을 본인 것으로 바꾸고
  `fly launch --no-deploy` → `fly volumes create piki_data --size 1 --region nrt` → `fly deploy`.
  SQLite 를 유지하려면 `fly.toml` 의 `[[mounts]]`( `/data` ) 를 그대로 두세요.
- **Railway / Render**: GitHub 저장소를 연결하고 Root Directory 를 `backend` 로 지정 → Dockerfile 자동 감지.
  - 환경변수 `PIKI_DB_PATH=/data/piki.sqlite3` 와 **영구 볼륨 `/data`** 를 꼭 붙이세요(무료 플랜은 볼륨/슬립 정책 확인).
  - Render 무료 인스턴스는 일정 시간 요청이 없으면 잠들 수 있어 스케줄러가 멈출 수 있습니다.
    그 경우 GitHub Actions cron 이 `POST` 훅을 부르는 외부 트리거나 Fly.io 최소 머신 유지(`min_machines_running = 1`)를 사용하세요.
- 배포 후 앱 `.env` 의 `EXPO_PUBLIC_API_URL` 을 서버 HTTPS 주소로 설정하고 다시 빌드하세요.

---

## 공식 공지 수집 — 플랫폼 어댑터 + 31게임 레지스트리

`backend/games_registry.json` 이 **단일 설정 소스**입니다. 31개 게임의 이름·바로템 ID·랭킹 근거·공식 URL·엔드포인트·상태(`live`/`partial`/`blocked`/`pending`)가 들어 있고,
`backend/adapters/registry.py` 가 이 레지스트리를 읽어 플랫폼별 어댑터를 만듭니다.
같은 플랫폼에 속한 게임은 config(게시판 번호·서비스명·appId 등)만 바꾸면 되므로 31게임이 모두 같은 코드를 공유합니다.

| 플랫폼 어댑터 | 파일 | 사용하는 공개 엔드포인트 | 해당 게임 |
|---|---|---|---|
| `netmarble_forum` | `adapters/netmarble_forum.py` | `GET https://forum.netmarble.com/api/game/{gameCode}/official/forum/{forumId}/article/list?rows=15&start=0&viewType=pv&menuSeq={n}&sort=NEW` | SOL:enchant, RF온라인 넥스트 |
| `stove` | `adapters/stove.py` | `GET https://api.onstove.com/cwms/v3.0/article_group/BOARD/{board_seq}/article/list?...` (cwms v3) | 로드나인, 이클립스:더 어웨이크닝 |
| `kakaogames` | `adapters/kakaogames.py` | `GET https://web-api.kakaogame.com/supportreal/v2/notice?...` · `.../v2/event?...` | 도깨비의세계 |
| `kakao_news_api` | `adapters/kakaogames.py` | `GET https://poe2.kakaogames.com/internal-api/news?sort=new&limit=24&offset=0&include[]=relatedLanguages` | 패스 오브 엑자일 2 |
| `com2us_zeus` | `adapters/com2us.py` | `GET https://zeus.com2us.com/api/posts?boardId={1,14}&page=1&pageSize=12&limit=12&sortBy=latest` | 제우스:오만의 신 |
| `plaync` | `adapters/plaync.py` | `GET https://api-community.plaync.com/{service}/board/{board}/article/search/moreArticle?isVote=true&moreSize=18&moreDirection=BEFORE&previousArticleId=0` | 리니지M, 리니지 클래식, 아이온2, 리니지(리마스터) |
| `html_board` | `adapters/html_board.py` | 공식 SSR HTML 목록 파싱 (게임별 셀렉터/정규식 config) | 컴투스프로야구V26, 메이플스토리, 로스트아크, 던전앤파이터, 와우 포에버, 디아블로2 레저렉션, 마비노기, 서든어택 |
| `mapleland_rsc` | `adapters/html_board.py` | `GET https://maple.land/board/notices` (Next.js RSC 내장 posts JSON 파싱) | 메이플랜드 |
| `daum_cafe` | `adapters/daum_cafe.py` | `GET https://m.cafe.daum.net/{cafe_path}/{fldid}` HTML 내장 `articles.push({...})` 글 목록 파싱 (공지사항 CT9G · 업데이트 DEH7) | 오딘: 발할라 라이징 |

- 모든 요청은 로그인 없이 공개된 목록만 읽으며, 순차 요청 + `SCRAPE_MIN_REQUEST_INTERVAL`(기본 0.3초) 간격 + 타임아웃 + 브라우저 UA 를 적용합니다.
- 실패한 게임은 로그만 남기고 건너뛰며, 한 게임이 실패해도 나머지 수집은 계속됩니다.
- 알림 분류는 기존 `classify_title` 을 그대로 사용합니다: `maint` / `live` / `coupon`, 어디에도 해당하지 않으면 `notice`(일반 공지)로만 집계하고 알림 후보에서는 제외합니다
  (앱 `AlertKind` 가 `maint|live|coupon` 3종이기 때문 — 개수는 `per_game[].notice` 로 확인 가능).
- API/HTML 에서 제목·글 ID·원문 URL·게시 시각(`timestamp`, KST)·본문 미리보기(`detail`)·요약 bullet(`summary`)을 뽑아 `ParsedAlert` 로 변환합니다.
  시각 표기는 `time`(예: `12/23 20:58`), 정렬용은 `timestamp`(ISO 8601)입니다.

### 31게임 선정 근거 (2026-12-26 확인 · 2026-12-28 이클립스 추가)

- **바로템 HOT 10**: 2026-12-26 수집분 기준 (1위 리니지M … 10위 천상비M2).
- **아이템매니아 거래순위**: `https://www.itemmania.com/game-info/rank` 의 `거래순위 TOP 30` 표(2026. 12. 26.(토) 당일, '더보기 (30위 까지)' 확장해 직접 확인).
- **선정 규칙**: 바로템 HOT 10 전원 + 초기 5종(RF온라인 넥스트 포함) + 아이템매니아 당일 거래순위 상위 24위 중 중복 제외 19종 = **정확히 30종**.
  (HOT 10 중 아이템매니아 거래순위와 겹치는 5종: 리니지M·리니지 클래식·아이온2·도깨비의세계·제우스:오만의 신 → 둘 다 근거)
- **사용자 추가(2026-12-28)**: 이클립스:더 어웨이크닝(바로템 4076, STOVE `eclipse/kr`) 1종 추가 → **총 31종**.

### 31게임 상태표

| # | 게임 | 바로템 ID | 순위 근거 | 플랫폼 | 상태 |
|---|---|---|---|---|---|
| 1 | 리니지M | 1 | 바로템 HOT 1 · 아이템매니아 13 | plaync | **live** |
| 2 | 리니지 클래식 | 3931 | 바로템 HOT 2 · 아이템매니아 2 | plaync | **live** |
| 3 | 아이온2 | 3839 | 바로템 HOT 3 · 아이템매니아 3 | plaync | **live** |
| 4 | 컴투스프로야구V26 | 3683 | 바로템 HOT 4 | html_board | **live** |
| 5 | 로드나인 | 3484 | 바로템 HOT 5 | stove | **live** |
| 6 | SOL:enchant (솔인챈트) | 3967 | 바로템 HOT 6 | netmarble_forum | **live** |
| 7 | 다크에덴R | 4197 | 바로템 HOT 7 | naver_lounge_only | blocked |
| 8 | 도깨비의세계 | 4112 | 바로템 HOT 8 · 아이템매니아 7 | kakaogames | **live** |
| 9 | 제우스:오만의 신 | 4075 | 바로템 HOT 9 · 아이템매니아 15 | com2us_zeus | **live** |
| 10 | 천상비M2 | 4194 | 바로템 HOT 10 | naver_lounge_only | blocked |
| 11 | RF온라인 넥스트 | 3614 | 초기 5종(사용자 선택) | netmarble_forum | **live** |
| 12 | 메이플스토리 | 2867 | 아이템매니아 1 | html_board | **live** |
| 13 | 패스 오브 엑자일 2 (POE2) | 3580 | 아이템매니아 4 | kakao_news_api | **live** |
| 14 | 로스트아크 | 2973 | 아이템매니아 5 | html_board | **live** |
| 15 | 메이플랜드 | 4038 | 아이템매니아 6 | mapleland_rsc | **live** |
| 16 | 옛날바람 | 3590 | 아이템매니아 8 | — | pending |
| 17 | 던전앤파이터 | 3121 | 아이템매니아 9 | html_board | **live** |
| 18 | 월드 오브 워크래프트: 포에버 | 4110 | 아이템매니아 10 | html_board | **live** |
| 19 | 거상 | 2987 | 아이템매니아 11 | — | pending |
| 20 | 일랜시아 모바일 | 4193 | 아이템매니아 12 | — | pending |
| 21 | 디아블로2 레저렉션 | 3071 | 아이템매니아 14 | html_board | **live** |
| 22 | 마비노기 | 3254 | 아이템매니아 16 | html_board | **live** |
| 23 | 큐플레이 플러스 | 4189 | 아이템매니아 17 | — | pending |
| 24 | 오딘: 발할라 라이징 | 2958 | 아이템매니아 18 | daum_cafe | **live** |
| 25 | 테일즈위버 | 3250 | 아이템매니아 19 | — | blocked |
| 26 | 라그나로크 온라인 | 3747 | 아이템매니아 20 | — | blocked |
| 27 | 서든어택 | 3189 | 아이템매니아 21 | html_board | **live** |
| 28 | 리니지 (리마스터) | 2413 | 아이템매니아 22 | plaync | **live** |
| 29 | 마비노기 모바일 | 3677 | 아이템매니아 23 | — | pending |
| 30 | 메이플스토리 클래식월드(글로벌) | 4150 | 아이템매니아 24 | — | pending |
| 31 | 이클립스:더 어웨이크닝 | 4076 | 사용자 추가 (2026-12-28) | stove | **live** |

상태 정의
- **live** (21종): 공개 엔드포인트에서 HTTP 200 + 실제 공지 제목 ≥1건 파싱 확인. JSON API 11종(리니지M·리니지 클래식·아이온2·로드나인·SOL:enchant·도깨비의세계·제우스·RF온라인 넥스트·POE2·리니지(리마스터)·이클립스:더 어웨이크닝; plaync 4종 포함) + SSR HTML/RSC 10종(컴투스프로야구V26·메이플스토리·로스트아크·메이플랜드·던전앤파이터·와우 포에버·디아블로2 레저렉션·마비노기·서든어택·오딘 다음카페).
  - **오딘: 발할라 라이징**은 다음카페 공식 게임카페(오딘: 발할라 라이징) 공지사항(`https://m.cafe.daum.net/odin/CT9G`)·업데이트(`https://m.cafe.daum.net/odin/DEH7`) 게시판의 모바일 SSR HTML 내장 글 목록을 파싱합니다(로그인·캡차 없이 200, 한국어 공지 제목·날짜·원문 링크 확인).
- **partial** (0종): 없음.
- **blocked** (4종): 공개 수집 경로가 막혀 있음.
  - 다크에덴R: 공식 사이트(`darkedenr.co.kr`)는 Next.js 랜딩 페이지만 있고 공지는 네이버 라운지(`game.naver.com/lounge/DARKEDEN_R/board`)로만 운영(라운지는 클라이언트 렌더링).
  - 천상비M2: 공식 홈페이지(`cheonsangbim2.sesisoft.com`)는 정적 소개 페이지, 공지는 네이버 라운지(`game.naver.com/lounge/cheonsangbim2`) 중심.
  - 테일즈위버: `tales.nexon.com/News/Notice/` 가 스크립트 요청에 HTTP 403 (넥슨 차단 페이지).
  - 라그나로크 온라인: `ro.gnjoy.com/news/notice/list.asp` 가 HTTP 403 + Cloudflare 챌린지("Just a moment...").
- **pending** (6종): 공식 공지 게시판 경로/공개 API 미확인 — 옛날바람(메이플스토리 월드 내 월드), 거상(공식 도메인이 GoDaddy 파킹 페이지로 리다이렉트), 일랜시아 모바일(게임듀오 허브만 확인), 큐플레이 플러스, 마비노기 모바일(공식 사이트가 언어 리다이렉트/클라이언트 렌더링), 메이플스토리 클래식월드(글로벌)(MSW 내 월드).

### 실측 결과 — 2026-12-26 21:35 KST `python3 scraper.py --dry-run`

`adapters_ok 20 / 20`, `alerts_found 101`, 오류 0건 (활성 어댑터 20종 = live 20 + partial 0). 게임별 스캔 글 수 / 알림 후보 수 / 실제 제목 예시:

| 게임 | 스캔 | 후보 | 실제 제목 예시 (2026-12-26 조회) |
|---|---|---|---|
| 리니지M | 18 | 3 | [안내][완료] 12월 23일(수) 리니지M 정기점검 안내 |
| 리니지 클래식 | 18 | 8 | [완료] 12월 25일(금) NPC 서버 임시 점검 안내 |
| 아이온2 | 18 | 4 | [안내] 12/23(수) AION2 임시점검 안내 (완료) |
| 컴투스프로야구V26 | 20 | 2 | [안내] V.5.08.00 업데이트 점검 안내 [12/16(수) 14:30 점검 조기 종료] |
| 로드나인 | 41 | 10 | ‘로드나잇 온에어 11화’ 라이브 쿠폰 지급 안내 |
| SOL:enchant (솔인챈트) | 45 | 2 | [공지] 12월 23일(수) 업데이트 점검 안내 (점검 완료) |
| 도깨비의세계 | 40 | 18 | 12월 24일(목) 일상초월 쇼케이스 ‘도깨비전’ 종합 안내 |
| 제우스:오만의 신 | 31 | 1 | 12월 23일(수) 업데이트 점검 안내 (완료) |
| RF온라인 넥스트 | 45 | 6 | 12월 30일(수) Ctrl+Z 쿠폰 지급 사전 안내 |
| 메이플스토리 | 10 | 2 | (수정) [점검중] 12/26(토) 챌린저스 월드 채널 점검 (20:40~21:40) |
| 패스 오브 엑자일 2 (POE2) | 24 | 4 | 홈페이지 거래소 내 라이브 검색 활성화 오류 안내 · [완료] 12월 24일(목) 서비스 점검 안내 |
| 로스트아크 | 19 | 9 | 12월 26일(토) 긴급 점검 완료 안내 |
| 메이플랜드 | 20 | 5 | 2026년 12월 24일(목) 점검 예정 안내 |
| 던전앤파이터 | 21 | 4 | 12/24(목) 정기점검 안내 |
| 월드 오브 워크래프트: 포에버 | 5 | 0 | 월드 오브 워크래프트: 포에버 공격대가 문을 열었습니다! (실제 제목 파싱 확인, 키워드 해당 없음) |
| 디아블로2 레저렉션 | 24 | 0 | 22일간의 공포의 밤 연말연시 이벤트 (실제 제목 파싱 확인, 키워드 해당 없음) |
| 마비노기 | 22 | 3 | 12/24(목) 정기점검 미진행 안내 |
| 오딘: 발할라 라이징 | 40 | 10 | 12/23(수) 정기 점검 완료 안내 |
| 서든어택 | 10 | 4 | 12/23(수) 서든어택 정기점검 안내(오전 7시) |
| 리니지 (리마스터) | 18 | 6 | [완료] 12월 23일(수) 정기 점검 안내 |

- `public/*.json` 과 `src/data/seedAlerts.ts`(초기 검증 데이터)는 이번 작업에서 덮어쓰지 않았습니다. `--dry-run` 은 파일을 쓰지 않습니다.
- 0건 후보인 게임(와우 포에버·디아블로2 레저렉션)은 실제 공지는 파싱되지만 그날 제목에 점검/라이브/쿠폰 키워드가 없었던 경우입니다.
- 오딘은 `python3 scraper.py --games odin --dry-run` 단독 실행에서도 `fetched=true, scanned=40, candidates=10` (한국어 제목·`https://cafe.daum.net/odin/CT9G/{dataid}` 링크) 확인.

### 수집 실행과 `--games` 필터

```bash
cd backend
python3 scraper.py --list-games                 # 31게임 + 상태 요약
python3 scraper.py --dry-run                    # 활성 21종 전부 (파일 안 씀)
python3 scraper.py --dry-run --games sol-enchant,roadnine,poe2   # 특정 게임만
python3 scraper.py --export ../public           # 정적 JSON 갱신 (기존과 id 병합)
```

`run_scrape(..., game_ids=[...])` 로도 같은 필터를 쓸 수 있습니다. 0건인 시간에는 기존 JSON 을 덮어쓰지 않습니다.

### 게임 추가·수정 방법

`backend/games_registry.json` 의 `games` 배열에 항목을 추가하고(기존 플랫폼이면 `config` 만 교체), `status` 를 `live` 로 두면 끝입니다.

```json
{
  "id": "my-game",
  "name": "내 게임",
  "barotem_id": "1234",
  "rank_source": "바로템",
  "platform": "netmarble_forum",
  "official_url": "https://forum.netmarble.com/mygame",
  "endpoint": "https://forum.netmarble.com/api/game/mygame/official/forum/mygame/article/list?rows=15&start=0&viewType=pv&menuSeq=2&sort=NEW",
  "status": "live",
  "config": {
    "game_code": "mygame", "forum_id": "mygame", "site_path": "mygame",
    "menus": [{"menu_seq": 2, "label": "공지사항"}]
  }
}
```

플랫폼 지원: `netmarble_forum`, `stove`, `kakaogames`, `kakao_news_api`, `com2us_zeus`, `plaync`, `html_board`, `mapleland_rsc`, `daum_cafe`.
SSR HTML 사이트는 `html_board` 의 `item_selector`/`link_regex`/`title_selector`/`date_selector`/`date_regex`/`onclick_regex`/`url_template` 설정만 맞추면 됩니다.
다음카페 게시판은 `daum_cafe` 의 `cafe_path` + `boards: [{fldid, label}]` 설정만 맞추면 됩니다.

**기존 `StarterAdapter`(정적 HTML 목록 파서)는 호환용으로 남아 있습니다** (`adapters/base.py`, 오프라인 테스트용).

---

## 푸시 알림 (선택)

1. 앱(개발/배포 빌드)에서 **게임 관리 탭 → 푸시 알림 켜기** → Expo Push Token 발급 → `POST /api/devices/register` 로 서버 DB(`devices`)에 저장.
2. 서버 스크래퍼가 **처음 보는 알림**을 발견하면 `push.py` → `notify_new_alerts()` 가 Expo Push API(`https://exp.host/--/api/v2/push/send`)로 발송합니다.
   - 제목 예: `[점검] SOL:enchant (솔인챈트) · 12월 30일 정기점검 예정`
   - Android 알림 채널: `alerts` (`app.json` 의 `expo-notifications.defaultChannel` 과 동일)
   - `PUSH_ENABLED=0` 으로 끄기, `EXPO_PUSH_ACCESS_TOKEN` 은 EAS Push security 를 켠 경우에만 설정.
3. **FCM HTTP v1 직접 발송**은 `push.py` 의 `send_fcm_v1_stub()` 로 확장할 수 있습니다(기본은 비활성 스텁).
   `FCM_PROJECT_ID` + `FCM_SERVICE_ACCOUNT_FILE` + `pip install google-auth` 가 필요하며, 서비스 계정 JSON 은 **저장소에 넣지 마세요**.
4. 앱은 게임 설정이 바뀌면 토큰과 알림 게임 목록을 자동으로 다시 등록합니다(`App.tsx`).

---

## 정적 데이터 형식 (`public/*.json`)

```json
{
  "generatedAt": "2026-12-26T15:30:00+09:00",
  "lastCheckedAt": "2026-12-26T15:30:00+09:00",
  "source": "seed | scraper",
  "alerts": [ { "id": "...", "game": "...", "kind": "maint|live|coupon", "status": "완료", "tone": "green", "title": "...", "detail": "...", "time": "12/23 09:00", "timestamp": "...", "url": "...", "summary": ["..."] } ]
}
```

`coupons.json` → `{ ..., "coupons": [ { "id", "game", "code", "reward", "expiresAt", "used", "createdAt" } ] }`
`schedules.json` → `{ ..., "schedules": [ { "id", "game", "kind", "status", "tone", "title", "detail", "time", "at", "url" } ] }`

앱은 원격 데이터가 오면 쿠폰을 **코드 기준으로 병합**(내 “사용 완료” 체크 유지, 직접 추가한 쿠폰 유지)합니다.

---

## 보안 · 운영 메모

- **비밀값 없음**: 이 저장소에는 API 키·토큰·서비스 계정 JSON 이 들어 있지 않습니다. 모두 환경변수/플랫폼 시크릿으로만 주입하세요.
- 공개 공지·이벤트 게시판만 읽습니다(로그인·결제 페이지 접근 없음).
- `devices` 테이블에는 푸시 토큰과 알림 게임 설정만 저장됩니다. 삭제 요청 시 해당 행을 지우면 끝입니다.
- CORS 는 공개 읽기 데이터라 `*` 로 열려 있습니다. 쓰기 엔드포인트는 `/api/devices/register`(토큰 등록)뿐이며 인증 정보를 다루지 않습니다.
- robots.txt·이용약관을 존중하고 요청 간격을 과도하게 줄이지 마세요(현재 게임당 1페이지 내외, 요청 간 0.3초 간격, 10분 1회).
  `SCRAPE_MIN_REQUEST_INTERVAL` 로 간격을 조절할 수 있습니다.

---

## 요약 정제 · 무료 Gemini 요약 (선택)

`알림판` 의 모든 알림(점검 `maint` · 라이브 `live` · 쿠폰 `coupon`) `summary`(내용 요약 보기)는 아래 순서로 만들어집니다. **요약이 비어 있는 알림은 없습니다.**

1. **규칙 요약 `build_rules_summary()` / `clean_summary_lines()`** (`backend/scraper.py`) — 알림의 `summary` 원문과 본문 발췌(`detail`)를 문장 단위로 정제합니다. 인사말/상투구(`안녕하세요`, `운영팀입니다`, `~입니다`, `자세한 내용은 아래에서…`, `감지된 새 글`), 쿠폰 코드(대문자+숫자 8자 이상 — **쿠폰 코드는 쿠폰함에만**, 줄에 다른 내용이 있으면 코드만 지우고 살림), 제목 반복, 영문 슬로건, 조사로 끊긴 단편, 문장 중간에서 잘린 발췌 조각을 제거합니다. 남는 핵심 줄이 없으면 **`fallback_summary_lines()`** 가 항상 1~3줄을 채웁니다 — 종류·상태·일시 메타 줄(예: `점검 · 완료 · 12/26 00:00`) + 앞뒤 꼬리표(`[안내]`, `(완료)`)·쿠폰 코드를 정리한 제목. 그래서 `summary: []` 인 알림은 생기지 않습니다.
2. **선택형 Gemini 요약 (`GEMINI_API_KEY`)** — 무료 티어 Gemini API 를 `urllib.request` 만으로 호출(외부 패키지 추가 없음). 대상은 **점검 · 라이브 · 쿠폰 전부**(쿠폰 코드는 프롬프트에서도 금지, 보상·기한·받는 곳 중심으로 요약). 한국어 1~4줄 불릿 JSON 으로 받고, 인사말·쿠폰 코드·제목 반복은 규칙 정제로 한 번 더 걸러냅니다. 실패·할당량 초과·키 없음이면 조용히 규칙 요약을 유지합니다.
   - 모델 기본 `GEMINI_MODEL=gemini-3.6-flash` · 실행당 호출 상한 `GEMINI_MAX_CALLS`(기본 8)
   - **자동 백필**: 매 실행마다 합친 `alerts.json` 전체를 대상으로, ① 요약이 없던 알림(최신순) → ② 규칙 요약만 있던 알림(최신순) 순으로 `GEMINI_MAX_CALLS` 안에서 Gemini 요약으로 승격합니다. 기존 알림도 몇 시간 안에 차례로 `gemini` 로 바뀝니다.
   - **캐시 재사용**: `alerts.json` 에 `summarySource: "gemini"` 또는 `"curated"` 로 저장된 글은 다음 실행에서 재요약하지 않습니다. `curated` 는 수동 큐레이션으로 절대 덮어쓰지 않습니다. 이미 만든 `rules` 요약도 유지합니다.
   - **무료 Gemini API 키 3줄 가이드**: ① <https://aistudio.google.com/apikey> 에서 API 키 생성 → ② GitHub 저장소 `Settings → Secrets and variables → Actions → New repository secret` 에 이름 `GEMINI_API_KEY` 로 붙여 넣기 → ③ 워크플로(`.github/workflows/hourly-scrape.yml` = `docs/hourly-scrape.workflow.yml` 붙여넣기)의 Run hourly scraper `env` 에 `GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}` 한 줄이 있는지 확인.
   - 수동 정리: `python3 backend/scraper.py --clean-only --export ../public` (수집 없이 기존 `alerts.json` 요약만 정제·백필 · curated/gemini 캐시 유지)
3. **한계 (솔직하게)**: 0원 자동 스크래퍼는 공식 글 본문의 핵심 문장을 규칙(또는 무료 Gemini)으로 정제해 보여주므로, 쇼케이스처럼 아주 긴 글은 원문 링크(`공지 원문 보기`)와 함께 보거나 별도 큐레이션 요약(`summarySource: "curated"`)을 덮어씌우는 구조가 가장 정확합니다.

---

## 검증 명령

```bash
# 문법 검사 (의존성 설치 없이 가능)
python3 -m py_compile backend/*.py backend/adapters/*.py

# 31게임 레지스트리 상태 요약
cd backend && python scraper.py --list-games

# 수집 결과 미리보기 (네트워크 필요, 파일 쓰지 않음)
cd backend && python scraper.py --dry-run
cd backend && python scraper.py --dry-run --games sol-enchant,roadnine,poe2

# 기존 public/alerts.json 요약만 정제 (수집 없음)
cd backend && python scraper.py --clean-only --export ../public

# 테스트 (오프라인)
python3 -m unittest discover -s backend/tests -v   # test_scraper · test_platform_adapters · test_summary · test_fcm_push · test_moderate_reports
```
