// The store of a play's caches (`cacheStore.ts`), after each play (`caches.ts`): the folders of
// compiler hashes no compiler built is of are removed, links never followed, anything else left;
// none while a compiler could not be asked its hash. On the site and engines of
// `caches.fixture.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageCaches } from './caches.ts'
import { engine, fixture, hashOf, PAGE } from './caches.fixture.ts'

test('a new compiler hash removes from the store the hashes no compiler built is of', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  const kept = engine(root, 'b').programs
  const gone = join(store, hashOf('z'))
  const unknown = join(store, 'notes')
  for (const dir of [join(store, hashOf('b')), gone, unknown]) {
    mkdirSync(join(dir, 'site/assets'), { recursive: true })
    writeFileSync(join(dir, 'site/assets/x'), 'x')
  }
  // A link of the store to sources outside it: removed as a link, never followed.
  const outside = join(root, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'kept'), 'kept')
  symlinkSync(outside, join(gone, 'source'))
  const options = { site, built, engine: root, sources, store, programs: [...kept, ...programs] }
  const [served] = await pageCaches(PAGE, options)
  assert.match(served!.words, /compiled now/)
  assert.ok(!existsSync(gone), 'a hash no compiler is of is removed')
  for (const dir of [join(store, hashOf('a')), join(store, hashOf('b')), unknown])
    assert.ok(existsSync(dir), dir)
  assert.equal(readFileSync(join(outside, 'kept'), 'utf8'), 'kept', 'nothing outside it')
})

test('a compiler that could not be asked its hash leaves every folder of the store', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  const old = join(store, hashOf('z'))
  mkdirSync(join(old, 'site/assets'), { recursive: true })
  // Killed before it answers, as one cut short by a time out is: its hash is unknown, not none.
  const killed = join(root, 'compiler-killed')
  writeFileSync(killed, '#!/bin/sh\nkill -9 $$\n')
  chmodSync(killed, 0o755)
  const options = {
    site,
    built,
    engine: root,
    sources,
    store,
    programs: [...programs, { from: 'a worktree', file: killed }],
  }
  await pageCaches(PAGE, options)
  assert.ok(existsSync(old), 'a folder whose compiler may still be built is kept')
})

test('a play after one cut short still removes the folders of compilers built no more', async (t) => {
  const { root, site, built, store } = fixture(t)
  const { sources, programs } = engine(root, 'a')
  // The served hash's folder is there before the play, as a play cut short leaves it.
  mkdirSync(join(store, hashOf('a')), { recursive: true })
  const old = join(store, hashOf('z'))
  mkdirSync(join(old, 'site/assets'), { recursive: true })
  await pageCaches(PAGE, { site, built, engine: root, sources, store, programs })
  assert.ok(!existsSync(old), 'the folder of a compiler built no more is removed')
})
