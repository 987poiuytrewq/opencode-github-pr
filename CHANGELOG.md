# Changelog

All notable changes to this project are documented here.

## [0.2.3] - 2026-11-29

### Fixed

- Restore hover feedback across clickable PR titles, indicators, filters, and pagination controls.
- Keep closed, draft, and merged PR indicators distinct from open-PR mergeability; use a neutral indicator when mergeability is unknown.
- Fall back to the authenticated GitHub CLI token when no GitHub token environment variable is set.
- Show all supported token environment variables in the sign-in troubleshooting guidance.

### Changed

- Rebase release contents on current `main`, including dashboard customization and status indicator styles.
