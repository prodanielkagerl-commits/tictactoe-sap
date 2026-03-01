# Technical Challenge - Tic-Tac-Toe (SAP CAP + SAPUI5)

Full-stack tic-tac-toe game with:

- SAP CAP backend (Node.js + CDS)
- SAPUI5 frontend
- SQLite for local persistence
- Optional AI integration for bot moves via environment variables

## Features Implemented

- Game modes: `HumanVsHuman` and `HumanVsBot`
- Best-of series: `3`, `5`, `7`
- Session score tracking across matches
- Persistent active session (resume after browser refresh)
- Match and session history
- Bot difficulty levels: `easy`, `medium`, `hard`
- Optional external AI API call with automatic local fallback

## Project Structure

- `db/schema.cds`: domain entities (`Sessions`, `Matches`)
- `srv/game-service.cds`: OData service + actions
- `srv/game-service.js`: game rules, series flow, bot logic, AI API fallback
- `app/webapp/*`: SAPUI5 application (single page)

## Setup

1. Install dependencies

```bash
npm install
```

2. Configure environment variables (optional AI)

```bash
copy .env.example .env
```

3. Start app

```bash
npm run watch
```

## URL

- UI: `http://localhost:4004/webapp/index.html`

## Service Actions

- `createSession(gameMode, bestOf, botDifficulty)`
- `startNextMatch(sessionId)`
- `makeMove(matchId, cellIndex, player)`
- `resumeActiveSession()`

## AI Notes

- If `AI_API_URL` and `AI_API_KEY` are defined, bot will try AI for move selection.
- If AI is unavailable/fails, bot uses deterministic local strategy based on difficulty.

## Local-only Compliance

The project runs fully local with SQLite.
Only optional AI requests go outside, according to provided environment configuration.
