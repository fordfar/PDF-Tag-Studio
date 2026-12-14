# AI Assist pilot

The optional AI-tag document workflow sends rendered page images and extracted text blocks to a configured Worker in batches of up to four pages and 96 blocks. It proposes heading levels, paragraphs, and reading order for eligible text. It can group untagged blocks into a single heading and reconsiders existing paragraph and heading tags. The app validates every batch and applies nothing until the complete document plan succeeds, then records one undoable change. Lists, tables, figures, forms, and other complex structures stay protected. Scanned pages without selectable text need OCR first.

## Test without a provider

Run `node ai-pilot/mock.mjs` from the repository root. Open the address it prints and enter the local mock access key `local-mock`. The mock echoes the app's suggested tags as single-block entries through the real request handler. It has a two-request limit, so a third valid batch exercises the limit message. Restarting the mock resets that local counter. The mock makes no AI provider calls.

## Set up a hosted test

Use a Cloudflare Workers Free account. Set `ALLOWED_ORIGINS` in `wrangler.jsonc` to the exact HTTPS origin of the pilot frontend. Generate a separate random invite code for each tester. Store them in the `PILOT_KEYS` Worker secret as a JSON object with tester labels as property names and codes as values. To revoke an invite, remove its entry and update the secret. Existing JSON arrays of codes also work.

From the `ai-pilot` directory, `npx wrangler secret put PILOT_KEYS` sets the secret and `npx wrangler deploy` deploys the Worker. Load the app with `?ai-pilot=<URL-encoded HTTPS Worker URL ending in /assist>`. The toolbar shows **AI-tag document** only when that endpoint is configured. The app remembers a verified invite code for the current tab, including reloads. Each document requires confirmation before sending. Use **Change invite code** in the confirmation dialog to clear the saved code.

By default, the Worker reserves requests atomically and allows 30 shared requests and 5 per tester per UTC day. A document uses one request per batch. For a private deployment on a verified Workers Free account, set `PILOT_QUOTA_MODE` to `provider` to use Cloudflare's 10,000-Neuron daily allowance as the usage limit. The pilot still requires an access key and an allowed origin.

## Share a pilot link

Run `node ai-pilot/build-public.mjs <new-directory>` from the repository root. Point the Worker's `assets.directory` at that directory and set `assets.run_worker_first` to `["/assist"]`. Set `PILOT_PUBLIC_ORIGIN` to the Worker's exact HTTPS origin. Store a random string as the `PILOT_IP_HASH_KEY` Worker secret.

The site asks for confirmation before sending a document. Same-origin requests use a daily allowance of 30 batches per IP address, configurable through `PILOT_IP_DAILY_LIMIT`. The counters use a keyed hash of Cloudflare's client IP and reset at midnight UTC. Cloudflare's Workers AI allowance also applies to these requests.

## Deploy from GitHub main

In Cloudflare Workers Builds, connect the existing `pdf-tag-studio-ai-pilot` Worker to the GitHub repository. Set the production branch to `main` and turn off builds for other branches. Use these settings for the build:

| Setting | Value |
| --- | --- |
| Root directory | `ai-pilot` |
| Build command | `node build-public.mjs dist` |
| Deploy command | `npx --yes wrangler@4 deploy --config wrangler.production.jsonc` |

The production configuration keeps the Worker's Cloudflare runtime variables and secrets, including the public origin and daily IP limit. Keep those settings in Cloudflare. The repository configuration supplies the app assets and Worker bindings.
