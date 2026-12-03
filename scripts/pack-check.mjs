#!/usr/bin/env node
/**
 * Package-content assertions for every publishable package in the workspace.
 *
 *   node scripts/pack-check.mjs           check the source directories as they
 *                                         will be published (`--require-build`
 *                                         is off, so unbuilt lib/ is tolerated)
 *   node scripts/pack-check.mjs --require-build
 *                                         additionally require built entries —
 *                                         used after `pnpm build` in CI
 *   node scripts/pack-check.mjs --pack    run `pnpm pack` per package into
 *                                         .pack-check/, unpack, and assert the
 *                                         tarballs instead of the directories
 *
 * Rules encoded here are the two hard rules from the plan (PLAN §4):
 *
 *  R1  `@deepseek-ai/*` may appear only under peerDependencies (and
 *      devDependencies, for local type-checking). Any of them in `dependencies`
 *      makes pnpm install a second copy of Cordis or a harness service into the
 *      profile, which silently produces two class identities.
 *  R2  The tarball must contain everything needed at runtime: `lib/`, the bundle
 *      patch, locale JSON, the icon, and (for bundles) docs/DETAIL*.md.
 *  R3  Sibling specs are version-checked in the form each artifact is supposed
 *      to carry: source directories keep `workspace:*` (pnpm rewrites them only
 *      when packing), while packed tarballs must carry the sibling's exact
 *      version — the rewrite is the publish shape a registry install resolves.
 *
 * Adapted from the sibling template: `pnpm` is spawned through its JavaScript
 * entry (or `pnpm.cmd` with a shell on Windows, the same wrapper
 * smoke-install.mjs uses), and the tarball-mode R3 rule asserts the rewrite
 * instead of contradicting it.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = new Set(process.argv.slice(2))
const requireBuild = args.has('--require-build')
const packMode = args.has('--pack')
const packDir = join(repoRoot, '.pack-check')

// Run pnpm through its JavaScript entry when the caller exposes it (`pnpm run`
// sets `npm_execpath`), else through the shim with a shell on Windows:
// execFileSync refuses to spawn a `.cmd` without one (see smoke-install.mjs
// for the same wrapper). The arguments here are repository paths this script
// built itself, so the shell adds no injection surface.
const PNPM_SHELL = process.platform === 'win32'
function pnpm(argv, options) {
  const entry = process.env.npm_execpath
  if (entry && existsSync(entry)) {
    return execFileSync(process.execPath, [entry, ...argv], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      ...options,
    })
  }
  return execFileSync(PNPM_SHELL ? 'pnpm.cmd' : 'pnpm', argv, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...(PNPM_SHELL ? { ...options, shell: true } : options),
  })
}

const DSCOPE = '@deepseek-ai/'
const failures = []
const warnings = []

function fail(label, message) {
  failures.push(`${label}: ${message}`)
}
function warn(label, message) {
  warnings.push(`${label}: ${message}`)
}

function packageDirs() {
  const packagesRoot = join(repoRoot, 'packages')
  // A bundle is a directory without src/: it ships a patch and assets only.
  return readdirSync(packagesRoot)
    .map((name) => join(packagesRoot, name))
    .filter((dir) => statSync(dir).isDirectory() && existsSync(join(dir, 'package.json')))
    .sort()
}

function listFiles(dir, prefix = '') {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) out.push(...listFiles(join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out
}

function checkManifest(label, manifest, siblingVersions) {
  const deps = manifest.dependencies ?? {}
  for (const name of Object.keys(deps)) {
    if (name.startsWith(DSCOPE)) {
      fail(label, `${name} must be a peerDependency (R1), not a dependency`)
    }
  }
  const peers = manifest.peerDependencies ?? {}
  const devDeps = manifest.devDependencies ?? {}
  for (const name of Object.keys(peers)) {
    if (!name.startsWith(DSCOPE) && name !== '@deepseek-ai/cordis') continue
    if (devDeps[name] === undefined) {
      warn(
        label,
        `peer ${name} has no devDependency copy — local type-checking and tests will not resolve it`,
      )
    }
  }
  if (manifest.publishConfig?.access !== 'public') {
    fail(label, 'publishConfig.access must be "public"')
  }
  if (manifest.repository?.url === undefined) fail(label, 'repository.url is missing')
  if (manifest.license !== 'MIT') fail(label, 'license must be MIT')
  if (manifest.engines?.dsh === undefined) {
    fail(label, 'engines.dsh is missing; installation checks it before anything else')
  }
  if (manifest.engines?.node === undefined) fail(label, 'engines.node is missing')
  for (const [name, spec] of Object.entries({ ...deps, ...peers })) {
    if (!name.startsWith('@modenicheng/')) continue
    if (siblingVersions === undefined) {
      // Source directory: pnpm has not rewritten anything yet.
      if (!String(spec).startsWith('workspace:')) {
        fail(label, `sibling ${name} must use workspace:* until publish (R3), found ${spec}`)
      }
    } else {
      // Packed tarball: `pnpm pack` has already rewritten `workspace:*` to the
      // sibling's exact version — that rewrite is the publish shape, so assert
      // it instead of the pre-publish spec.
      const expected = siblingVersions.get(name)
      if (expected === undefined || String(spec) !== expected) {
        fail(
          label,
          `sibling ${name} must carry the sibling's exact version in the tarball (R3, ` +
            `pnpm pack rewrote workspace:*), found ${spec}, expected ${expected ?? 'unknown sibling'}`,
        )
      }
    }
  }
  if (Array.isArray(manifest.files)) {
    for (const pattern of ['lib', 'locale/*.json']) {
      if (
        manifest.dsh?.bundle !== undefined &&
        !manifest.files.some((file) => file.startsWith(pattern))
      ) {
        warn(label, `files[] does not list ${pattern}; check the packed tarball by hand`)
      }
    }
  }
}

/** Files the manifest promises are present once the package is packed. */
function checkBundleFiles(label, dir, files) {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  if (manifest.dsh?.bundle === undefined) return
  const required = ['cordis.patch.yml', 'icon.svg', 'locale/en.json', 'docs/DETAIL.md']
  for (const file of required) {
    if (!files.includes(file)) fail(label, `bundle is missing ${file} (R2)`)
  }
  const hasZhDetail = files.includes('docs/DETAIL.zh.md')
  if (!hasZhDetail)
    warn(label, 'bundle has no docs/DETAIL.zh.md; the zh locale meta.detail will 404')
}

