# Motif 구현 계획: agent-native 픽셀아트 / 스프라이트 애니메이션 에디터

핵심 결정 세 가지는 다음과 같습니다.

- 문서 모델은 indexed-palette 전용으로 시작합니다.
- 로컬 daemon이 문서 원본을 소유하고, 브라우저 에디터와 MCP가 같은 op log에 붙습니다.
- CRDT 없이 서버 순서 단일 op log로 갑니다.

저장소는 `.git`만 있는 빈 상태임을 확인했습니다. 프로젝트에 CLAUDE.md가 없어서 코드 컨벤션은 전달받은 내용을 따릅니다.

## 0. 조사 결과: 검증된 것과 추론

### Pixelorama (`gh`로 저장소 직접 확인)

| 항목             | 상태                 | 내용                                                                                                                                                                                                         |
| ---------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 라이선스         | 검증                 | MIT, "Copyright (c) 2019-present Orama Interactive and contributors"                                                                                                                                         |
| 스택             | 검증                 | GDScript, Godot 4.7.1, 최신 릴리스 v1.2.4 (2026-11-03)                                                                                                                                                       |
| 기능             | 검증 (README)        | 타임라인(layers/frames), onion skinning, frame tags, indexed mode, tilemap layer, clipping mask, 비파괴 layer effect, 팔레트, PNG/APNG/spritesheet/GIF/video export, 3D layer, extensions, 프로젝트 metadata |
| 내부 모델        | 검증 (`src/Classes`) | `Project`, `Frame`, `Layers/*`, `Cels/*`(Pixel, Group, TileMap, 3D, Audio), `AnimationTag`, `SelectionMap`, `ImageExtended`                                                                                  |
| `.pxo` 포맷      | 검증 (`OpenSave.gd`) | ZIP 컨테이너. `data.json` + `mimetype` + `preview.png` + `image_data/frames/<n>/layer_<m>` raw 바이트, indexed cel은 `indices_layer_<m>` 별도                                                                |
| Aseprite 호환    | 파일 존재만 검증     | `SoftwareParsers/AsepriteParser.gd`, `AnimationExporters/AsepriteExporter.gd`. 지원 범위는 미확인                                                                                                            |
| CLI              | 부분 검증            | README는 "Automate file exports"라고만 명시. 인자 목록은 확인 못 함                                                                                                                                          |
| Extensions API   | 추론                 | `ExtensionsApi.gd`는 존재. 외부 프로세스용 프로토콜이 없다는 것은 추론                                                                                                                                       |
| Pixelorama용 MCP | 미검증               | 웹 검색 1회에서 못 찾음. 없다고 단정할 수 없음                                                                                                                                                               |

### paper.design (공식 사이트와 docs 확인)

검증된 것:

- 캔버스는 HTML/CSS 기반입니다 ("Paper's HTML/CSS canvas means your design exports as code").
- Paper Desktop을 열면 MCP 서버가 백그라운드로 뜨고 Paper CLI가 설치됩니다. agent는 `paper mcp`를 stdio로 실행합니다.
- 레거시 엔드포인트 `http://127.0.0.1:29979/mcp`는 파일이 열려 있을 때만 동작합니다.
- 원격 MCP `https://mcp.paper.design`는 early access이고 로그인이 필요합니다.
- 웹 버전은 `app.paper.design`입니다.
- 가격은 Free가 MCP tool call 주 100회, Pro가 $20(연 결제 시 editor당 $16)에 주 1M회입니다. 과금 축이 MCP 호출량입니다.

미검증 또는 추론:

- tool 이름(`get_screenshot`, `write_html`, `get_jsx`, `get_selection`, `create_artboard`, `update_styles`)은 서드파티 글에서만 확인했습니다. 공식 docs 페이지에는 목록이 없고, 개수도 출처마다 20~36개로 다릅니다.
- 사람과 agent 편집이 공존하는 방식(undo 귀속, 충돌 처리)과 내부 문서 모델은 공개 자료에서 확인하지 못했습니다.

### 계획에 영향을 주는 발견

- Aseprite용 MCP 서버가 이미 여러 개 있습니다 (`diivi/aseprite-mcp`, `willibrandon/pixel-mcp`, 실행 중인 에디터를 조작하는 `aseprite-live-mcp`). "픽셀 에디터에 MCP를 붙였다"는 차별점이 못 됩니다.
- 이 머신의 `pnpm`은 corepack 캐시가 깨져 실행되지 않습니다. `bun` 1.4.0과 Node 22.17.0은 정상입니다.

