import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { COMPILER_PLATFORMS } from '../../packages/sdk-node/src/compiler/platform.mts'
import type { Run } from './installed-package/contracts.ts'
import { archive } from './package-size.fixture.ts'
import { packRelease, publishRelease, readRelease, releaseNames } from './release-packages.ts'
import { readJson } from '../git/repository-files.ts'

/** A checkout as the pack job holds it: six manifests at `version`, each compiler downloaded
 *  without its execute bit, `skip` left out. */
function checkout(version = '1.0.0', skip = '') {
  const root = mkdtempSync(join(tmpdir(), 'trillion3d-release-'))
  const manifest = (folder: string, name: string) => {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name, version, private: true }))
  }
  manifest(root, 'trillion3d')
  for (const platform of COMPILER_PLATFORMS) {
    const folder = join(root, 'packages/compiler', platform)
    manifest(folder, `@trillion3d/compiler-${platform}`)
    if (platform === skip) continue
    mkdirSync(join(folder, 'bin'))
    const file = `trillion3d-compiler${platform.startsWith('win32') ? '.exe' : ''}`
    writeFileSync(join(folder, 'bin', file), '', { mode: 0o644 })
  }
  const out = join(root, 'out')
  mkdirSync(out)
  return { root, out }
}

/** `pnpm pack` as the release calls it: the archive written, its files of `bytes` each, the
 *  manifest it packed recorded. */
function fakePack(extra: string[] = [], bytes = 1) {
  const packed: Record<string, { private?: boolean }> = {}
  const packers: Record<string, string> = {}
  const run: Run = (command, args, cwd = '') => {
    const manifest = readJson(join(cwd, 'package.json'))
    packers[manifest.name] = command
    const filename = join(args[args.length - 1], `${manifest.name.replace(/\W/g, '-')}.tgz`)
    packed[manifest.name] = manifest
    const bin = cwd.includes('packages') ? ['bin/trillion3d-compiler'] : ['dist/sdk/index.js']
    const files = [...bin, ...extra]
    writeFileSync(filename, archive(Object.fromEntries(files.map((path) => [path, bytes]))))
    return JSON.stringify({ filename, files: files.map((path) => ({ path })) })
  }
  return { run, packed, packers }
}

// Behaviour: the six packages go out at one version, or not at all.
test('the pack refuses a package at another version', () => {
  const { root, out } = checkout()
  const path = join(root, 'packages/compiler/win32-x64/package.json')
  writeFileSync(path, JSON.stringify({ name: '@trillion3d/compiler-win32-x64', version: '0.9.0' }))
  assert.throws(
    () => packRelease({ root, out, run: fakePack().run, pnpm: 'pnpm', publishable: false }),
    /@trillion3d\/compiler-win32-x64 0\.9\.0/,
  )
  rmSync(root, { recursive: true })
})

// Behaviour: a platform's compiler missing stops the release before anything is packed.
test('the pack refuses a missing compiler and packs nothing', () => {
  const { root, out } = checkout('1.0.0', 'darwin-x64')
  const { run, packed } = fakePack()
  assert.throws(
    () => packRelease({ root, out, run, pnpm: 'pnpm', publishable: false }),
    /compiler missing: .*darwin-x64/,
  )
  assert.deepEqual(packed, {})
  rmSync(root, { recursive: true })
})

// Behaviour: the downloaded compilers are executable again and packed by npm, which keeps the
// execute bit pnpm drops; the archives recorded in publication order, and `private` kept unless
// the release is packed publishable — the checkout keeps it.
test('the pack restores the execute bit and removes private only when asked', () => {
  for (const publishable of [false, true]) {
    const { root, out } = checkout()
    const { run, packed, packers } = fakePack()
    const release = packRelease({ root, out, run, pnpm: 'pnpm', publishable })
    const binary = join(root, 'packages/compiler/linux-x64/bin/trillion3d-compiler')
    assert.equal(statSync(binary).mode & 0o111, 0o111)
    assert.deepEqual(
      release.archives.map((archive) => archive.name),
      releaseNames(),
    )
    assert.deepEqual(
      releaseNames().map((name) => packers[name]),
      [...Array(5).fill('npm'), 'pnpm'],
    )
    assert.equal(packed.trillion3d.private, publishable ? undefined : true)
    assert.equal(readJson(join(root, 'package.json')).private, true)
    assert.equal(readRelease(out).publishable, publishable)
    rmSync(root, { recursive: true })
  }
})

