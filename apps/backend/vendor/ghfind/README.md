# GHFind collection and scoring sources

These files use the included [AGPL license](./LICENSE). The GitHub collector comes from the last public server tree used here, [FindAny/ghfind at `a9ce22e`](https://github.com/FindAny/ghfind/tree/a9ce22e1bdc0a15815eba95eaa1126d56b5530c6/src/lib). The deterministic scoring and evidence derivation come from [GHFind `v1.0.7`](https://github.com/FindAny/ghfind/tree/v1.0.7/scoring).

Local edits resolve Node.js imports, retain the pure cursor helpers, distinguish GitHub credential and provider errors, and report incomplete coverage if contribution totals or the closed-PR breakdown cannot be collected.

The daily refresh runs the legacy collector in full mode. It uses the public scoring formula and the legacy collector's defined sampling rules. GHFind's current production collector lives in its private server repository.
