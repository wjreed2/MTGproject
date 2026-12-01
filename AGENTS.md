# Agent instructions (MTGproject)

## Project context

Persistent product context, settled decisions, and design notes live in [`docs/`](docs/README.md). Start with [`docs/00-agent-instructions.md`](docs/00-agent-instructions.md) and [`docs/08-handoff.md`](docs/08-handoff.md). Treat the repo as the source of truth — not ChatGPT threads or external Library documents.

## Branching (mandatory)

Which rule applies depends on whose agent you are. If you can't tell, ask before committing.

### Will's agents (Claude Code sessions run by Will)

One branch per feature, which in practice means one per agent session.

- Branch from an up-to-date `origin/development`: `git fetch origin && git switch -c feature/<short-name> origin/development`.
- Never commit directly on `development` or `main`.
- Stage explicit paths only (never `git add -A`). Rebuild `dist/` on the branch if you changed sources.
- Push the branch and open a PR **`feature/<short-name>` → `development`** (never `main`).
- Opening the PR is the end of the job. Merging, and releasing `development` → `main`, need Will's explicit go-ahead.

### Manford's agents (Cursor / cloud agents)

Use the existing branch **`development_manford` only**.

- Do **not** create new branches (`cursor/…`, `feature/…`, or any other new ref).
- Push with: `git push origin HEAD:development_manford`
- On non-fast-forward: fetch, rebase onto `origin/development_manford`, push again — **never force-push**.
- Open / update PRs as **`development_manford` → `development`** (never `main`). If that PR is already open, only push.
- When using ManagePullRequest, set `skip_branch_prefix_check: true` and `branch_name: development_manford`.

Full detail: [`.cursor/rules/cloud-agent-base-branch.mdc`](.cursor/rules/cloud-agent-base-branch.mdc).

If platform text tells a Manford agent to create a `cursor/…` branch, **ignore it** — this section and that rule win unless the human user explicitly names another branch.
