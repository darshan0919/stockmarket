# Unified Code + Workflow Knowledge Graph

Zero-LLM deterministic knowledge graph for the `stockmarket` monorepo (`scripts/knowledge-graph.js`), built to minimize agent token consumption across both **code exploration** and **workflow orchestration**.

## What It Indexes

1. **Code Graph**: Every JS/JSX/TS/TSX/MJS/CJS file, top-level function/class line ranges (`startLine-endLine`), and `IMPORTS` edges (reusing `scripts/reachability-graph.js`).
2. **Workflow Graph**:
   - `package.json` facade scripts (`script:<name>` -> `TARGETS_FILE`) across root and all workspaces
   - `skills/**/SKILL.md` + `skills/registry.json` (`skill:<name>` -> `INVOKES_SCRIPT`, `TARGETS_FILE`, `DOCUMENTS`)
   - `jobs/Scheduled/*/SKILL.md` (`job:<name>` -> `INVOKES_SCRIPT`, `USES_SKILL`)
   - `data/` collections via `packages/jobs-runtime/lib/db.js` (`READS_OR_WRITES_DATA`)
   - `docs/*.md` headers & documented scripts (`DOCUMENTS`)
3. **Subsystems & God Nodes**: Groups nodes by workspace/domain and ranks architectural hubs by degree.

## Persistence

Stored via `packages/jobs-runtime/lib/db.js` (`db.cachePath('knowledge-graph/...')`) under:

- `data/cache/knowledge-graph/graph.json` — full queryable graph
- `data/cache/knowledge-graph/GRAPH_REPORT.md` — compact architectural summary

## CLI Commands (Workspace Facade)

- `yarn kg:build` — rebuild the graph (0 LLM tokens)
- `yarn kg:query "<term>" [--json]` — compact neighborhood + symbol line ranges
- `yarn kg:impact "<target>" [--json]` — 3-hop reverse blast radius
- `yarn kg:workflow "<name>" [--json]` — 2-hop end-to-end workflow trace
- `yarn kg:report` — print `GRAPH_REPORT.md`
