# automated-x-ads-toolkit

A public CLI and git-backed agent harness for X Ads. Campaign intent lives in YAML. Writes go through a wrapper that creates `DRAFT` entities, then activates them with `bin/activate`. Reporting uses the read-only MCP endpoint. Learnings stay in git so the next draft starts from settled results.

## Why this harness instead of raw X Ads MCP

Connecting an agent straight to `https://ads-api.x.com/mcp` is fast and stateless. The hosted server already creates campaigns and line items in `DRAFT`, and `?read_only=true` can hide write tools. Those server defaults still leave spend ceilings, confirmation, spec review, and learning history to the chat session.

| Concern | Raw X Ads MCP | This harness |
| --- | --- | --- |
| Spend ceilings | Token and account limits only | `limits.yaml` is enforced in code before any write is sent |
| Create status | Server creates `DRAFT` | Wrapper refuses any create that is not `DRAFT` |
| Activation | `activate_campaign` / `activate_line_item` are callable | Allowed only through `bin/activate`, after check, ceilings, and `go` |
| Deletes | Delete tools are callable | Allowed only through `bin/delete`, after two `go` confirmations |
| Analysis isolation | Easy to reuse a write-capable connection | `bin/report` talks only to `?read_only=true` and slices by hypothesis, line item, campaign, or placement |
| Confirmation | Depends on the client | Each write prints a sanitized payload and waits for `go`. Deletes wait for a second `go` |
| Specs | Live in chat history | Versioned `campaign.yaml` under git |
| Resume | Easy to duplicate creates | `state.json` records returned IDs |
| Preflight | Agent judgment | `bin/check` applies verified X rules and harness guardrails |
| Learning | Stateless chat | `learnings.yaml` plus `bin/next-draft` |

## Compounding loop

```mermaid
flowchart LR
  spec[campaign.yaml] --> check[bin/check]
  check --> launch[bin/launch DRAFT]
  launch --> activate[bin/activate]
  activate --> report[bin/report read_only plus CSV business metrics]
  report --> learn[learnings.yaml]
  learn --> next[bin/next-draft]
  next --> spec
```

## Quickstart

1. Clone the repo and install dependencies.

```bash
git clone <this-repo-url> automated-x-ads-toolkit
cd automated-x-ads-toolkit
npm install
```

2. Copy the placeholder client and fill in tokens.

```bash
cp -R clients/acme-corp clients/my-brand
cp clients/my-brand/.env.example clients/my-brand/.env
```

Edit `clients/my-brand/.env` with `X_ADS_ACCESS_TOKEN`, optional `X_ADS_READ_ONLY_TOKEN`, and `X_ADS_ACCOUNT_ID`. Keep real client folders in a private working copy.

3. Validate the sample campaign without contacting X.

```bash
bin/check acme-corp --offline
```

4. Print the draft-create sequence, then launch drafts when you are ready.

```bash
bin/launch acme-corp --dry-run
bin/launch acme-corp
```

Each live write waits for you to type `go`. Campaigns and line items stay in `DRAFT` until you run `bin/activate`.

```bash
bin/activate acme-corp --dry-run
bin/activate acme-corp
```

A delete is a separate command. Preview it, then confirm twice with `go`.

```bash
bin/delete acme-corp --tool delete_card --card-id card_123 --dry-run
bin/delete acme-corp --tool delete_card --card-id card_123
```

5. Import business metrics, report, and log the result.

```bash
bin/import-metrics acme-corp --csv clients/acme-corp/business-metrics/sample-metrics.csv
bin/report acme-corp --from 2026-11-01 --to 2026-11-14 --fixture tests/fixtures/x-report.json
bin/report acme-corp --from 2026-11-01 --to 2026-11-14 --fixture tests/fixtures/x-report.json --by line_item --line-item li-interest-devtools --metrics paid_conversions,revenue
bin/log-learning acme-corp --hypothesis-id h-interest-devtools --from 2026-11-01 --to 2026-11-14 --settled-status settled --role sandbox --variable-tested targeting --targeting-type developer-tools --outcome proven --optimization-result "link clicks compared" --business-result "qualified leads beat control" --takeaway "keep this targeting" --next-step "test a new creative angle"
bin/next-draft acme-corp
```

## Token setup

V1 reads OAuth 2.0 user tokens from `clients/<slug>/.env`. It does not run an interactive callback server.

Required scopes for draft creates: `ads.read`, `ads.write`, `offline.access`. Add `media` only if you upload assets. Prefer a separate `ads.read` + `offline.access` token in `X_ADS_READ_ONLY_TOKEN` for `bin/report`.

Create or reuse an X app attached to an Ads Project, then complete the OAuth 2.0 PKCE flow documented by X for the Ads MCP. Store only the resulting tokens in `.env`.

## Commands

| Command | What it does |
| --- | --- |
| `bin/check <client> [--offline]` | Preflight. Creates nothing. |
| `bin/launch <client> [--dry-run]` | Runs check, then creates missing `DRAFT` entities. |
| `bin/activate <client> [--dry-run]` | Runs check, then activates launched line items and campaigns. |
| `bin/delete <client> --tool <delete_tool> [--dry-run]` | Deletes one object after two `go` confirmations. |
| `bin/import-metrics <client> --csv <path>` | Normalizes a local CSV and drops PII columns. |
| `bin/report <client> --from --to [--by] [--campaign] [--line-item] [--metrics]` | Read-only X metrics joined to business outcomes, sliced by hypothesis by default. |
| `bin/log-learning <client> ...` | Appends a schema-valid row to `learnings.yaml`. |
| `bin/next-draft <client>` | Writes `campaign.next.yaml` from proven and disproven learnings. |
| `bin/hygiene-check` | Fails on secrets, PII, `.env`, logs, or role `winners`. |

## Safety rules

Read [HARNESS.md](HARNESS.md) before you point an agent at this repo. Verified X Ads rules live in [docs/PLAYBOOK.md](docs/PLAYBOOK.md). Unverified heuristics stay in the Deferred Until Live Data section and are not encoded in the CLI.

## Development

```bash
npm test
bin/hygiene-check
bin/check acme-corp --offline
```

Install the pre-commit hook with `git config core.hooksPath .githooks` in your own clone if you want local hygiene checks. This README does not change git config for you.

## License

MIT. See [LICENSE](LICENSE).
