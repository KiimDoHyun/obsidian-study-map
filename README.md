# Study Map (공부 지도) · 옵시디언 플러그인

공부 볼트([car-claims-study-Archive](https://github.com/KiimDoHyun/car-claims-study-Archive))의 **큰 그림 지도**를 옵시디언 안의 탭으로 띄우는 플러그인입니다.

- 「보험계약」을 가운데 두고 갈래 → 항목 → 개념이 바깥으로 뻗는 지도(자리 고정, 누르면 확대, 위로 가는 길 · 하위 · 관련 개념 강조, 이름 가리기).
- 개념을 누르면 정보 카드. 카드 머리의 **[노트] [원문] [복습] [문제] [오답]** 을 누르면 화면이 바뀌지 않고 **카드 안에 그 옵시디언 노트가 노트 모양 그대로** 보입니다(콜아웃 · 밑줄 · 필기 표시 · 표 그대로). 노트마다 **[열기]** 로 새 탭(또는 옆 칸)에서 열 수 있습니다.
- **데이터는 JSON 파일 하나**(`도구/그래프/지도 데이터.json`, 볼트의 `build_graph.py`가 만듦)만 읽습니다. 플러그인은 그리기만 하고, 볼트는 이 JSON만 만들면 됩니다. 볼트에서 그래프를 갱신하고 Pull하면 지도도 자동으로 다시 그려집니다.

> 이 저장소에는 **플러그인 코드만** 있습니다. 노트(원문 · 개념 · 복습 · 기출)는 볼트 저장소에 있고, 플러그인은 설치된 볼트에서 읽기만 합니다(고치지 않음).

## 설치 (BRAT, PC · 휴대폰 공통)

1. 옵시디언 설정 → 커뮤니티 플러그인 → 둘러보기에서 **BRAT**(Obsidian42 - BRAT)을 설치하고 켭니다.
2. 명령 팔레트(PC) 또는 BRAT 설정에서 **「Add a beta plugin for testing」** → `KiimDoHyun/obsidian-study-map` 입력 → 추가.
3. 커뮤니티 플러그인 목록에서 **Study Map (공부 지도)** 를 켭니다.
4. 왼쪽 리본의 지도 아이콘 또는 명령 「공부 지도 열기」.

업데이트는 BRAT이 릴리스를 보고 받아 옵니다.

## 설정

| 항목 | 기본값 |
|---|---|
| 지도 데이터 파일 | `도구/그래프/지도 데이터.json` |
| 오답노트 | `퀴즈/오답노트.md` |
| 「열기」로 노트를 여는 곳 | 새 탭 |

## 개발

지도 자체(모양 · 동작)는 볼트의 `도구/그래프/template.html`과 기준서 `도구/그래프/기준.md`가 기준입니다. 이 저장소의 `src/map.generated.*`는 그걸 옮긴 것이라 **직접 고치지 않습니다.**

```bash
# 볼트 저장소를 옆 폴더(../car-claims-study-archive)에 두고
npm install
npm run port      # template.html → src/map.generated.js · .css · map.skeleton.html
npm run build     # main.js · styles.css
```

| 파일 | 하는 일 |
|---|---|
| `src/main.ts` | 플러그인: 보기(탭), 데이터 읽기, 카드 안 노트 그리기(`renderNote`) · 오답 줄 모으기(`renderWrong`) · 노트 열기(`openNote`), 설정 |
| `src/plugin.css` | 옵시디언 보기에 지도를 앉히는 스타일, 카드 안 노트 모양 |
| `scripts/port_template.py` | 볼트 지도 페이지를 플러그인 코드로 옮김(바꾸는 곳은 스크립트 안 표에만) |
| `src/map.generated.js` · `.css` · `map.skeleton.html` | 자동 생성 |

릴리스: `manifest.json`과 `versions.json`의 버전을 올려 main에 올리면 GitHub Actions가 빌드해 그 버전 이름으로 태그 · 릴리스를 만듭니다(Actions 탭에서 「release」를 직접 돌려도 됨).
