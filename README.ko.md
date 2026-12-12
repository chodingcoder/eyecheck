<h1 align="center">👁 eyecheck</h1>

<p align="center">
  <b>AI 코딩 에이전트에게 눈을 달아 주세요.</b><br>
  명령 한 줄로 진짜 브라우저에서 페이지를 열고, 무엇이 고장 났는지 몇 줄로 알려 줍니다.
</p>

<p align="center"><a href="README.md">English</a></p>

![eyecheck가 실패한 API 호출, 그 때문에 난 JS 오류, 없는 이미지, 휴대폰에서 넘치는 배너를 찾아낸 화면](docs/demo.png)

```bash
npx eyecheck localhost:5173
```

> npm에 아직 올라가기 전이라면, 이 저장소에서 바로 같은 명령을 쓸 수 있습니다: `npx github:chodingcoder/eyecheck localhost:5173`

## 왜 만들었나

AI 코딩 에이전트(Claude Code, Codex, Cursor, Copilot…)는 화면 코드를 **눈을 감은 채** 고칩니다. 컴포넌트를 바꾸고, 빌드가 통과하면 *"다 됐습니다!"* 라고 말합니다. 그사이 페이지에서는 오류가 나고, 이미지는 404가 뜨고, 휴대폰에서는 화면이 옆으로 넘칩니다.

제대로 확인하려면 개발 서버를 켜고, 브라우저를 열고, 콘솔을 읽고, 네트워크 탭을 보고, 스크린샷을 찍고, 모바일 크기로 바꿔 또 찍어야 합니다. 매번 도구를 5~10번 부르고 토큰도 수천 개 듭니다. 그래서 에이전트는 보통 이 확인을 건너뜁니다.

**eyecheck는 이 일을 명령 하나로 끝냅니다.** 보고서는 에이전트의 문맥 창, 그리고 사람의 집중력에 들어갈 만큼 짧습니다.

- 🧠 **에이전트용으로 설계** — 출력은 15줄 안팎이고 점검 이름이 고정돼 있습니다. 종료 코드와 `--json`도 지원합니다.
- ⚡ **설정 없음** — 이미 깔린 Chrome이나 Edge를 씁니다. 150MB 브라우저 다운로드, 설정 파일, 테스트 코드가 모두 필요 없습니다.
- 📱 **데스크톱과 모바일을 동시에** 매번 확인합니다.
- 🖼 **화면 비교** — 기준선을 저장해 두고 고친 뒤 무엇이 움직였는지 보여 줍니다. 의도하지 않은 변화까지 잡습니다.
- 🎮 **시간 빨리 감기** — 게임이나 애니메이션 30초를 눈 깜짝할 새에 돌려 25초째에 나는 오류를 잡습니다.
- 🔌 **개발 서버를 대신 켜고 끕니다** (`--serve "npm run dev"`).
- 🔒 **내 컴퓨터 안에서만** 돌아갑니다. 계정이나 사용 통계 수집이 없습니다.

> eyecheck는 AI 코딩 에이전트에게 *"있었으면 하는 도구가 뭐야?"* 하고 물어서 나온 답입니다.

## 설치

**필요한 것:** Node.js 22 이상, 그리고 크로미움 계열 브라우저(Chrome, Edge, Brave, Chromium) 하나. 브라우저가 없으면 `npx playwright install chromium`을 실행하세요.