function checkBuildFiles(label, dir, files) {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const needsLib = requireBuild || files.some((file) => file.startsWith('lib/'))
  if (!needsLib) return
  const main = typeof manifest.main === 'string' ? manifest.main.replace(/^\.\//, '') : undefined
  if (main !== undefined && !files.includes(main))
    fail(label, `built entry ${main} is missing (run pnpm build)`)
  if (main === undefined) fail(label, 'package.json main is missing')
  if (manifest.dsh?.client !== undefined && !files.includes('lib/client.js')) {
    fail(label, 'client package is missing lib/client.js (run pnpm build)')
  }
}

function checkDirectory(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const label = manifest.name ?? dir
  checkManifest(label, manifest)
  const files = listFiles(dir).filter(
    (file) =>
      !file.startsWith('node_modules/') &&
      !file.startsWith('src/') &&
      !file.endsWith('.tsbuildinfo'),
  )
  checkBundleFiles(label, dir, files)
  checkBuildFiles(label, dir, files)
  return label
}

/** name → version of every workspace package, for the tarball-mode R3 rule. */
function siblingVersions() {
  const versions = new Map()
  for (const dir of packageDirs()) {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (typeof manifest.name === 'string' && typeof manifest.version === 'string') {
      versions.set(manifest.name, manifest.version)
    }
  }
  return versions
}

function packAndCheck(dir, versions) {
  mkdirSync(packDir, { recursive: true })
  const before = new Set(readdirSync(packDir))
  pnpm(['pack', '--pack-destination', packDir], { cwd: dir })
  const tarball = readdirSync(packDir).find((file) => !before.has(file) && file.endsWith('.tgz'))
  if (tarball === undefined) {
    fail(dir, 'pnpm pack produced no tarball')
    return
  }
  const unpackDir = join(packDir, 'unpacked')
  rmSync(unpackDir, { recursive: true, force: true })
  mkdirSync(unpackDir, { recursive: true })
  execFileSync('tar', ['-xzf', join(packDir, tarball), '-C', unpackDir], { stdio: 'pipe' })
  const packedRoot = join(unpackDir, 'package')
  const manifest = JSON.parse(readFileSync(join(packedRoot, 'package.json'), 'utf8'))
  const label = `${manifest.name} (tarball)`
  checkManifest(label, manifest, versions)
  const files = listFiles(packedRoot)
  checkBundleFiles(label, packedRoot, files)
  checkBuildFiles(label, packedRoot, files)
}

const dirs = packageDirs()
if (dirs.length === 0) fail('workspace', 'no packages found')
const versions = packMode ? siblingVersions() : undefined
if (packMode) {
  // A fresh pack directory: tarball detection relies on each pack run adding
  // a file that was not there before, so stale tarballs from an earlier run
  // must go (smoke-install.mjs clears its pack directory the same way).
  rmSync(packDir, { recursive: true, force: true })
}
for (const dir of dirs) {
  if (packMode) packAndCheck(dir, versions)
  else checkDirectory(dir)
}

if (warnings.length > 0) {
  console.error(`\n${warnings.length} warning(s):`)
  for (const warning of warnings) console.error(`  ! ${warning}`)
}
if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s):`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`\npack-check: ${dirs.length} package(s) OK${packMode ? ' (tarballs)' : ''}`)
