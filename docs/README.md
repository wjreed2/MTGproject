# Project documentation

This directory is the **persistent source of truth** for MTG Archive product context, settled decisions, and working design notes. Agents and humans should treat these files as authoritative — not ChatGPT threads or external Library documents.

## Start here

| File | Purpose |
|------|---------|
| [00-agent-instructions.md](./00-agent-instructions.md) | Rules for agents updating and using this directory |
| [08-handoff.md](./08-handoff.md) | Current state summary and recommended next investigation |

## Core context

| File | Purpose |
|------|---------|
| [01-project-context.md](./01-project-context.md) | Identity, philosophy, terminology |
| [02-wizard.md](./02-wizard.md) | Plan wizard structure, catalogs, Plan envelope |
| [03-algorithms.md](./03-algorithms.md) | Adds scoring, cast-turn math, protection, slider |
| [04-architecture.md](./04-architecture.md) | Key files, plan schema, data sources |
| [05-decisions.md](./05-decisions.md) | Settled decisions — do not reopen without explicit ask |
| [06-backlog.md](./06-backlog.md) | Tracked work items and status |
| [07-open-questions.md](./07-open-questions.md) | Unresolved design questions |
| [09-reference.md](./09-reference.md) | Constants, verification checklist |

## Hybrid suggestions & next design layer

| File | Purpose |
|------|---------|
| [10-hybrid-suggestions.md](./10-hybrid-suggestions.md) | Classic / Hybrid / Semantic as implemented; what the merge does not do yet |
| [11-interaction.md](./11-interaction.md) | Context-dependent interaction quantity/quality (design) |
| [12-coverage.md](./12-coverage.md) | Shared-capacity coverage units (proposed) |
| [13-deck-fit.md](./13-deck-fit.md) | Deck Context / Need / Fit and counterfactual replacement (design) |
| [14-foundation-model.md](./14-foundation-model.md) | Locked capability-based Foundation (2026-08-21/22); not yet scoring |
| [15-foundation-interview.md](./15-foundation-interview.md) | Round 2 interview — **locked** 2026-08-22 |
| [16-foundation-interview-r3-r5.md](./16-foundation-interview-r3-r5.md) | Rounds 3–5 — **locked** 2026-08-22/23 (need-setting, mechanisms, Hybrid v2). Interview complete. |
| [17-foundation-implementation-plan.md](./17-foundation-implementation-plan.md) | Phased architecture-first implementation plan + connection map |
| [18-foundation-evaluation-lab.md](./18-foundation-evaluation-lab.md) | Dev/calibration Evaluation Lab (fixtures, CLI, ratings, regression) |
| [20-foundation-calibration-infra.md](./20-foundation-calibration-infra.md) | CardIR in mechanism detection + Lab experimental config isolation |
| [21-deck-themes.md](./21-deck-themes.md) | **DECIDED v1 shape:** own Themes panel; Grimoire idea, our UI; band numbers still tunable |
| [22-deck-architecture.md](./22-deck-architecture.md) | By Architecture deck-list view (visualization; not Hybrid scoring) |
| [23-semantics-holes.md](./23-semantics-holes.md) | Gaps where Scryfall otags already split a role but CardIR does not |
| [24-gameplan-model.md](./24-gameplan-model.md) | **IMPLEMENTED v1:** engine2 plan-first suggestions — engine + direction, fuel/output from the engine, anti-plan, riders, bottleneck, readout; fixtures + invariants in `engine2/fixtures/gameplan/` |
| [25-card-quality.md](./25-card-quality.md) | **IMPLEMENTED v1:** card quality within a job (roleStrength) — effective cost, breadth, hardness, tempo; weakest-in-class cuts, upgrade-over adds; 26 orderings in `npm test` |
| [26-deck-compare.md](./26-deck-compare.md) | **IMPLEMENTED v1:** compare the physical deck with the digital deck using the existing scanner (scanner untouched); report + clean-up actions |
| [27-goldfish-sim.md](./27-goldfish-sim.md) | **v1 kernel, headless:** goldfish simulator that plays a deck from CardIR and reports turns to win; what it models, what it skips, how to review it |
| [29-playtest-live-driver.md](./29-playtest-live-driver.md) | **v1, terminal + tests:** live-play driver for the playtest pod — a human plays one seat against three sim AI seats; ops / prompts / inward events, adapter interface, the CLI, known gaps |
| [30-playtest-vs-ai.md](./30-playtest-vs-ai.md) | **v1, off unless configured:** Playtest vs AI — a deck against three engine-driven AI players on the tabletop app; the endpoint, the tabletop adapter, pacing, what the person is asked and when, env vars on both sides, running locally, removing it, known gaps |
| [31-playtest-table.md](./31-playtest-table.md) | **Proof of concept:** Playtest Table — the same engine game at a table the Archive draws itself (no physics, no tabletop app); mats with lands at the back, combat by moving cards, the event log and stream, files, running it, known gaps |

## Related in-repo docs

| File | Purpose |
|------|---------|
| [../deploy/vm/README.md](../deploy/vm/README.md) | **Production since 2026-11-02:** the tensorcrafted.com VM — request path, auto-deploy from `main`, backups, ops dashboard, rebuild steps |
| [deployment-runbook.md](./deployment-runbook.md) | Changelog and semantics ingest secrets; the Railway steps in it are historical |
| [engine2-plan.md](./engine2-plan.md) | Engine2 semantics-first implementation plan |
| [engine2-ir-spec.md](./engine2-ir-spec.md) | Engine2 IR operational semantics |
| [../Ready Prompts/cuts-adds-ready-prompts.md](../Ready%20Prompts/cuts-adds-ready-prompts.md) | Agent implementation prompt queue |
| [../Ready Prompts/suggested-adds-improvement-plan.md](../Ready%20Prompts/suggested-adds-improvement-plan.md) | Suggested Adds v2 detailed design |
| [../Ready Prompts/commander-plan-notes.md](../Ready%20Prompts/commander-plan-notes.md) | Commander plan interview locks (CP-Q) |

## Updating

When a substantive decision is made, update the appropriate topic file and keep [05-decisions.md](./05-decisions.md), [06-backlog.md](./06-backlog.md), and [07-open-questions.md](./07-open-questions.md) consistent. See [00-agent-instructions.md](./00-agent-instructions.md).
