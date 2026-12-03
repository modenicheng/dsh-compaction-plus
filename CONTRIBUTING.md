# Contributing

Read `docs/PLUGIN-SPLIT.md` (package cards C1–C5, B2) and
`docs/PROJECT-PLAN.md` (milestones, manifest rules) before a change that
touches behavior; they carry the package and seam decisions the code cites.

## Setup

```sh
pnpm install
pnpm run check        # lint, format, typecheck, build, unit coverage, pack-check
```

Node 24 and pnpm 10 are required.

## What a pull request needs

1. **A changeset** if a user can observe the change (`.changeset/README.md` says
   which bump and what to write).
2. **A test** for new logic. Pure functions get a `src/*.spec.ts`; anything that
   needs the harness should be marked `*.itest.ts` and documented in
   `docs/unverified.md` until it runs in CI.
3. **A comment on every harness assumption.** If the code depends on a harness
   behavior this repository has not proven, cite the `docs/unverified.md` id.
4. **`pnpm changeset` names the behavior, not the diff** — the summary becomes
   the CHANGELOG entry users read.

## Package rules (enforced by `scripts/pack-check.mjs`)

- `@deepseek-ai/*` appears in `peerDependencies` (plus a `devDependencies`
  copy for local type-checking) and **never** in `dependencies`: a second copy
  of Cordis or of a harness service in the profile produces two class
  identities.
- Sibling packages use `workspace:*`; pnpm rewrites it at publish time.
- `engines.dsh` and `engines.node` are required on every package.
- Optional harness services are read with `ctx.get('<name>')` at the use site,
  never with an unconditional `inject`, so the package stays loadable in a
  profile that lacks them.

## Commits

Conventional Commits (`type(scope): summary`), English. One concern per commit.

## Review

At least one review. Changes to the prune band (`src/policy.ts`), the batch
enumeration (`src/plan.ts`), or anything that rewrites a session surface need
a second reviewer: they decide what gets removed from users' model-visible
context.