## 1. 제품 정의

**"agent-native"의 의미.** Paper의 핵심은 MCP 유무가 아니라 문서의 원재료가 LLM이 이미 잘 다루는 것(HTML/CSS)이라는 점입니다. 픽셀아트에서 그에 해당하는 것은 팔레트 인덱스의 2D 격자입니다. Motif에서는 다음 네 가지를 뜻합니다.

1. 문서가 텍스트로 읽고 쓸 수 있는 indexed grid입니다.
2. 모든 변경이 행위자가 기록된 transaction입니다.
3. agent가 결과를 볼 수 있는 피드백(주석 달린 스냅샷, diff, 분석기)이 1급 기능입니다.
4. 사람과 agent가 같은 live 문서를 봅니다.

**MVP 코어.**

- indexed 스프라이트, 레이어(가시성, 불투명도, 순서), 프레임/cel, duration, 태그
- 도구: pencil, eraser, bucket, line, rect, ellipse, color picker, rect selection, move
- 팔레트 편집, onion skin, 재생
- PNG / spritesheet+JSON / GIF export, `.aseprite` import

**보류.** RGBA truecolor 모드, tilemap layer, layer effect와 clipping mask, 3D/audio layer, 회전 알고리즘(cleanEdge 등), extensions, 커스텀 브러시, 그라디언트/디더링, video export, 다중 사용자 실시간 협업.

**Pixelorama CLI나 Aseprite 스크립팅 구동으로는 안 되는 것.**

- 영역 단위로 픽셀을 텍스트로 읽고, 같은 표기법으로 다시 씁니다. Lua나 스크립트 생성이 필요 없습니다.
- 매 쓰기마다 변경 bbox, 변경 픽셀 수, 확대 스냅샷을 돌려받습니다.
- agent 작업이 사람 undo 스택과 분리된 단위로 남아, 사람이 작업 단위로 되돌릴 수 있습니다.
- 사람의 현재 선택 영역, 활성 레이어, 프레임이 그대로 agent의 컨텍스트가 됩니다.
- 유료 앱 설치 없이 같은 엔진이 headless로 돌아 CI에서도 씁니다.
- export target이 문서에 저장되어, agent가 그린 뒤 게임 저장소의 에셋 경로로 바로 내보냅니다.

## 2. 문서 모델

**결정: v1은 indexed 전용입니다.** cel 하나는 `Uint8Array(width * height)`이고 0은 투명입니다. 팔레트는 최대 256색(RGBA)입니다. truecolor와 알파 블렌딩을 포기하는 대신 LLM 가독성, 1바이트/픽셀 효율, 팔레트 스왑을 얻습니다. `colorMode`는 처음부터 discriminated union으로 두어 나중에 `"rgba"`를 추가할 수 있게 합니다.

**구조.** `Sprite { id, name, width, height, colorMode, palette, layers[], frames[], cels: Record<"layerId:frameId", Cel>, tags[], exportTargets[] }`. ID는 `L1`, `F3`처럼 짧고 안정적인 문자열로 합니다. 좌표는 좌상단 원점, x는 오른쪽, y는 아래이며 모든 tool 응답에 명시합니다.

**agent용 텍스트 표현(text-grid).** 픽셀당 1문자이고 `.`은 투명, `0-9a-zA-Z`는 팔레트 인덱스입니다. 팔레트 범례, 열 눈금, 행 번호를 붙입니다.

```
palette: . transparent | 1 #1a1c2c | 2 #b13e53 | 3 #ffcd75
     0123456789012345
  0  ................
  1  .....111111.....
  2  ....12222221....
```

- 62색을 넘으면 2자리 hex 모드, 큰 영역은 행 단위 RLE 옵션을 씁니다.
- 읽기는 항상 영역 단위입니다: `{ layer, frame, rect }`.
- 공백 없는 문자열과 공백 구분 중 어느 쪽이 LLM 정확도가 높은지는 미검증이라 Phase 0에서 측정합니다.

**Operation log가 진실의 원천입니다.**

