// The cargo commands of every crate of `native-crates.ts`, in its order, each with the crate's
// flags; the first failure stops the run. `node scripts/native/native.ts test|lint|fmt|fmt-check|golden`
// (`pnpm run test:native`, `lint:native`, `format`, `format:check`, `golden:write`), and
// `golden-check`, which `../check/check-changed.ts` runs; crate folders named after the command run those
// crates alone. `TRILLION3D_TEST_SHARD=<index>/<count>` makes `test` run that share of each crate's
// tests (`test-share.ts`): the CI splits them over its runners.
import { spawnSync } from 'node:child_process'
import { NATIVE_CRATES, type NativeCrate } from './native-crates.ts'
import { run } from '../check/run.ts'
import { listedTests, readShare, shareOf } from './test-share.ts'

const features = (crate: NativeCrate) => (crate.allFeatures ? ['--all-features'] : [])
const manifest = (crate: NativeCrate) => ['--manifest-path', `${crate.path}/Cargo.toml`]
const test = (crate: NativeCrate) => [
  'test',
  '--release',
  '--locked',
  ...features(crate),
  ...manifest(crate),
]

const COMMANDS: Record<string, (crate: NativeCrate) => string[]> = {
  test,
  lint: (crate) => [
    'clippy',
    '--release',
    '--locked',
    ...manifest(crate),
    '--all-targets',
    ...features(crate),
    '--',
    '-D',
    'warnings',
  ],
  fmt: (crate) => ['fmt', '--all', ...manifest(crate)],
  'fmt-check': (crate) => ['fmt', '--all', ...manifest(crate), '--', '--check'],
  // Each crate's golden test, writing its files (`packages/math/rust/src/golden.rs`) or, as
  // `golden-check`, held to them.
  golden: (crate) => [...test(crate), 'golden_twins'],
  'golden-check': (crate) => [...test(crate), 'golden_twins'],
}

const name = process.argv[2] ?? ''
const command = COMMANDS[name]
if (!command) {
  console.error(`native: one of ${Object.keys(COMMANDS).join(', ')}`)
  process.exit(2)
}
const env = name === 'golden' ? { ...process.env, GOLDEN_WRITE: '1' } : process.env
// A crate named as `./packages/math/rust/` is the crate `packages/math/rust`; one that is none is
// an error, never a silent run of every crate.
const normalise = (argument: string) => argument.replace(/^\.\//, '').replace(/\/+$/, '')
const arguments_ = process.argv.slice(3).map(normalise)
const unknown = arguments_.find((path) => !NATIVE_CRATES.some((crate) => crate.path === path))
if (unknown !== undefined) {
  console.error(
    `native: unknown crate "${unknown}"; one of ${NATIVE_CRATES.map((crate) => crate.path).join(', ')}`,
  )
  process.exit(2)
}
const named = NATIVE_CRATES.filter((crate) => arguments_.includes(crate.path))
const share = name === 'test' ? readShare(process.env.TRILLION3D_TEST_SHARD) : undefined
for (const crate of named.length ? named : NATIVE_CRATES) {
  if (share) runShare(crate, share)
  else run('cargo', command(crate), env)
}

/** Runs one share of `crate`'s tests. An empty share runs nothing: with no name, Cargo would run
 *  every test. */
function runShare(crate: NativeCrate, share: { index: number; count: number }) {
  const listing = spawnSync('cargo', [...test(crate), '--', '--list', '--format', 'terse'], {
    encoding: 'utf8',
    maxBuffer: 1 << 26,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  if (listing.status !== 0) process.exit(listing.status ?? 1)
  const all = listedTests(listing.stdout)
  const names = shareOf(all, share)
  console.log(`${crate.path}: ${names.length} of ${all.length} tests, share ${share.index}`)
  if (names.length) run('cargo', [...test(crate), '--', '--exact', ...names], env)
}
