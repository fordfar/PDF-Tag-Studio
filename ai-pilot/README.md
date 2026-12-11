# AI Assist pilot

The optional pilot sends one rendered page image and a list of extracted text blocks to a configured Worker. It proposes heading levels, paragraphs, and reading order for eligible text. It can group multiple untagged blocks into a single heading. Existing text tags keep their block boundaries. The request includes reading direction and, when available, the level of the preceding heading. PDF Tag Studio validates the plan and applies it in one undoable change. Existing groups, tables, figures, and tags with children stay outside the editable blocks. The ordinary Auto-tag workflow remains available.

## Test without a provider

Run `node ai-pilot/mock.mjs` from the repository root. Open the address it prints and enter the local mock access key `local-mock`. The mock echoes the app's suggested tags as single-block entries through the real request handler. It has a two-request limit, so a third valid request exercises the limit message. Restarting the mock resets that local counter. The mock makes no AI provider calls.

## Set up a hosted test

Use a Cloudflare Workers Free account. Set `ALLOWED_ORIGINS` in `wrangler.jsonc` to the exact HTTPS origin of the pilot frontend. Generate a separate random access key for each tester and set `PILOT_KEYS` as a Worker secret containing a JSON array of those keys.

From the `ai-pilot` directory, `npx wrangler secret put PILOT_KEYS` sets the secret and `npx wrangler deploy` deploys the Worker. Load the app with `?ai-pilot=<URL-encoded HTTPS Worker URL ending in /assist>`. The toolbar shows AI Assist only when that endpoint is configured. The confirmation dialog shows the destination before sending.

The Worker reserves requests atomically and counts them against both the shared and per-key daily limits. Defaults are 30 shared and 5 per tester per UTC day. These are request caps. Cloudflare meters the underlying model separately. Use the Free plan's own cap for a hosted trial without paid overages.