- op은 의미 단위입니다: `set_pixels`, `line`, `rect`, `ellipse`, `fill`, `paint_grid`, `replace_color`, `shift`, `flip`, 그리고 layer / frame / tag / palette 구조 op.
- op 적용 시 `Patch { celKey, rect, before, after }`를 만들어 undo는 patch로 수행합니다. op별 역연산을 구현할 필요가 없습니다.
- `Transaction { id, seq, actor, label, task?, ops, patches }`가 undo 단위입니다.

**60fps 페인팅.** 진행 중인 stroke는 로컬 preview 버퍼에 그리고, pointerup에 op 하나로 commit합니다. 문서는 React 밖의 typed array이고 렌더는 dirty rect만 갱신합니다.

**시각 피드백.** `screenshot`은 PNG image content를 반환합니다.

- nearest-neighbour 확대(긴 변 512~1024px 자동), 투명 체커보드
- N픽셀 간격 격자와 축 좌표 라벨
- 특정 seq 이후 변경 픽셀 하이라이트
- 애니메이션은 태그 단위 contact sheet(프레임 번호 라벨)

스냅샷 compositor는 에디터와 같은 코드라서 사람과 agent가 같은 픽셀을 봅니다.

## 3. Agent 인터페이스

**연결 방식: 로컬 daemon + stdio 프록시 (Paper Desktop과 같은 형태, 앱 없이).**

- `motif serve`: 127.0.0.1에 뜨는 daemon입니다. 문서 원본과 op log를 소유하고, 에디터 UI 정적 파일, WebSocket, Streamable HTTP MCP(`/mcp`)를 서빙합니다.
- `motif mcp`: agent가 실행하는 stdio MCP입니다. daemon이 없으면 띄우고 프록시합니다. agent 여러 개가 붙어도 문서는 하나입니다.
- 에디터 UI를 daemon이 localhost에서 직접 서빙하므로, hosted https 페이지에서 localhost로 접속할 때 생기는 브라우저 로컬 네트워크 권한 문제를 피합니다.
- 브라우저 탭 없이도 agent가 작업할 수 있습니다.
- hosted remote MCP는 Phase 5로 미룹니다. 처음부터 클라우드로 가면 인증과 과금이 핵심 루프 검증보다 먼저 와야 합니다.

**Tool 세분성: shape/op 단위 batch가 기본, grid stamp가 래스터 쓰기, 픽셀 단위 호출은 없습니다.** tool call 하나가 transaction 하나입니다.

| 분류           | Tool                                                                       | 비고                                                    |
| -------------- | -------------------------------------------------------------------------- | ------------------------------------------------------- |
| 읽기           | `get_document`                                                             | 구조 요약: 크기, 팔레트, 레이어, 프레임, 태그, 현재 seq |
| 읽기           | `get_selection`                                                            | 사람의 선택 rect, 활성 layer/frame, 현재 색             |
| 읽기           | `read_pixels`                                                              | 영역을 text-grid로 반환                                 |
| 읽기           | `screenshot`                                                               | 프레임, 영역, contact sheet, diff 하이라이트            |
| 읽기           | `get_history`                                                              | transaction 목록 (actor, label, bbox)                   |
| 그리기         | `draw`                                                                     | `ops[]` batch: pixels, line, rect, ellipse, fill        |
| 그리기         | `paint_grid`                                                               | text-grid를 위치에 스탬프. `write_html`에 해당          |
| 그리기         | `replace_color`, `transform`                                               | 색 치환, shift/flip/rotate90                            |
| 구조           | `create_sprite`, `edit_layers`, `edit_frames`, `edit_tags`, `edit_palette` | 각각 action 유니온                                      |
| 흐름           | `undo`, `export`                                                           | transaction/task 단위 되돌리기, png/spritesheet/gif     |
| 분석 (Phase 3) | `analyze`                                                                  | 팔레트 히스토그램, 프레임 간 diff, 고립 픽셀, bbox      |

모든 쓰기 tool은 `{ seq, changedRect, changedPixels }`를 반환하고 `preview: true`면 변경 영역 크롭 스냅샷을 함께 줍니다. 사용 가이드는 MCP server instructions에 넣습니다.

## 4. 사람/agent 공동 편집

