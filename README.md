# Best Wishes for 2027

종이비행기를 타고 밤하늘을 여행하며 등불 속 소원을 읽고 내 소원을 새 등불에 담아 보내는 웹 작품입니다. Vite, TypeScript, Three.js, Supabase, Vercel을 사용합니다.

## 조작

- 화면을 드래그하거나 WASD와 방향키로 비행합니다. 등불을 누르면 가까운 등불에 초점을 맞추거나 그쪽으로 자동 비행합니다. 방향을 바꾸면 접근을 취소합니다.
- **소원 빌기**에서 본문과 선택 사항인 닉네임을 적고 색을 고릅니다. **등불에 담기** 후 위로 쓸어 올리거나 **날려 보내기**를 눌러 등록합니다. 실패하면 수정하거나 다시 전송할 수 있습니다.
- 읽을 때는 **여행 계속하기**, 작성할 때는 **취소**를 누릅니다. PC에서는 Esc도 사용할 수 있습니다. 공유 버튼은 사이트 주소만 공유합니다.

## 로컬 실행

Node.js 24와 npm, WebGL 2를 지원하는 브라우저를 권장합니다.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

`.env.example`을 `.env.local`로 복사하고 아래 값을 채웁니다. 주소가 없어도 비행할 수 있으며 읽기와 등록을 시도하면 설정 오류를 표시합니다.

| 변수 | 용도 |
| --- | --- |
| `VITE_SUPABASE_URL` | 프로젝트의 공개 URL. 끝에 슬래시를 붙이지 않습니다. |
| `VITE_SITE_URL` | 개발 서버에서 공유할 주소입니다. 생략하면 현재 사이트의 루트 주소를 씁니다. 빌드한 사이트에서는 항상 canonical 주소를 공유합니다. |

## 검색과 링크 공유

대표 주소는 https://best-wishes-2027.vercel.app/ 입니다. 도메인을 바꿀 때는 `index.html`의 canonical, Open Graph, Twitter 카드, JSON-LD와 `public/robots.txt`, `public/sitemap.xml`의 주소를 함께 수정합니다. Vercel Preview 빌드는 색인을 차단합니다.

공유 이미지는 `public/best-wishes-2027.jpg`입니다. 새 이미지로 교체할 때 파일명을 변경하고 OG와 Twitter 이미지 주소를 함께 갱신하면 기존 미리보기 캐시와 구분할 수 있습니다.

오프닝에는 제공된 `font/MESHEDDISPLAY-REGULAR.TTF`를 변환 없이 사용합니다. Vite가 preload와 CSS 주소를 같은 빌드 파일로 연결합니다. 파일을 교체하면 `index.html`과 `src/style.css`를 함께 수정하세요. 별도 라이선스 문서는 제공되지 않았습니다. 재배포 시 서체의 웹 사용 및 재배포 조건을 확인하고 관련 문서를 함께 보관하세요.

## Supabase

1. 새 프로젝트에서 `supabase/migrations`의 두 SQL 파일을 시간순으로 한 번씩 적용합니다. Supabase CLI 또는 플러그인의 마이그레이션 적용 기능을 사용합니다.
2. `supabase/functions/wishes/index.ts`를 `wishes`라는 Edge Function으로 배포합니다. `supabase/config.toml`에 지정한 대로 이 함수에서만 플랫폼 JWT 검사를 끕니다. 함수가 자체 서명한 익명 세션을 확인합니다. 서버의 기본 환경 변수 `SUPABASE_URL`과 `SUPABASE_SERVICE_ROLE_KEY`는 Edge Function에서만 읽습니다. 브라우저와 Vercel에 관리자 키를 설정하지 마세요.
3. 프런트엔드의 환경 변수를 설정하고 개발 서버를 재시작하거나 다시 빌드합니다.

첫 열람이나 전송 때 서명된 30일 세션을 발급합니다. 계정 없이 사용할 수 있도록 Edge Function이 인증과 RPC 호출을 담당합니다. 원본 IP를 앱 테이블에 기록하지 않습니다. 브라우저가 로컬 저장소를 차단하면 세션은 메모리에만 남습니다.

테이블은 RLS가 켜진 비공개 스키마에 있으며 브라우저용 정책이 없습니다. `wish_action`은 서비스 역할 전용입니다. 본문과 닉네임은 양끝 공백을 제거하고 유니코드 코드 포인트로 각각 300자와 30자를 제한합니다. 최근 20개 ID를 제외하고 무작위로 하나를 뽑으며 후보가 없을 때만 제외 조건을 완화합니다.

세션별 1분 동안 등록 1회, 조회 40회, 신고 5회를 허용합니다. 동시 요청은 세션 단위로 직렬화합니다. 같은 등록 키와 내용의 재시도에는 기존 ID를 반환합니다. 새로고침하면 초안과 재시도 키는 사라집니다. 세션을 새로 발급받아 제한을 우회할 수 있어 사용량이 급증하면 별도 봇 방지와 요청 제한을 검토하세요.

### 신고 검토와 숨김

운영자는 Supabase SQL Editor에서 신고를 검토한 뒤 해당 ID의 `hidden` 값을 변경합니다. 숨긴 소원은 이후 조회에서 제외됩니다.

```sql
select w.id, w.content, w.nickname, w.hidden, count(*) as reports
from wishes_private.reports r
join wishes_private.wishes w on w.id = r.wish_id
group by w.id order by reports desc;

-- update wishes_private.wishes set hidden = true where id = '<검토한 UUID>';
```

## 배포와 검증

GitHub 저장소를 Vercel 프로젝트에 연결하고 프로덕션 브랜치를 `main`으로 설정합니다. Vercel 프로젝트 환경 변수에 공개 URL을 등록한 뒤 배포합니다. 미리보기에도 DB가 필요하면 Preview 환경을 별도로 구성합니다. `vercel.json`에서 Vite, `npm run build`, 출력 경로 `dist`를 지정합니다. DB와 Edge Function 변경은 별도로 적용합니다.

- `npm test`는 설치된 Chrome을 Playwright로 실행합니다. Edge라면 `CHROME_CHANNEL=msedge`를 설정합니다. 데스크톱과 모바일 크기에서 접근 취소, 열람, 신고, 작성, 길이 제한, 실패 후 재시도, 스와이프와 복귀를 검증합니다. API 응답을 가로채 운영 DB에는 쓰지 않습니다.
- `tests/database.sql`은 공개 권한, 최근 소원 제외, 숨김과 빈 결과를 확인하고 롤백합니다. 소원이 없는 테스트 DB에서 실행하세요.
- 실제 배포 후 브라우저 두 곳에서 등록과 열람을 확인하세요. 실기기의 가상 키보드, 시스템 공유창, 장시간 발열과 프레임 속도는 에뮬레이션만으로 확인하기 어렵습니다. 느린 기기에서는 해상도와 먼 등불 수를 줄이고 Bloom 대신 광채 효과를 유지합니다.
