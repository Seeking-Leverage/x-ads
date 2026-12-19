# Agent instructions

Follow [HARNESS.md](HARNESS.md).

- Run `bin/check <client> --offline` before any launch proposal.
- Use `bin/launch <client> --dry-run` to show the write sequence.
- Do not activate, pause, delete, or raise budgets.
- Use `bin/report` for analysis. Do not reuse a write connection for reporting.
- After settled results, use `bin/log-learning` and `bin/next-draft`. Do not invent keep/cut rules that are listed as deferred in `docs/PLAYBOOK.md`.
