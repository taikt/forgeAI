# Changelog

## [0.1.25] - 2026-06-15

### Added
- Tiered timeout: 30s warn (console) + 120s first-token hard abort + 45s idle + 180s total
- Hard context reset with summary when conversation exceeds 30K chars
- Debug logging: full tool names on every request

### Fixed
- "Waiting for backend" no longer shown in chat (console only)
- Loop detection directs model to output code in chat instead of stopping
- Removed harmful `[TOOL USE POLICY]` that blocked code output
- `tail=0` guard prevents empty context reset

### Changed
- `compressContext()` now drops middle messages + injects `[CONTEXT SUMMARY]`