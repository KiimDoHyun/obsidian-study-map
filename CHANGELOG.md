# Changelog

Each release's notes are taken from its section here by the release workflow.

## 0.4.4

- Term bubbles a step clearer: darker grey background, brighter text.

## 0.4.3

- Softer term bubbles and tooltips: dark grey with light grey text instead of black with white.

## 0.4.2

- Terms: in a concept card, other concepts named in the summary, details or table get a dotted underline; press (or Enter) for a dark bubble with the term's one-line summary from its own note, its page and "개념 설명 ›". Matches the note's [[links]] first, then concept names and frontmatter `aliases`.

## 0.4.1

- Web app: "▶ 랜덤 공부" opens a menu to pick the difficulty of the whole random study (쉬움 = OX, 중간 = OX · multiple choice · blanks, 어려움 = all); every concept of that study uses it. A concept's own "공부하기" mixes every kind and asks nothing.
- Web app: at the end of a round, "같은 문제 다시 풀기", "이 개념 한 번 더", "다른 개념 ›" (random study) or stop.
- Web app: when making questions fails, the real reason from Claude is shown with "다시 시도"; a plain-text answer is read as JSON when the JSON call fails.
- The "한 단계 위로" button is a smaller 32px square with a centred chevron; slate when it can go up, dashed and grey at the top. "한 단계 위로" and "전체 지도" show a quick tooltip instead of the slow browser title.
- Moves animate even when the header changes height on the way (e.g. "전체 지도" on a narrow screen used to jump in one frame).
- Faster map drawing: opaque canvas, fonts set only when they change, wrapped labels kept between frames, quiz results looked up once per frame, tree lines fully off screen skipped, and label halos left out while the map is moving.
- Breadcrumbs and accuracy filters also scroll sideways with a mouse wheel (down → right).
- Breadcrumbs and accuracy filters fade at the edge that has more to scroll to.
- Web app: "공부하기" is now "문제 풀기" and "랜덤 공부" is "랜덤 문제 풀기"; the action buttons get their own header row above the progress line.
- Web app: the random study runs in its own panel over the map ("랜덤 공부 · 쉬움", current concept, 개념 설명 · 접기 · 끝내기), not inside the concept card.
- Web app: questions are made, checked and graded from the printed text only; handwritten notes and marks are taken out.
- Web app: loading lines end in moving dots (. .. ...) instead of "…".
- Web app: failures show a short line ("문제를 만들지 못했어요 ⌄", "저장 실패 ⌄"); pressing it unfolds the reason.
- Web app: the app-side check no longer fails questions on answer position, bracketed abbreviations or the source anchor (checked again in the vault).
- Web app: questions that fail checking are made once more so a round has 5.
- Web app: a random study lives until "그만 풀기" or "끝내기"; while it runs, the header button reads "▶ 이어하기 · 중간 n/5" and its menu resumes, ends or starts anew. Rounds in progress are kept per concept when the card is closed.
- Web app: a spinning ring while choosing, making or grading questions and while saving.
- OX answers count toward answers, rounds and accuracy.

## 0.4.0

- Levels are question difficulty only: no level-up or level-down. Quiz results now carry answers counted (`n`), rounds (5 answers each) and accuracy of the latest answers.
- Header progress: concepts with at least one round, and answers per concept on average.
- Concept card: "n회 · m문제" instead of the level.
- Web app: "▶ 랜덤 공부" picks a concept (fewer rounds first) and asks 5 questions of random difficulty, then moves to another concept. Questions are asked again (oldest first); new ones are made while a concept · difficulty has fewer than 3.

## 0.3.9

- Learning progress reads "레벨 n% · 풀어 본 개념 n/N · 평균 정답률 n%"; under 10% it keeps one decimal.
- Accuracy filter chips are 30px tall (40px press area) and line up with their "정답률" label.
- The home button reads "전체 지도" (back to the whole map, not a filter reset); it and "‹" are 32px tall with a 40px press area.
- Web app: while saving, the line under the buttons reads "저장 중… 몇 분 걸려요", then "저장 중 n/7 · <step>".
- Web app: "저장" button with a save icon; the last save time sits under the buttons.

## 0.3.8

- Web app: smaller "볼트에 저장" button and a "↻ 새로고침" button beside it.

## 0.3.7

- Breadcrumbs are plain text links joined by "›" instead of pill buttons; the current place is bold.

## 0.3.6

- The card title reads "<view> - <concept>" (for example "개념 설명 - 1 보험과 리스크 관리"), with the place (PART › CHAPTER · page) in small type under it.

## 0.3.5

- The concept card's first view is labelled "개념 설명" in its header, and the way back from other views says "‹ 개념 설명".

## 0.3.4

- The card's way back from a sub view is labelled "개념 설명" (the concept's own summary), and the web app's practice questions are made five at a time with the next five made ahead.

## 0.3.3

- Removed the "hide names" practice mode. Detail items in the card always start expanded.

## 0.3.2

- Study progress and the accuracy filter now sit on their own labelled rows ("학습 진행", "정답률"), apart from the name-hiding toggle.

## 0.3.1

- The map takes an optional header toolbar from its host (the web build uses it for "save to vault" and its progress). No visible change in the Obsidian plugin.

## 0.3.0

- The map can now take a "study" view and live quiz results from its host (used by the web build in `src/web/`, which runs as a Claude artifact: practice questions, grading and "ask" by Claude). The Obsidian plugin itself stays a viewer; nothing changes in how it reads your vault.
- Web build entry is `src/web/index.ts` (`StudyMap.mountStudyMap`).

## 0.2.1

- The concept card also shows true/false (OX) quiz results, which are counted apart from the levels.

## 0.2.0

- Shows quiz results from the data file: concept nodes are colored by recent accuracy, a progress bar shows how far the current branch is, and five buttons filter concepts by accuracy (30% or less, 31–49%, 50–79%, 80% or more, not tried yet).
- The concept card has a "my study" line: accuracy, current level (1–5), recent answers and past-exam results.
- "Wrong answers" in the card now lists the concept's wrong or partly wrong rows from the quiz answer log (default `퀴즈/풀이 기록.md`).

## 0.1.3

- The map is now written in TypeScript (`src/map/`) and builds its page with DOM methods only (no `innerHTML`).
- Settings use Obsidian's declarative settings API, so they show up in settings search.
- The "hide names" toggle is stored with `App#saveLocalStorage` instead of `localStorage`.
- Popout-window safe timers and document access; minimum Obsidian version is now 1.13.0.
- Added an MIT license, an English README, release notes and build provenance attestations.

## 0.1.2

- Renamed to "Study Map" to follow the community directory naming rules.

## 0.1.1

- Reads the map from a single JSON data file.

## 0.1.0

- First release.