**결정: CRDT 없이 daemon 권위의 단일 total-order op log입니다.** 픽셀 데이터는 셀 단위 last-writer-wins가 자연스럽습니다. v1은 사람 1명과 로컬 agent N개라서 CRDT의 복잡도를 감당할 이유가 없습니다.

- **낙관적 적용**: 에디터는 자기 op을 즉시 적용합니다. 그 사이에 원격 transaction이 끼어들면 pending을 되감고 원격을 적용한 뒤 다시 적용합니다.
- **귀속**: 모든 transaction에 `Actor { kind: "human" | "agent", id, name }`가 붙습니다. Activity 패널에 누가 무엇을 어느 영역에 했는지 표시합니다.
- **Undo**: 스택은 actor별입니다. Cmd+Z는 사람 것만 되돌립니다. agent 작업은 패널에서 transaction 또는 task(한 agent 턴의 묶음) 단위로 되돌립니다.
- **선택적 revert 규칙**: 최신이 아닌 transaction을 되돌릴 때는 현재 값이 그 transaction의 `after`와 같은 픽셀만 `before`로 복원합니다. 이후 누가 덧칠한 픽셀은 건드리지 않습니다. 구조 op(레이어 삭제 등)은 충돌이 없을 때만 복원하고, 아니면 이유와 함께 거부합니다.
- **Selection-as-context**: 사람의 선택, 활성 layer/frame이 presence로 daemon에 올라가고 `get_selection`으로 노출됩니다. 쓰기 tool에 `clipToSelection` 옵션을 두어 "이 영역만 고쳐"가 안전하게 동작합니다.
- **충돌 처리**: 사람이 stroke 중인 영역에 agent op이 오면 순서대로 적용합니다(나중에 commit된 쪽이 위). agent 쓰기 영역은 캔버스에 잠깐 하이라이트합니다. 잠금은 두지 않습니다.

## 5. 렌더링과 에디터 스택

- **Canvas2D**: 팔레트 LUT로 RGBA 버퍼를 합성하고, 1x offscreen에 `putImageData`한 뒤 `imageSmoothingEnabled = false`로 확대합니다. 오버레이(격자, 선택, 커서, agent 하이라이트)는 별도 canvas입니다. 1024² 이하 스프라이트에 WebGL은 과합니다. 셰이더 기반 layer effect는 나중에 `Renderer` 인터페이스 뒤에 추가합니다.
- **프레임워크**: Vite + React 19 SPA입니다. SSR이 필요 없어 Next.js는 쓰지 않습니다. Zustand는 UI 상태(도구, 줌, 패널)에만 쓰고, 문서는 core의 `DocumentStore`를 `useSyncExternalStore`로 구독합니다. 스타일은 Tailwind v4입니다.
- **서버 측**: Hono(Node와 Workers 양쪽에서 동작), `ws`, `@modelcontextprotocol/sdk`, `zod`, `fflate`(PNG/ZIP용 deflate)를 씁니다.
- **도구**: bun workspaces, `bun test`, Biome(2-space, semicolons, double quotes, trailing commas 설정)을 씁니다. 배포되는 CLI는 Node 타깃으로 빌드해 bun 없이 실행되게 합니다.
- **데스크톱**: v1은 `npx`로 충분합니다. 래핑이 필요해지면 daemon이 Node이므로 Electron이 가장 단순합니다. Tauri는 sidecar가 필요합니다.

## 6. 영속성과 서비스 형태

- **Local-first**: daemon이 실행된 작업 디렉터리의 `.motif` 파일을 읽고 씁니다. 자동 저장과 op journal로 크래시를 복구합니다. agent가 일하는 곳이 사용자의 저장소이기 때문입니다.
- **네이티브 포맷 `.motif`**: ZIP 안에 `manifest.json`(구조, 팔레트, 태그, export target), `cels/<layer>_<frame>.png`(indexed PNG-8), `preview.png`를 넣습니다. `.pxo`와 같은 계열의 구조입니다. git에서 diff되지는 않지만 PNG도 마찬가지이고, 단일 파일이 사람에게 다루기 쉽습니다.
- **Export target**: 문서에 `{ format, path, scale, tag }`를 저장합니다. `export` tool과 `motif export` CLI가 같은 설정으로 게임 저장소에 다시 내보냅니다.
- **Interop 순서**:
  1. `.aseprite` import. 사실상 표준이고 포맷 스펙이 공개되어 있습니다. Aseprite 코드는 참조하지 않습니다.
  2. PNG / spritesheet import.
  3. `.pxo` import.
  4. `.aseprite` export.

  256색을 넘는 파일은 경고와 함께 양자화합니다.
