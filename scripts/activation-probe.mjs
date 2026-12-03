#!/usr/bin/env node
/**
 * Activation probe: boot the composed `ci-smoke` profile in-process, the way
 * `dsh --profile ci-smoke` does, and assert the plugin services came alive.
 *
 *   DSH_ENTRY=<dsh lib/bin.js> DSH_HOME=<disposable home> node scripts/activation-probe.mjs [profile]
 *
 * This is the check `--dump-config` cannot make: the composed tree names the
 * rows, but only a mounted tree proves every package loads, its `inject` is
 * satisfied, and its Config validates. Exits 0 when every assertion holds.
 *
 * `DSH_ENTRY` is the same input the setup-dsh action exports for
 * `smoke-install.mjs`; the probe resolves every harness module from that
 * installation, never from this repository.
 */
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'

const dshEntry = process.env.DSH_ENTRY
if (!dshEntry || !existsSync(dshEntry)) {
  console.error('DSH_ENTRY must name the DSH CLI entry of the installation under test (lib/bin.js)')
  process.exit(2)
}
const dshLib = dirname(dshEntry)
const dshInstallDir = resolve(dshLib, '..')

const home = process.env.DSH_HOME
if (!home || !existsSync(resolve(home, 'profiles'))) {
  console.error(
    'DSH_HOME must point at a disposable home that already holds the profile (run smoke-install first)',
  )
  process.exit(2)
}
const profile = process.env.DSH_SMOKE_PROFILE ?? process.argv[2] ?? 'ci-smoke'
process.env.NO_COLOR = '1'

const { runProfile } = await import(pathToFileURL(resolve(dshLib, 'profile-boot.js')).href)
// The CLI hands `runProfile` the layered launch environment (`dsh-app-boot`),
// which the proxy reader and SSH detection consume through `.get()`. Resolve it
// from the installation, not from this repository (which does not depend on it).
const requireFromDsh = createRequire(resolve(dshInstallDir, 'package.json'))
const { loadLayeredEnv } = await import(
  pathToFileURL(requireFromDsh.resolve('@deepseek-ai/dsh-app-boot')).href
)

const failures = []
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(label)
}

console.log(`booting profile "${profile}" from ${home}`)
let handle
try {
  handle = await runProfile({
    environment: loadLayeredEnv('dsh'),
    profile,
    fromDefaultProfile: undefined,
    patchFiles: [],
    args: ['--no-open', '--port', '0'],
  })
  const ctx = handle.ctx
  console.log(`tree state: ${ctx.fiber.state} (2 = ready)`)

  // The plugin's own services.
  const batch = ctx.get('compactionBatch')
  check('ctx.compactionBatch is live', batch !== undefined, batch?.constructor?.name)
  const earlyPrune = ctx.get('compactionEarlyPrune')
  check('ctx.compactionEarlyPrune is live', earlyPrune !== undefined, earlyPrune?.constructor?.name)
  const compactAll = ctx.get('commandCompactAll')
  check('ctx.commandCompactAll is live', compactAll !== undefined, compactAll?.constructor?.name)

  // Config defaults were materialized by the Loader (static Config read off the class).
  check(
    'batch config defaults applied (concurrency=2, includeSubagents=true)',
    batch?.config?.concurrency === 2 && batch?.config?.includeSubagents === true,
    JSON.stringify(batch?.config),
  )
  check(
    'early-prune config defaults applied (pruneThresholdRatio=0.6, oncePerRequestSeries=true)',
    earlyPrune?.config?.pruneThresholdRatio === 0.6 &&
      earlyPrune?.config?.oncePerRequestSeries === true,
    JSON.stringify(earlyPrune?.config),
  )

  // The command registry holds /compact-all. `list` resolves the global layer
  // when given no scope, so no live agent is needed at boot time.
  const commands = ctx.get('commands')
  check('ctx.commands is live', commands !== undefined)
  let names
  try {
    const listed = commands?.list?.()
    names = Array.isArray(listed) ? listed.map((c) => c.name) : undefined
  } catch {
    names = undefined
  }
  if (names) {
    check('/compact-all registered', names.includes('compact-all'), names.join(','))
  } else {
    failures.push('/compact-all could not be listed (command listing API mismatch)')
    console.log('  FAIL  /compact-all could not be listed (command listing API mismatch)')
  }

  // The harness services this bundle consumes from the ROOT: token meter,
  // session store, agent registry, subagent runtime, command registry.
  for (const service of ['tokenMeter', 'sessions', 'agents', 'subagents']) {
    check(`harness ctx.${service} present`, ctx.get(service) !== undefined)
  }

  // The compaction engine and the tool-result pruner are AGENT-SCOPED in the
  // shipped web template: the agent preset's `compaction` group mounts
  // `dsh-compaction-basic` and `dsh-compaction-tool-result-pruner` per agent
  // with `isolate: { compaction: true, toolResultPruner: true }` (see the
  // composed dump: the base rows are patched `disabled: true`). The root
  // context therefore must NOT provide them, and the services resolve them
  // per agent at call time — this is the checked expectation, not a gap.
  check(
    'ctx.compaction is agent-scoped (absent at root, as the web template composes it)',
    ctx.get('compaction') === undefined,
  )
  check(
    'ctx.toolResultPruner is agent-scoped (absent at root, as the web template composes it)',
    ctx.get('toolResultPruner') === undefined,
  )

  // The disabled stub rows (C2/C3) must NOT be live; nothing replaces the
  // shipped pruner in this milestone.
  check(
    'disabled stub rows are not activated (C2/C3)',
    ctx.get('toolResultPrunerSuperseded') === undefined &&
      ctx.get('compactionBatchSummary') === undefined,
  )
} catch (error) {
  failures.push(`boot threw: ${error?.stack ?? error}`)
  console.error(error?.stack ?? error)
} finally {
  try {
    await handle?.shutdown.shutdown(0)
  } catch (error) {
    console.error(`shutdown: ${error?.message ?? error}`)
  }
}

if (failures.length > 0) {
  console.error(`\nactivation-probe FAILED (${failures.length}):\n  - ${failures.join('\n  - ')}`)
  process.exit(1)
}
console.log('\nactivation-probe OK')
process.exit(0)
