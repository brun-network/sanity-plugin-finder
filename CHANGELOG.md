# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.4] - 2026-12-30

### Internal

Nothing changes for users.

- ci: remove the signature of Claude from descriptions

## [0.1.3] - 2026-12-30

### Internal

Nothing changes for users.

- test: give a slow machine time to open the Studio
- ci: publish on every merge

## [0.1.2] - 2026-12-30

### Fixed

- On a touch screen, a tap on the alert icon of an item shows its message.

## [0.1.1] - 2026-12-30

### Fixed

- A Studio with Finder keeps one copy of Motion: Finder asked for Motion 14 and Sanity for Motion 15, so both were installed and loaded.
- `@sanity/ui` and `styled-components` are accepted from the versions Sanity 6.28 asks for. Installing Finder in such a Studio could fail on `styled-components`, or bring a second copy of `@sanity/ui`.
- The message of a change, with its Undo button, no longer goes missing when the message before it is closing, about three seconds after an Undo for example.

## [0.1.0] - 2026-12-30

### Added

- `finder()`, the plugin, and `defineFinderField`, an array field edited like the Finder: images, modules and nested folders, as tiles or as a list.
- Uploads from the toolbar or dropped at a place, 4 at a time, through Sanity or a pipeline of your own (`useUpload`).
- Drag, keyboard and touch to reorder and move, with undo. Rename, duplicate, copy and paste, preview, validation markers.
- Types of other plugins work with their own preview and input, `praxi.video` included.
- `finderList` and `finderListFields`: lists of documents ordered by drag, in folders, as tiles, rows or a horizontal strip, with your own components. An order made with `@sanity/orderable-document-list` is kept.
- `strip`, a third view for the field.

[Unreleased]: https://github.com/brun-network/sanity-plugin-finder/compare/v0.1.4...HEAD
[0.1.4]: https://github.com/brun-network/sanity-plugin-finder/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/brun-network/sanity-plugin-finder/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/brun-network/sanity-plugin-finder/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/brun-network/sanity-plugin-finder/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/brun-network/sanity-plugin-finder/releases/tag/v0.1.0