- **클라우드 (Phase 5)**: Cloudflare Workers + 문서당 Durable Object에 같은 `session` 패키지를 올립니다. R2에 파일, D1에 메타데이터, Better Auth로 인증, 읽기 전용 공유 링크, OAuth 붙은 remote MCP를 둡니다. Vercel은 필요 없습니다.

## 7. 라이선스

- **코드**: MIT이므로 번역 포팅이 가능합니다. 포팅한 파일에는 원 저작권 고지와 MIT 전문을 `THIRD_PARTY_NOTICES`에 유지합니다. 실제 포팅 후보는 `DrawingAlgos.gd`, `FloodFillObject.gd`, `AsepriteParser.gd` 정도이고 나머지는 개념 참고입니다.
- **별도 확인 필요 (미검증)**: cleanEdge, OmniScale, rotxel 같은 서드파티 알고리즘의 원 라이선스, 그리고 `assets/`의 폰트, 테마, 번들 팔레트의 개별 라이선스입니다. 확인 전에는 재사용하지 않고 UI 에셋은 전부 새로 만듭니다.
- **브랜딩**: MIT는 상표권을 주지 않습니다. 제품명, 도메인, 로고, 스크린샷에 "Pixelorama"를 쓰지 않고 후원이나 제휴를 암시하지 않습니다. "`.pxo` 파일 import 지원" 같은 서술적 사용은 괜찮습니다. Aseprite, Paper도 같습니다. Pixelorama의 상표 등록 여부는 미검증입니다.
- **"Motif" 이름**: X11 UI 툴킷 Motif(The Open Group)와 동명 서비스들이 있는 것으로 기억합니다(미검증). 공개 전에 상표, 도메인, npm 패키지명 검색이 필요합니다.

## 8. 저장소 구조

```
motif/
  package.json            # bun workspaces
  tsconfig.base.json, biome.json
  packages/
    core/                 # @motif/core: 순수 TS, 의존성 0, DOM/Node 금지
      src/sprite/         # 모델 타입, 생성, ID
      src/palette/
      src/raster/         # line, rect, ellipse, flood fill (Uint8Array 대상)
      src/ops/            # Op 유니온, applyOp, Patch
      src/history/        # Transaction, log, undo, 선택적 revert
      src/text-grid/      # encode / decode
      src/compose/        # 레이어 합성 → RGBA
    session/              # @motif/session: 권위 문서 + log + actor + pub/sub, wire protocol(zod)
    snapshot/             # @motif/snapshot: 확대, 격자, 라벨(내장 비트맵 폰트), contact sheet, diff
    codecs/               # @motif/codecs: png, motif-file, spritesheet, gif, aseprite, pxo
    mcp/                  # @motif/mcp: createMotifMcpServer(session), tool 정의
  apps/
    cli/                  # motif serve | mcp | export
    editor/               # Vite + React: features/canvas, tools, layers, timeline, palette, activity, session
    cloud/                # (Phase 5) Workers + Durable Object
```

경계 규칙:

- `core`는 아무것도 import하지 않습니다.
- `session`은 `Transport`, `Clock`, `IdGenerator`, `Storage`를 주입받아 Node, 브라우저 테스트, Durable Object에서 같은 코드로 돕니다.
- `mcp`는 `session` 인터페이스만 압니다.

## 9. 단계별 로드맵

### Phase 0: 스캐폴드와 가독성 스파이크 (1~2일)

- **범위**: workspace, Biome, tsconfig, CI 설정. 그리고 text-grid 인코딩 3종(붙여쓰기, 공백 구분, RLE)으로 16×16과 32×32 스프라이트의 읽기→수정→쓰기 정확도를 측정합니다.
- **검증**: `bun test`와 `biome check`가 통과합니다. 인코딩별 정확도 표가 나옵니다. 이 결과로 기본 인코딩과 권장 최대 영역 크기를 정합니다.

### Phase 1: agent-native 루프 증명

