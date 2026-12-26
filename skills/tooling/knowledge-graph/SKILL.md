---
name: knowledge-graph
description: Query the repo's zero-LLM Code + Workflow Knowledge Graph (`yarn kg:query`, `yarn kg:impact`, `yarn kg:workflow`, `yarn kg:build`, `yarn kg:report`) before grepping or reading multiple raw files, drastically reducing token consumption across both engineering and workflow orchestration.
---

# Knowledge Graph (Graph-First Exploration)

Use the unified Code + Workflow Knowledge Graph to navigate code, skills, scheduled jobs, `package.json` scripts, `data/` collections, and `docs/` in **one compact query (<400 tokens)** instead of multi-file `grep` + `read_file` sweeps.

## Commands (Workspace Facade)

| Command                             | Purpose                                                                                     | When to use                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `yarn kg:query "<term>"`            | Find matching files/symbols/skills/jobs with line ranges (`Lstart-Lend`), callers, and deps | Before grepping or opening multiple files           |
| `yarn kg:impact "<target>"`         | 3-hop reverse blast radius across jobs, skills, `yarn` scripts, files, and docs             | Before modifying shared libs, clients, or `db.js`   |
| `yarn kg:workflow "<skill-or-job>"` | Trace end-to-end pipeline (`Job <-> Skill <-> yarn script <-> Code <-> Data <-> Docs`)      | Before debugging or extending any skill/job         |
| `yarn kg:report`                    | Print subsystem communities and top "God Nodes" (architectural hubs)                        | Onboarding or architecture overview                 |
| `yarn kg:build`                     | Rebuild `data/cache/knowledge-graph/graph.json` & `GRAPH_REPORT.md` (0 LLM tokens)          | After adding/moving files, skills, jobs, or scripts |

Add `--json` to `kg:query`, `kg:impact`, or `kg:workflow` for structured JSON output.

## Token-Saving Workflow Protocol

1. **Graph first, raw files second**: Run `yarn kg:query` or `yarn kg:workflow` first, then `read_file` **only** the exact `StartLine-EndLine` range returned.
2. **Impact before edit**: Run `yarn kg:impact` before changing shared utilities (`packages/jobs-runtime/lib/`, `stock-api/src/`).
3. **Zero-LLM build**: `yarn kg:build` is 100% deterministic (reuses `scripts/reachability-graph.js` and persists via `packages/jobs-runtime/lib/db.js`).
