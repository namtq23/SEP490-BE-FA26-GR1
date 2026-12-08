# AIT evaluation

Manual command: `npm run ai:eval -- --suite=ait --out=ait-report.json`.
This calls the configured live model and spends tokens. Do not run it in CI/unit tests.

The bundled 3-language examples are **synthetic smoke cases**, not real feedback or quality evidence.
The command exits nonzero while fewer than 150 real labeled opinions exist, even if examples pass.
`--no-fail` allows exploratory runs. `--file=...` supplies a JSON array in the examples format.

Outstanding corpus: 150 redacted real opinions, 30 plans with Sale-approved reference itineraries,
and 20 requests with real chosen tours. Plan/ranking evaluation is not yet implemented; the report
does not claim those targets have passed. COMPOSE cases belong to stage 2.