**데모**: Claude Code에서 "16×16 슬라임을 그려줘"라고 하면 브라우저 캔버스에 실시간으로 나타나고, 사람이 pencil로 덧칠하고, Activity 패널에서 agent 작업만 되돌립니다.

**범위**: 스프라이트 1개. 모델에는 layer/frame이 있지만 UI는 단일 layer/frame만 보여줍니다. 메모리 상태에 JSON 자동 저장만 둡니다.

만들 모듈 (순서대로):

1. `packages/core/src/sprite/sprite.ts`: `Sprite`, `Layer`, `Frame`, `Cel`, `Palette` 타입, `createSprite()`, `celKey()`.
2. `packages/core/src/raster/`: `line.ts`(Bresenham), `rect.ts`, `ellipse.ts`, `flood-fill.ts`. `(pixels, width, height, ...) => Rect` 형태의 순수 함수입니다.
3. `packages/core/src/ops/op.ts`, `apply-op.ts`: `applyOp(sprite, op): Patch[]`. 범위 밖 좌표는 클립하고, 잘못된 layer/frame ID는 typed error로 처리합니다.
4. `packages/core/src/history/transaction.ts`, `revert.ts`: `commit()`, `revertTransaction()`(4장의 선택적 규칙).
5. `packages/core/src/text-grid/encode.ts`, `decode.ts`.
6. `packages/core/src/compose/flatten.ts`: `flattenFrame(sprite, frameId): Uint8ClampedArray`.
7. `packages/codecs/src/png/encode.ts`(fflate), `packages/snapshot/src/render-snapshot.ts`(확대, 체커보드, 격자, 좌표 라벨).
8. `packages/session/src/session.ts`, `protocol.ts`:
   - `createSession({ storage, clock, ids })`
   - `submit(actor, { label, ops, task? })`
   - `revert(actor, txId)`
   - `subscribe(listener)`
   - 메시지 타입: `snapshot`, `submit`, `committed`, `rejected`, `presence`
9. `packages/mcp/src/server.ts`, `tools/*.ts`: `get_document`, `read_pixels`, `draw`, `paint_grid`, `screenshot`, `get_history`, `undo`.
10. `apps/cli/src/serve.ts`(Hono 정적 서빙, `ws`, `/mcp`), `mcp-stdio.ts`(daemon 자동 기동과 프록시), `main.ts`.
11. `apps/editor/src/features/`:
    - `session/`: ws 클라이언트, 낙관적 적용
    - `canvas/`: 뷰포트, 줌/팬, dirty-rect 렌더
    - `tools/`: pencil, eraser
    - `palette/`
    - `activity/`: transaction 목록, actor 배지, revert 버튼

보안 기본값: 127.0.0.1에만 바인딩, `Origin` 검사, 실행 시 생성한 토큰을 WS와 HTTP MCP에 요구합니다(DNS rebinding 방지).

검증:

- **단위 테스트**: 모든 op에 대해 "적용 후 revert하면 원본과 바이트 동일"한지 봅니다. text-grid는 encode/decode 왕복을 테스트합니다. 스냅샷 PNG는 golden 파일과 비교합니다.
- **통합 테스트**: MCP SDK `Client`와 `InMemoryTransport`로 `draw` → `read_pixels` → `undo` 시나리오를 돌립니다. 가짜 ws 클라이언트 2개로 순서 수렴을 확인합니다.
- **수동 E2E**: `claude mcp add motif -- node apps/cli/dist/main.js mcp` 후 위 데모를 재현합니다. 탭을 닫은 상태에서도 agent가 그리고 `screenshot`을 받는지 확인합니다.

### Phase 2: 쓸 만한 에디터

- **범위**: 다중 layer/frame, 타임라인과 재생, onion skin, 태그, rect selection과 `get_selection` / `clipToSelection`, 나머지 도구(bucket, line, rect, ellipse, picker, move), 팔레트 편집, `.motif` 저장/열기, PNG와 spritesheet export, agent 쓰기 영역 하이라이트.
- **모듈**: `editor/features/{layers,timeline,selection}`, `codecs/src/{motif-file,spritesheet}`, `mcp/tools/{edit-layers,edit-frames,edit-tags,edit-palette,get-selection,export}`.
- **검증**: 사람이 영역을 선택하고 "이 부분 명암만 고쳐"라고 하면 선택 밖 픽셀이 0개 변경됩니다(자동 테스트). `.motif` 저장/열기 왕복이 동일합니다.