전역으로 설치하려면 [npm 패키지](https://www.npmjs.com/package/eyecheck)를 쓰세요:

```bash
npm install -g eyecheck
```

## 바로 써 보기

```bash
npx eyecheck http://localhost:5173      # 켜 둔 개발 서버 (":5173"만 써도 됨)
npx eyecheck index.html                 # 내 컴퓨터의 HTML 파일 (http로 띄워서 ES 모듈도 동작)
npx eyecheck --serve "npm run dev"      # 서버를 켜고, 주소를 기다렸다 점검하고, 끔
npx eyecheck :3000 /about /pricing      # 한 사이트의 여러 페이지
```

에이전트에게 사용법을 가르치는 것도 한 줄입니다. `CLAUDE.md`·`AGENTS.md`에 안내를 넣고 클로드 코드 스킬을 설치합니다.

```bash
npx eyecheck init
```

## 출력 예시

```text
$ npx eyecheck localhost:5173
eyecheck 0.1.0 · 1 page · desktop 1280x800, mobile 390x844 · 2.3s

FAIL  3 errors, 1 warning

http://localhost:5173
  ERROR  http-error       GET /api/reviews → 404 (fetch)
  ERROR  js-error         Cannot read properties of null (reading 'reviews')
                          at /(index):44:53
  ERROR  broken-image     Image did not load: /img/snake-plant.jpg (404)
                          element: main#products > article.card > img
  WARN   overflow         [mobile] Page is 720px wide on a 390px screen (sideways scrolling)
                          caused by: div.promo (720px wide, ends at 720px)
  "Tiny Plant Shop" · load 37ms · 5 requests · 5 KB · LCP 504ms · CLS 0
  screenshots: .eyecheck/index-desktop.png  .eyecheck/index-mobile.png

full report: .eyecheck/report.json
```

문제마다 **어디서** 왔는지 짚어 줍니다. 소스 줄일 수도 있고, 화면 요소나 요청일 수도 있습니다. 이미지를 읽는 에이전트는 스크린샷도 열어 볼 수 있습니다. 이 저장소를 내려받았다면 일부러 고장 낸 예제로 직접 해 보세요: `npx eyecheck examples/broken-shop`

## 점검 항목

| 점검 이름 | 단계 | 뜻 |
|---|---|---|
| `js-error` | 오류 | 잡히지 않은 예외나 처리 안 된 Promise 거부. 소스 위치를 함께 알려 줌 |
| `console-error` / `console-warning` | 오류 / 경고 | `console.error` / `console.warn` 호출 |
| `http-error` | 오류 ¹ | 요청이 4xx/5xx로 돌아옴 |
| `request-failed` | 오류 ¹ | 요청이 아예 응답을 못 받음 (연결 거부, DNS, CORS, 차단) |
| `broken-image` | 오류 | `<img>`가 안 뜸. 해당 요소를 짚어 줌 |
| `blank-page` | 오류 | 화면에 아무것도 없음 (글자·이미지·캔버스·색 있는 상자 모두 없음) |
| `solid-screen` | 경고 | 스크린샷이 한 가지 색뿐 (예: 아무것도 못 그리는 WebGL 캔버스) |
| `overflow` | 경고 | 페이지가 화면보다 넓음. 튀어나온 요소를 짚어 줌 |
| `load-failed` / `slow-load` / `crash` | 오류 / 경고 / 오류 | 페이지를 못 열었거나, 로딩이 안 끝났거나, 멈춰 죽음 |
| `action-failed` | 오류 | `--do` 단계가 실패. 이유를 알려 줌 (없음·숨겨짐·비활성·가려짐) |
| `server-log` | 경고 | `--serve`로 켠 개발 서버가 오류를 찍음 (예: 컴파일 오류) |
| `visual-diff` | 오류 | 화면이 `--diff-fail` 기준보다 많이 바뀜 |
| `no-viewport-meta` | 경고 | `<meta name="viewport">` 없음 (모바일에서만) |
| `no-title` | 경고 | `<title>` 없음 |
| `img-alt` / `control-name` / `input-label` | 경고 | 접근성 기본: 대체 텍스트 없는 이미지, 이름 없는 버튼·링크, 이름표 없는 입력칸 |
| `no-lang` / `missing-favicon` / `dialog` | 참고 | `-v`를 붙이면 보임 |

¹ 다른 사이트(분석 도구, CDN)로 가는 요청은 오류가 아니라 경고입니다.

점검을 빼려면 이름이나 묶음으로 지정하세요: `--skip a11y`, `--skip console-warning,overflow`. 묶음: `a11y`, `console`, `network`, `meta`.

## 화면 비교: 실제로 무엇이 움직였나

```bash
npx eyecheck :5173 --baseline     # 1. 고치기 전: 지금 모습을 기억
# ... 수정 ...
npx eyecheck :5173                # 2. 고친 뒤: 무엇이, 어디가 바뀌었는지 + 비교 이미지
```

![기준선, 수정 후, 비교 이미지: 버튼 색은 의도대로 바뀌었지만 배너 여백도 바뀌어 카드 전체가 아래로 밀렸다](docs/diff.png)

에이전트는 버튼 색만 바꾸려 했습니다. 그런데 비교해 보니 여백이 바뀌어 카드 전체가 아래로 밀려 있었습니다. `--diff-fail 1`을 붙이면 1% 넘게 바뀐 경우를 오류로 처리합니다. CI에서 쓰기 좋습니다.

## 게임과 애니메이션: 시간 빨리 감기

30초를 놀아야 나타나는 버그는 잠깐 확인해서는 절대 안 보입니다. `--advance`는 페이지의 시계(`setTimeout`, `setInterval`, `requestAnimationFrame`, `Date`, `performance.now`)를 바꿔 끼우고 앞으로 돌립니다.

```bash
npx eyecheck game.html --do "click #start" --advance 10s
```

## 흐름 따라 누르기

`--do`는 점검 전에 할 동작입니다. 여러 번 쓰거나 `;`로 이어 씁니다.

```bash
npx eyecheck :3000/login --do 'type #email ada@example.com' --do 'click text=Sign in' --do 'wait 1s'
```

동작: `click`, `dblclick`, `hover`, `type`, `press`, `hold`, `wait`, `advance`, `scroll`, `goto`, `screenshot`. 자세한 내용은 `npx eyecheck --help`에 있습니다.

## AI 에이전트와 함께 쓰기

`npx eyecheck init` 한 번이면 끝납니다. 손으로 하려면 아래 내용을 `CLAUDE.md`, `AGENTS.md`, `.cursor/rules` 같은 에이전트 지침 파일에 붙여 넣으세요.

```markdown
## Verify UI changes with eyecheck
After any change that affects what the browser shows, run `npx eyecheck <url | file.html>`
(or `npx eyecheck --serve "npm run dev"` when no server is running) and fix every ERROR before
reporting the task as done. Before a visual change, run it once with `--baseline`; afterwards it
reports what moved. Open the screenshots it lists when layout matters.
```

## CI (GitHub Actions)

GitHub 실행기에는 Chrome이 이미 있어서 따로 설치할 것이 없습니다.

```yaml
- run: npm ci && npm run build
- run: npx eyecheck --serve "npx vite preview --port 4173" / /about --fail-on warning
```

GitHub Actions에서는 주석(annotation)과 요약표도 자동으로 남깁니다.

## 종료 코드와 출력

```text
  -h, --help              show this help
      --version           show the version
```

종료 코드는 `0` 통과, `1` 문제 있음, `2` 실행 못 함입니다. 결과물은 `.eyecheck/` 폴더에 저장되고, 이 폴더는 git에서 알아서 빠집니다. 전체 옵션은 `npx eyecheck --help`로 볼 수 있습니다.

## 개발

이 저장소를 내려받은 뒤 의존성을 설치하고 테스트를 실행하세요:

```bash
npm install
npm test
```

## 라이선스

[MIT](LICENSE)
