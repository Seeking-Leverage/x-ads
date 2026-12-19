# Harness rules

These rules apply to humans and to coding agents.

## Access

- Reach X Ads only through `bin/check`, `bin/launch`, `bin/activate`, `bin/delete`, `bin/report`, and the MCP wrapper in `src/mcp/client.ts`.
- Read and report commands use `https://ads-api.x.com/mcp?read_only=true`.
- Draft-create commands use `https://ads-api.x.com/mcp` and a per-command tool allowlist.
- `bin/launch` never activates. Activation goes through `bin/activate` after launch IDs exist in `state.json`.
- Delete only with `bin/delete`. Each delete needs two `go` confirmations. Prefer pause when a reversible stop is enough.

## Spend and drafts

- Read `clients/<slug>/limits.yaml` before every write.
- If the file or either cap is missing, refuse and send nothing to X.
- If a daily or total budget exceeds the ceiling, refuse and send nothing to X.
- Create campaigns and line items in `DRAFT` only.
- Activate only with `bin/activate`, after `bin/check` passes and `limits.yaml` is present.
- Print the tool name and sanitized payload, then wait for the human to type `go` before each write.
- Deletes need a second `go` after the first confirmation.
- Do not batch silent writes.

## Specs

- Edit `campaign.yaml`, not live entities, when you want a new test.
- Campaign `role` is `sandbox` or `scaling`.
- Every Sandbox line item isolates one variable and includes a `hypothesis` block.
- Do not hand-write UTM parameters. The harness appends them.
- Do not put tokens in YAML, logs, or chat.

## Reporting and learning

- `bin/report` is read-only.
- Keep `optimization_metric` and `success_metric` in separate columns.
- Slice reports with `--by hypothesis`, `--campaign`, `--line-item`, and `--metrics`. Default analysis is hypothesis-level.
- Log settled results with `bin/log-learning`.
- `bin/next-draft` writes a proposal only. A human reviews it, updates `campaign.yaml`, then runs `bin/check` and `bin/launch`.

## Public copy

- Keep zero secrets, zero customer PII, and zero real account ids in git.
- Run `bin/hygiene-check` before you commit.
