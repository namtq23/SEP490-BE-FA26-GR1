# AIT evaluation (spec BE-AIT §10.2)

Calls the configured live model and spends tokens on the OpenAI account of `OPENAI_API_KEY`.
Do not run it in CI or unit tests; those always use the fake client.

```
npm run ai:eval -- --suite=ait [--set=opinions,plans,ranking] [--file=...] [--limit=n] [--out=report.json] [--no-fail]
npm run ai:eval -- --suite=ait --draft-cases [--out=test/ai-eval/ait/drafts]
```

Needs `AI_ENABLED=true`, `AIT_ENABLED=true` and a valid key. Every plans/ranking case runs inside a
transaction that is rolled back, so drafts and suggestion caches are not left in the database.
The command exits nonzero unless every set meets its target **and** has a full real corpus;
`--no-fail` allows exploratory runs. `--file` needs exactly one `--set`.

## Sets

| Set | Folder | Case format | Target |
|---|---|---|---|
| opinions | `opinions/*.json` | see `opinions/examples.json` (text + trip context + expected aspect/polarity/targetRef) | aspect ≥ 85%, polarity ≥ 90%, entity ≥ 80%, wrong entity ≤ 5%; 150 real cases |
| plans | `plans/*.json` | `{ id, synthetic, tourRequestId, mode: FROM_CUSTOMER\|FROM_TEMPLATE\|COMPOSE, baseTourId?, referenceTourId, actor? }` | 0 hard errors after ≤ 2 repair rounds in ≥ 95%; Sale kept ≥ 70% of proposed services; p95 < 25 s; 10 real cases per mode (30 in all) |
| ranking | `ranking/*.json` | `{ id, synthetic, tourRequestId, chosenTourId, actor? }` | chosen tour in top 3 ≥ 75%; 20 real cases whose market has STRONG feedback for the tour |

Plans and ranking cases only hold IDs of real requests and tours in the database the command runs
against, so the JSON files contain no customer data. `referenceTourId` is the program Sale actually
sent (the `QG-…` tour of a SENT/CONFIRMED quotation). "Kept" = share of the services the draft
proposes (hotel, restaurant, attraction, vehicle route) that are also in the reference tour.
Instead of an ID, a case may give a stable code: `tourRequestCode` (request_code), `baseTourCode`,
`referenceTourCode`, `chosenTourCode` (tour code). The runner swaps codes for the IDs of the database
it runs against and stops with a clear error if a code is missing.

## Building the corpus

`--draft-cases` reads the database (no model call) and writes `drafts/plans.json` and
`drafts/ranking.json`:

- ranking: requests where Sale accepted a suggestion (`tour_request_suggestion.accepted_at`);
- plans: requests with a tour whose quotation was SENT/CONFIRMED; FROM_TEMPLATE when Sale accepted a
  suggestion, FROM_CUSTOMER when the request has a customer itinerary, else COMPOSE.

Review every drafted case (mode, reference tour, STRONG market) before moving it into `plans/` or
`ranking/`. The bundled `opinions/examples.json` are synthetic smoke cases, not quality evidence.

## Synthetic corpus (Chinese-speaking markets)

`*/synthetic-chinese-markets.json` (12 opinions in zh/en/vi, 12 plans = 4 markets × 3 modes, 4 ranking)
are hand-built, marked `synthetic: true`, and never count toward the real corpus. They let the whole
pipeline run as soon as a key is available. Plans/ranking reference the requests and markets of
`db/demo/11_seed_ait_eval.sql` (CN, HK–MO, TW, SG; run after demo seeds 07 and 10, on a test/demo
database with migrations 0057–0061). Their reference tour is the template `DEMO-AIT-A`, not a tour
Sale sent, so retention only shows how far the draft moves from the template.
