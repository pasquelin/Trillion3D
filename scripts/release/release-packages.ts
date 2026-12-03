/**
 * The npm release of `trillion3d` and its five compiler packages, in the steps the
 * `Release` workflow runs: `packRelease` stages the compilers the `Compiler` workflow built and packs
 * the six packages at one version; `publishRelease` refuses an incomplete release, skips a package
 * already published or staged at that version, dry-runs the rest, and only then, when asked, stages
 * them: the trusted publisher may only stage, so each waits for the maintainer's approval in npm's
 * Staged Packages.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  COMPILER_PLATFORMS,
  compilerFileName,
  compilerPackage,
} from '../../packages/sdk-node/src/compiler/platform.mts'
import type { Run } from './installed-package/contracts.ts'
import { packArchive, type PackResult } from './installed-package/fixture.ts'
import { PACKAGE_SIZE_LIMIT, tooLarge } from './package-size.ts'
import { readJson } from '../git/repository-files.ts'

/** One packed package: its name, its archive and the files `pnpm pack` put in it. */
interface ReleaseArchive {
  name: string
  filename: string
  files: { path: string }[]
}

/** A packed release, as `release.json` records it beside its archives. */
export interface Release {
  version: string
  /** Packed without `private`, so npm accepts the real publication; off unless it was asked. */
  publishable: boolean
  /** The five compiler packages, then `trillion3d`: published in this order. */
  archives: ReleaseArchive[]
}

/** Whether `name@version` is on the registry, or staged and waiting there. */
export type Lookup = (spec: string) => boolean

const RECORD = 'release.json'
/** What the package never carries: the bench's witnesses. */
const LEFT_OUT = /^dist\/witnesses\//

/** One compiler package: its name, its folder and the program its `bin/` carries. */
const compilers = (root: string) =>
  COMPILER_PLATFORMS.map((platform) => {
    const [os, arch] = platform.split('-')
    const folder = join(root, 'packages/compiler', platform)
    return {
      name: compilerPackage(os, arch) as string,
      folder,
      binary: join(folder, 'bin', compilerFileName(os as NodeJS.Platform)),
    }
  })

/** The released packages in publication order: `trillion3d` last, so that it never names a
 *  compiler package that is not out. */
export const releaseNames = () => [...compilers('').map(({ name }) => name), 'trillion3d']

const releaseFolders = (root: string) => [...compilers(root).map(({ folder }) => folder), root]

/** The one version of the six packages; refuses a package at another. */
function releaseVersion(root: string): string {
  const manifests = releaseFolders(root).map(
    (folder) =>
      readJson(join(folder, 'package.json')) as {
        name: string
        version: string
      },
  )
  const { version } = manifests[manifests.length - 1]
  const others = manifests.filter((manifest) => manifest.version !== version)
  if (others.length > 0)
    throw new Error(
      `one version for every package: trillion3d is ${version}, ` +
        others.map(({ name, version: own }) => `${name} ${own}`).join(', '),
    )
  return version
}

/**
 * Each platform's compiler as the `Compiler` workflow's artifacts laid it down, made executable
 * again: an Actions artifact does not keep the execute bit. Refuses a missing platform.
 */
function stageCompilers(root: string): void {
  const binaries = compilers(root).map(({ binary }) => binary)
  const missing = binaries.filter((binary) => !existsSync(binary))
  if (missing.length > 0) throw new Error(`compiler missing: ${missing.join(', ')}`)
  for (const binary of binaries) chmodSync(binary, 0o755)
}

/**
 * Packs the six packages into `out` and records them in `out/release.json`. `private` stays in
 * every manifest unless `publishable`, which removes it from the packed copy alone: the repository
 * keeps `private: true`. Refuses a compiler archive without its program, a `trillion3d` archive
 * that carries the witnesses, and any archive that unpacks to more than `limit` bytes
 * (`package-size.ts`).
 */
