# Changelog

Each release's notes are taken from its section here by the release workflow.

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