### Phase 3: 애니메이션 루프, 분석기, interop

- **범위**: contact sheet, 프레임 간 diff 스냅샷, `analyze`, GIF export, `.aseprite`와 `.pxo` import, export target, headless `motif export`.
- **검증**: agent가 idle 4프레임을 만들고 contact sheet로 자기 검수한 뒤 GIF와 spritesheet를 지정 경로에 출력합니다. Aseprite 샘플 파일 코퍼스를 import해 합성 결과를 Aseprite 출력 PNG와 픽셀 비교합니다.

### Phase 4: 배포

- **범위**: npm 배포, agent별 설치 한 줄(Claude Code, Cursor, Codex), agent용 가이드/skill, 문서와 랜딩 페이지. 필요하면 Electron 래퍼.
- **검증**: 깨끗한 머신에서 `npx` 한 줄 실행부터 첫 스프라이트까지 5분 안에 됩니다.

### Phase 5: 클라우드

- **범위**: Durable Object 세션, 인증, 공유 링크, OAuth remote MCP, 사용량 계측.
- **검증**: 두 브라우저와 원격 agent 하나가 같은 문서에서 수렴합니다.

## 10. 리스크와 열린 질문

**계획을 바꿀 수 있는 리스크**

1. **LLM의 픽셀아트 품질 한계.** 공간 정밀도가 부족하면 "agent가 처음부터 그린다"보다 "agent가 지루한 작업을 맡는다"(리컬러, 변형, 중간 프레임, export 파이프라인)로 포지셔닝이 이동합니다. Phase 0 스파이크와 Phase 1 데모가 판정 기준입니다.
2. **text-grid 토큰화.** 인코딩에 따라 정확도와 비용이 크게 갈릴 수 있습니다. 결과에 따라 권장 캔버스 크기와 영역 읽기 기본값이 바뀝니다.
3. **기존 Aseprite MCP와의 차별화.** 기능 수로는 못 이깁니다(104개 tool을 가진 서버도 있음). 피드백 루프, 귀속과 revert, headless, 저장소 연결로 승부해야 합니다.
4. **indexed 전용 결정.** 반투명과 truecolor 작업물 import에서 손실이 납니다. 사용자 반발이 크면 RGBA 모드를 Phase 3으로 당깁니다.
5. **선택적 revert의 직관성.** "덧칠된 픽셀은 안 돌아온다"는 규칙이 혼란스러우면 UI에서 미리보기를 보여줘야 합니다.
6. **이름 충돌.** 7장 참고.

**사용자 결정이 필요한 것**

- **1차 타깃**: 코딩 agent를 쓰는 게임 개발자인지, 픽셀 아티스트인지. 이 계획은 전자를 가정했고, 후자라면 에디터 완성도(Phase 2)의 비중이 훨씬 커집니다.
- **오픈소스 여부와 라이선스**: Pixelorama 코드를 포팅하면 MIT 고지 의무만 생기고 Motif 자체는 비공개여도 됩니다.
- **수익 모델**: Paper처럼 MCP 호출량으로 과금할지, 로컬은 무료로 두고 클라우드를 유료로 할지.
- **이미지 생성 모델 통합**: 생성 후 픽셀화/팔레트화 파이프라인을 넣을지. Paper는 image generation을 요금제에 포함합니다. 이 계획에는 넣지 않았습니다.
- **이름과 도메인 확정.**

**제가 그냥 정할 것**: bun workspaces, Canvas2D, Vite + React, Zustand, Hono, zod, fflate, CRDT 없음, daemon 권위 모델, tool 이름과 세분성, `.motif` ZIP 구조.

### Critical Files for Implementation

- /Users/hippoo/Desktop/01_projects/05_zero2one/motif/packages/core/src/ops/apply-op.ts
- /Users/hippoo/Desktop/01_projects/05_zero2one/motif/packages/core/src/history/revert.ts
- /Users/hippoo/Desktop/01_projects/05_zero2one/motif/packages/core/src/text-grid/encode.ts
- /Users/hippoo/Desktop/01_projects/05_zero2one/motif/packages/session/src/session.ts
- /Users/hippoo/Desktop/01_projects/05_zero2one/motif/packages/mcp/src/server.ts
