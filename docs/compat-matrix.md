# Compatibility matrix

Rows are released versions of this bundle; columns are DSH releases it was
verified against. "Verified" means `smoke-install.yml` passed on all three
operating systems with the bundle installed into a **web-template** profile,
plus the activation probe (`scripts/activation-probe.mjs`) booting that profile
in-process with `ctx.compactionBatch`, `ctx.compactionEarlyPrune`,
`ctx.commandCompactAll` and `/compact-all` live.

| Bundle version                     | DSH 0.2.2-rc.5      | Notes                                              |
| ---------------------------------- | ------------------- | -------------------------------------------------- |
| 0.0.0 (this milestone, unreleased) | pending — see below | M1 (W3 subset); `engines.dsh: >=0.2.2-rc.5 <0.3.0` |

Verified locally on 2026-12-03 on Windows against the installed DSH
0.2.2-rc.5: both install modes (`links` and re-packed tarballs) ended with
`smoke-install OK`, and the activation probe ended with `activation-probe OK`
after each install — all three services live, `/compact-all` registered,
config defaults materialized, stub rows dormant. Fill in the observed results
in the row above when the release is cut, then add the CI runs.

Add a row when a version is released; add a column when a new DSH release is
adopted in `smoke-install.yml`.

## What each column demonstrates

- **Installed and composed**: `dsh plugin add` succeeds and `--dump-config`
  contains every row from the bundle patch, including the two `disabled: true`
  stub rows.
- **Activated**: the profile boots through the harness's own `runProfile` to
  `fiber.state === 2`; `ctx.compactionBatch`, `ctx.compactionEarlyPrune` and
  `ctx.commandCompactAll` are live; `/compact-all` is registered; the rows'
  `Config` defaults are materialized; the compaction engine and pruner are
  confirmed agent-scoped (absent at root, as the web template composes them);
  the disabled stubs are not activated. This is the gate `--dump-config`
  cannot provide.
- **Resources visible**: icon, `locale/en.json`, `docs/DETAIL.md` ship in the
  package (asserted from the installed tree).
- **Behavior**: a real in-band prune and a real `/compact-all` run (V8/V9 in
  `docs/unverified.md`). Not yet part of CI for M1.

## Known gaps

- No CI run yet (the repository is scaffolded without git in this milestone);
  the matrix fills when the first push runs `smoke-install.yml`.
- Behavior-level verification (V8, V9) is unit-level only.

## Adopting a new DSH release

1. Add the version string to `matrix.dsh` in `.github/workflows/smoke-install.yml`.
2. Widen `engines.dsh` and every `@deepseek-ai/*` peer range together.
3. Re-run `docs/unverified.md` items that name a harness behavior.
4. Record the result here, then ship a `patch` release with a changeset that
   says which DSH releases are now verified.
