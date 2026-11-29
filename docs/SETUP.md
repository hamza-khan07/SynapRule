# SynapRule Setup & Local Run Guide

## Prerequisites
- **Git**
- **Node.js `>= 22`** (Docker images use Node.js 22 LTS)
- **pnpm `>= 9`** (`corepack enable` or `npm install -g pnpm`)
- **Docker Desktop** (with WSL2 on Windows) & Docker Compose v2

## Quick Start (Full Stack via Docker)

1. **Clone & Configure Environment**
   ```bash
   cp .env.example .env
   # Review .env and set local dev passwords / optional LLM_CLOUD_API_KEY
   ```

2. **Install Workspace Dependencies**
   ```bash
   pnpm install
   ```

3. **Start Infrastructure & App Containers**
   ```bash
   docker compose up -d
   ```

4. **Run Database Migrations & Seed Synthetic Demo Data**
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

5. **Run Checks**
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test:unit
   pnpm test:integration
   ```

6. **Service Endpoints (Local Dev)**
   - Web App: `http://localhost:3000`
   - Core API: `http://localhost:4000/api/v1/health`
   - Python AI Service: `http://localhost:8000/health`
   - MinIO Console: `http://localhost:9001`
   - PostgreSQL: `localhost:5432` · Redis: `localhost:6379`
