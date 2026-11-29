# Changelog

All notable changes to SynapRule will be documented in this file.

## [0.1.0-setup] - 2026-11-30
### Added
- Initialized Git repository on `main` and scaffolded pnpm + Turborepo monorepo (`packages/shared`, `apps/api`, `apps/web`, `services/ai`, `infra/sql`).
- Configured root `package.json` (`engines.node >= 22`), TypeScript base config, ESLint, Prettier, Ruff, Vitest unit/integration configs, Dockerfiles, and `docker-compose.yml`.
- Created initial documentation (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/PROGRESS.md`, `docs/DEMO_SCOPE.md`, `docs/SETUP.md`).