export function packRelease(options: {
  root: string
  out: string
  run: Run
  pnpm: string
  publishable: boolean
  limit?: number
}): Release {
  const { root, out, run, pnpm, publishable, limit = PACKAGE_SIZE_LIMIT } = options
  const version = releaseVersion(root)
  stageCompilers(root)
  const archives = releaseFolders(root).map((folder): ReleaseArchive => {
    const path = join(folder, 'package.json')
    const original = readFileSync(path, 'utf8')
    const { private: _private, ...manifest } = JSON.parse(original) as {
      name: string
      private?: boolean
    }
    if (publishable) writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`)
    let packed: PackResult & { filename: string }
    try {
      // `pnpm pack` drops the execute bit of a file its `bin` does not name, `npm pack` keeps it:
      // a compiler packed by pnpm installs as a program nobody may run.
      packed = packArchive(run, folder === root ? pnpm : 'npm', folder, out)
    } finally {
      if (publishable) writeFileSync(path, original)
    }
    const files = packed.files ?? []
    const leaked = files.filter((file) => LEFT_OUT.test(file.path))
    if (leaked.length > 0)
      throw new Error(`${manifest.name} carries ${leaked.map((file) => file.path).join(', ')}`)
    if (folder !== root && !files.some((file) => file.path.startsWith('bin/')))
      throw new Error(`${manifest.name} carries no compiler`)
    const oversize = tooLarge(manifest.name, readFileSync(packed.filename), limit)
    if (oversize) throw new Error(oversize)
    return { name: manifest.name, filename: basename(packed.filename), files }
  })
  const release: Release = { version, publishable, archives }
  writeFileSync(join(out, RECORD), `${JSON.stringify(release, null, 2)}\n`)
  return release
}

/** The release packed in `out`, its archives' paths made absolute; refuses a missing package or
 *  archive, and any other order than the publication's. */
export function readRelease(out: string): Release {
  const release = readJson(join(out, RECORD)) as Release
  const names = release.archives.map((archive) => archive.name).join(', ')
  if (names !== releaseNames().join(', '))
    throw new Error(`release incomplete: ${names}; expected ${releaseNames().join(', ')}`)
  const archives = release.archives.map((archive) => ({
    ...archive,
    filename: join(out, archive.filename),
  }))
  const missing = archives.filter((archive) => !existsSync(archive.filename))
  if (missing.length > 0)
    throw new Error(`archive missing: ${missing.map((archive) => archive.filename).join(', ')}`)
  return { ...release, archives }
}

/** The registry's answer: a version printed is published; `E404`, never published. */
const npmPublished: Lookup = (spec) => {
  const result = spawnSync('npm', ['view', spec, 'version'], { encoding: 'utf8' })
  if (result.status === 0) return result.stdout.trim() !== ''
  if (/\bE404\b/.test(result.stderr)) return false
  throw new Error(`npm view ${spec} failed (${result.status})\n${result.stderr}`)
}

/**
 * Npm's staged versions of the package `spec` names: the version printed in the list waits for
 * approval. `npm stage list` needs a credential, which only `npm stage publish` obtains from the CI's
 * OIDC token: answered `E401`, it cannot tell, says so and answers no.
 */
const npmStaged: Lookup = (spec) => {
  const at = spec.lastIndexOf('@')
  const [name, version] = [spec.slice(0, at), spec.slice(at + 1)]
  const result = spawnSync('npm', ['stage', 'list', name, '--json'], { encoding: 'utf8' })
  if (result.status === 0)
    return (JSON.parse(result.stdout) as { packageName: string; version: string }[]).some(
      (item) => item.packageName === name && item.version === version,
    )
  if (/\bE401\b/.test(result.stdout + result.stderr)) {
    console.warn(`${spec}: npm stage list has no credential here, its staged versions unchecked`)
    return false
  }
  throw new Error(`npm stage list ${name} failed (${result.status})\n${result.stderr}`)
}

/**
 * Stages the release packed in `out`, refused whole when a package or archive is missing. A package
 * already on npm at this version, or already staged and waiting for approval, is skipped, never
 * staged twice, so that a rerun of a publication stopped halfway stages the rest, still the
 * compilers before `trillion3d`. Every remaining `npm stage publish` is dry-run first, and run for
 * real, with provenance, only when `publish` is asked of a release packed `publishable`. Returns the
 * release, the packages already published (`skipped`) and those already staged (`waiting`).
 */
export function publishRelease(options: {
  out: string
  run: Run
  publish: boolean
  published?: Lookup
  staged?: Lookup
}): Release & { skipped: string[]; waiting: string[] } {
  const { out, run, publish, published = npmPublished, staged = npmStaged } = options
  const release = readRelease(out)
  if (publish && !release.publishable) throw new Error('the release was packed private')
  const named = (lookup: Lookup, archives: ReleaseArchive[]) =>
    archives.filter(({ name }) => lookup(`${name}@${release.version}`))
  const done = named(published, release.archives)
  const unpublished = release.archives.filter((archive) => !done.includes(archive))
  const waiting = named(staged, unpublished)
  const pending = unpublished.filter((archive) => !waiting.includes(archive))
  const stage = (filename: string) => ['stage', 'publish', filename, '--provenance']
  for (const { filename } of pending) run('npm', [...stage(filename), '--dry-run'], out)
  if (publish) for (const { filename } of pending) run('npm', stage(filename), out)
  return {
    ...release,
    skipped: done.map(({ name }) => name),
    waiting: waiting.map(({ name }) => name),
  }
}
