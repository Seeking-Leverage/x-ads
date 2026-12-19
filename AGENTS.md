# Agent instructions

Follow [HARNESS.md](HARNESS.md).

- Run `bin/check <client> --offline` before any launch proposal.
- Use `bin/launch <client> --dry-run` to show the write sequence.
- Use `bin/activate <client> --dry-run` to show the activation sequence.
- Use `bin/delete <client> --tool <delete_tool> --dry-run` to show a delete.
- Launch stays `DRAFT`-only. Activate only with `bin/activate <client>` after launch IDs exist.
- Delete only with `bin/delete`. Each delete needs two `go` confirmations.
- Do not pause or raise budgets.
- Use `bin/report` for analysis. Default to `--by hypothesis`. Do not reuse a write connection for reporting.
- After settled results, use `bin/log-learning` and `bin/next-draft`. Do not invent keep/cut rules that are listed as deferred in `docs/PLAYBOOK.md`.
