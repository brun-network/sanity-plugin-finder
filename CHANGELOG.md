# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-30

### Added

- `finder()`, the plugin, and `defineFinderField`, an array field edited like the Finder: images, modules and nested folders, as tiles or as a list.
- Uploads from the toolbar or dropped at a place, 4 at a time, through Sanity or a pipeline of your own (`useUpload`).
- Drag, keyboard and touch to reorder and move, with undo. Rename, duplicate, copy and paste, preview, validation markers.
- Types of other plugins work with their own preview and input, `praxi.video` included.
- `finderList` and `finderListFields`: lists of documents ordered by drag, in folders, as tiles, rows or a horizontal strip, with your own components. An order made with `@sanity/orderable-document-list` is kept.
- `strip`, a third view for the field.

[Unreleased]: https://github.com/brun-network/sanity-plugin-finder/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/brun-network/sanity-plugin-finder/releases/tag/v0.1.0