// Behaviour: the package never carries the bench's witnesses.
test('the pack refuses an archive that carries the witnesses', () => {
  const { root, out } = checkout()
  assert.throws(
    () =>
      packRelease({
        root,
        out,
        run: fakePack(['dist/witnesses/measurement.js']).run,
        pnpm: 'pnpm',
        publishable: false,
      }),
    /carries dist\/witnesses\/measurement\.js/,
  )
  rmSync(root, { recursive: true })
})

// Behaviour: an archive that unpacks over the limit is refused before the release is recorded, by
// name, with its size and its largest folders: jsDelivr refuses a package over 150 MB.
test('the pack refuses an archive over the size limit', () => {
  const { root, out } = checkout()
  const run = fakePack(['dist/sdk-browser/a.js'], 600).run
  assert.throws(
    () => packRelease({ root, out, run, pnpm: 'pnpm', publishable: false, limit: 1000 }),
    /compiler-darwin-arm64 unpacks to 1200 bytes, over the limit of 1000 bytes; largest: bin\/trillion3d-compiler 600 bytes/,
  )
  assert.throws(() => readRelease(out), /ENOENT/, 'no release recorded')
  packRelease({ root, out, run, pnpm: 'pnpm', publishable: false, limit: 1200 })
  rmSync(root, { recursive: true })
})

/** A packed release and the npm commands its publication runs. */
function packed(publishable: boolean) {
  const { root, out } = checkout()
  packRelease({ root, out, run: fakePack().run, pnpm: 'pnpm', publishable })
  const commands: string[] = []
  const run: Run = (command, args) => {
    commands.push([command, ...args.map((arg) => arg.replace(`${out}/`, ''))].join(' '))
    return ''
  }
  return { root, out, run, commands }
}

// Behaviour: every publication is dry-run first, the compilers before `trillion3d`; the real one
// only when asked, of a release packed publishable, and staged with provenance: the trusted
// publisher may only stage, so each waits for the maintainer's approval in Staged Packages.
test('the publication dry-runs the six, then stages them only when asked', () => {
  const none = { published: () => false, staged: () => false }
  const dry = packed(false)
  publishRelease({ out: dry.out, run: dry.run, publish: false, ...none })
  assert.equal(dry.commands.length, 6)
  assert.ok(dry.commands.every((command) => command.endsWith('--provenance --dry-run')))
  assert.match(dry.commands[5], /^npm stage publish trillion3d\.tgz/)
  assert.throws(
    () => publishRelease({ out: dry.out, run: dry.run, publish: true, ...none }),
    /packed private/,
  )
  const real = packed(true)
  publishRelease({ out: real.out, run: real.run, publish: true, ...none })
  assert.deepEqual(
    real.commands.slice(6),
    real.commands.slice(0, 6).map((c) => c.replace(' --dry-run', '')),
  )
  for (const { root } of [dry, real]) rmSync(root, { recursive: true })
})

// Behaviour: a package already on npm at this version, or already staged and waiting for approval,
// is skipped, so that a rerun of a publication stopped halfway stages the rest in order and never
// stages one twice; an archive missing stops it before any npm command.
test('the publication skips a version published or staged and refuses a missing archive', () => {
  const release = packed(true)
  const [first, second, third] = releaseNames().map((name) => `${name}@1.0.0`)
  const result = publishRelease({
    out: release.out,
    run: release.run,
    publish: true,
    published: (spec) => spec === first || spec === second,
    staged: (spec) => spec === third,
  })
  assert.deepEqual(result.skipped, releaseNames().slice(0, 2))
  assert.deepEqual(result.waiting, releaseNames().slice(2, 3))
  const rest = releaseNames()
    .slice(3)
    .map((name) => `npm stage publish ${name.replace(/\W/g, '-')}.tgz --provenance`)
  assert.deepEqual(release.commands, [...rest.map((c) => `${c} --dry-run`), ...rest])
  release.commands.length = 0
  rmSync(join(release.out, 'trillion3d.tgz'))
  assert.throws(
    () =>
      publishRelease({
        out: release.out,
        run: release.run,
        publish: false,
        published: () => false,
        staged: () => false,
      }),
    /archive missing/,
  )
  assert.deepEqual(release.commands, [])
  rmSync(release.root, { recursive: true })
})
