# Study Map

An Obsidian plugin that shows a **big-picture study map** of your vault in its own tab, and previews your notes inside the map's concept card.

- A fixed radial tree: a central topic, then branches, textbook items and concepts spreading outward. Positions never move, so you can learn the map by heart.
- Tap a node to zoom in. The path up, its children and related concepts are highlighted; the rest dims. A breadcrumb shows where you are.
- Tap a concept again to open its **card**: summary, detail items (expand / collapse all), and its parent, child and related concepts.
- The card's **Note · Source · Review · Questions · Wrong answers** buttons draw those vault notes **inside the card** with Obsidian's own renderer. **Open** opens a note in a new tab or a split.
- **Hide names** turns connected names into "?" so you can recall them before revealing.

## Data

The plugin only draws. It reads **one JSON file** from your vault (default `도구/그래프/지도 데이터.json`, set in the plugin settings) with this shape:

```json
{
  "nodes": [{ "id": "note file name", "type": "개념", "label": "name", "path": "folder/path", "page": "p19", "abstract": "…", "outline": [], "exam": 0 }],
  "edges": [{ "s": "source id", "t": "target id", "k": "상위 | 관련 | 등장 | 복습 | 기출 | …" }],
  "toc": [{ "part": "PART 1 …", "chapters": [{ "name": "CHAPTER 1 …", "page": "p2", "secs": [] }] }],
  "skeleton": { "root": "central topic", "갈래": [{ "id": "b1", "no": "①", "q": "branch question", "src": [["PART …", "CHAPTER …"]] }] }
}
```

In the author's vault this file is written by a script (`build_graph.py`) from the notes' front matter and links. When the file changes (for example after a git pull), open maps redraw by themselves. The plugin never changes your notes.

## Settings

| Setting | Default |
|---|---|
| Map data file | `도구/그래프/지도 데이터.json` |
| Wrong-answer note | `퀴즈/오답노트.md` |
| Where "Open" opens a note | New tab |

The interface text is Korean.

## Development

```bash
npm install
npm run lint        # eslint-plugin-obsidianmd (recommended config)
npm run check       # TypeScript
npm run build       # main.js + styles.css
npm run build:web   # dist/study-map.web.js + dist/study-map.css: the same map for a plain web page
```

| Path | Role |
|---|---|
| `src/main.ts` | The plugin: view, data loading, notes inside the card, settings |
| `src/map/` | The map itself (TypeScript + `map.css`), shared with the web page build |
| `src/plugin.css` | Styles that seat the map inside an Obsidian view |

Releases: bump the version in `manifest.json`, `versions.json` and `package.json`, add a `CHANGELOG.md` section, and push to `main`. GitHub Actions builds the release with notes and provenance attestations.

## License

[MIT](LICENSE)

---

## 한국어 안내

공부 볼트의 **큰 그림 지도**를 옵시디언 탭으로 띄우는 플러그인입니다. 개념 카드의 「노트 · 원문 · 복습 · 문제 · 오답」을 누르면 그 노트가 카드 안에 옵시디언 모양 그대로 보이고, 「열기」로 새 탭에서 열 수 있습니다.

- **설치 · 업데이트:** 옵시디언 커뮤니티 플러그인에서 「Study Map」을 설치하고, 새 버전이 나오면 각 기기에서 업데이트합니다.
- **데이터:** 볼트의 지도 데이터 JSON 파일 하나만 읽습니다. 볼트를 Pull하면 지도가 자동으로 다시 그려집니다.
- **지도 모양 · 동작의 원본**은 이 저장소의 `src/map/`입니다. 볼트의 웹 페이지(공부 그래프.html)는 `npm run build:web` 결과를 볼트의 `도구/그래프/vendor/`에 복사해 씁니다.
