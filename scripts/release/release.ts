/**
 * The npm release's two steps, as the `Release` workflow runs them:
 *
 *   node scripts/release/release.ts pack <out> [--publishable]   the six archives, at one version
 *   node scripts/release/release.ts publish <out> [--publish]    dry-run, then staged only if asked;
 *                                                        a package already on npm or staged is skipped
 *
 * Nothing is staged without `--publish`, which the workflow passes only on `main` with the
 * repository variable `NPM_PUBLISH` set to `true`; a staged package is published only when the
 * maintainer approves it in npm's Staged Packages. No command here reads or prints a token.
 */
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Run } from './installed-package/contracts.ts'
import { packRelease, publishRelease } from './release-packages.ts'
import { runChecked } from '../check/run.ts'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

const [step, folder] = process.argv.slice(2)
if ((step !== 'pack' && step !== 'publish') || !folder)
  throw new Error('usage: node scripts/release.ts pack|publish <out> [--publishable|--publish]')
const out = resolve(folder)
/** A command whose output is the run's record: npm's list of each archive's files goes to the log. */
const run =
  (inherit: boolean): Run =>
  (command, args, cwd, env) =>
    runChecked(command, args, { cwd, env, stdio: inherit ? 'inherit' : 'pipe', cmd: true })

if (step === 'pack') {
  mkdirSync(out, { recursive: true })
  const release = packRelease({
    root: REPOSITORY_ROOT,
    out,
    run: run(false),
    pnpm: 'pnpm',
    publishable: process.argv.includes('--publishable'),
  })
  for (const { name, files } of release.archives)
    console.log(`${name}@${release.version}: ${files.length} files`)
} else {
  const publish = process.argv.includes('--publish')
  const release = publishRelease({ out, run: run(true), publish })
  for (const name of release.skipped)
    console.log(`${name}@${release.version}: already on npm, skipped`)
  for (const name of release.waiting)
    console.log(`${name}@${release.version}: already staged, waiting for approval, skipped`)
  const count = release.archives.length - release.skipped.length - release.waiting.length
  console.log(
    `${release.version}: ${publish ? `${count} staged, waiting for approval in npm's Staged Packages` : 'dry run, nothing staged'}`,
  )
}
