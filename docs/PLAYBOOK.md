# X Ads playbook

Verified rules only. Sources are official X Ads API and X Ads MCP documentation. This file is a public reference for the harness checks.

## Hierarchy

- An ads account contains funding instruments, campaigns, line items (ad groups), targeting criteria, and creatives.
- Campaigns hold schedule and budget.
- Line items hold objective, placements, bids, targeting, and creatives.
- All line items in one campaign must share the same objective and product type.

## Drafts and status

- X Ads MCP creates campaigns and line items in `DRAFT`. Drafts do not spend.
- List calls need `with_draft=true` to show drafts.
- Activation uses `activate_campaign` and `activate_line_item`. This harness calls those tools only through `bin/activate`, after drafts exist in `state.json`.
- Deletes use tools such as `delete_ads_object`, `delete_promoted_post`, and `delete_card`. This harness calls those tools only through `bin/delete`, and only after two `go` confirmations.
- `entity_status` values include `DRAFT`, `PAUSED`, and `ACTIVE`.

## Budgets

- Currency amounts in the Ads API are micro units. For USD, `$5.50` is `5500000`.
- A line item total budget cannot exceed the parent campaign total budget.
- A line item bid should not exceed the parent campaign daily or total budget.
- Setting line item budgets above the campaign budget can leave the campaign paused and unservable.
- This harness also refuses any daily or total budget above `limits.yaml`.

## Placements

Valid placement values include `ALL_ON_TWITTER`, `PUBLISHER_NETWORK`, `TWITTER_PROFILE`, `TWITTER_SEARCH`, `TWITTER_TIMELINE`, `SPOTLIGHT`, and `TREND`.

Official objective combinations for on-X placements:

| Objective | ALL_ON_TWITTER | TWITTER_PROFILE | TWITTER_SEARCH | TWITTER_TIMELINE |
| --- | --- | --- | --- | --- |
| APP_ENGAGEMENTS | yes | yes | yes | yes |
| APP_INSTALLS | yes | yes | yes | yes |
| REACH | yes | yes | yes | yes |
| FOLLOWERS | yes | yes | yes | yes |
| ENGAGEMENTS | yes | yes | yes | yes |
| VIDEO_VIEWS | yes | yes | yes | yes |
| PREROLL_VIEWS | yes | yes | yes | yes |
| WEBSITE_CLICKS | yes | yes | yes | yes |

- `TWITTER_PROFILE` cannot be the only placement.
- `TWITTER_SEARCH` requires keyword targeting.
- `REACH` must include `TWITTER_TIMELINE` or `ALL_ON_TWITTER`.
- `PUBLISHER_NETWORK` is the X Audience Platform. It requires `advertiser_domain` and IAB categories. This harness also requires `allow_publisher_network: true`.
- Live placement options come from `list_line_item_placements`. Offline checks use the cached matrix in `src/check/placements.ts`.

## Targeting

- If a line item has no targeting criteria, X serves worldwide.
- Keyword types include broad, phrase, exact, and negative forms.
- You cannot target a custom audience and its lookalike on the same line item.
- You cannot exclude lookalike custom audiences.
- A custom audience is targetable only after it matches at least 100 users active in the past 90 days.

## Conversion tracking

- `twclid` is the X click id on the destination URL.
- Conversion API matching can use `twclid`, hashed email, or hashed phone. This harness never stores those identifiers.
- Destination URLs should resolve without redirects so `twclid` is not stripped.
- Line item goal `WEBSITE_CONVERSIONS` requires `primary_web_event_tag`.
- `SITE_VISITS` is available with the `WEBSITE_CLICKS` objective.

## Creatives

- Promoted-only posts use `nullcast=true` and do not appear on the public timeline. That choice cannot be changed after publish.
- Website cards support image ratios 1:1 and 1.91:1. Official card images are 3 MB or less and at least 800px wide.
- The harness also accepts the additional ratios listed in `bin/check` for non-card post images: 16:9, 9:16, 4:5, and 2:3.
- Post text is limited by X character counting. This harness treats each URL as 23 characters and rejects copy over 280.

## Analytics

- Request placements separately: `ALL_ON_TWITTER`, `SPOTLIGHT`, and `TREND`. Query `PUBLISHER_NETWORK` only when that placement is enabled.
- Analytics end times are exclusive.
- Link clicks are `url_clicks`. Site visits and landing page views are conversion metrics and should be read beside link clicks.
- Sandbox analysis is hypothesis-level: join X delivery to imported business rows by campaign id, line item id, and UTM fields. Keep `optimization_metric` and `success_metric` in separate columns.
- Metrics are finalized after 24 hours, except spend.
- Spend is generally final within 3 days.
- Billing data can still change for up to 14 days, including spam filtering.
- iOS opt-out conversions are not available at ad level.

## MCP endpoints

- Write-capable: `https://ads-api.x.com/mcp`
- Read-only: `https://ads-api.x.com/mcp?read_only=true`
- Read-only mode returns GET-backed tools only. POST lookup tools such as `estimate_audience` are excluded.
- OAuth scopes: `ads.read`, `ads.write`, `media`, `offline.access`.

## Deferred Until Live Data

The following are intentionally absent from code and from pass/fail rules. Do not add them until this account has settled live data and a human writes the rule down:

- Keep/cut spend multiples of target CPA
- Fatigue thresholds and refresh triggers
- Budget scaling step sizes
- Hardcoded lag exclusion cutoffs for automated decisions
- CBO support via MCP assumptions
- Automated Sandbox-to-Scaling promotion or budget split ratios
- Cross-network benchmarks such as CPM, CTR, CPA, hook rate, frequency, or learning-phase event counts
