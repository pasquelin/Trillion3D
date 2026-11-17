// The toon tables' buffers per device and resolution: kept while a runtime records them, retired when none does, followed once per render.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TOON_PROFILE_RESOLUTION } from '../../../../sdk-core/src/lighting/toonProfile/rows.ts'
import { followToonProfiles } from './follow.ts'
import { releaseToonTables, toonTablesOf } from './buffer.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { holdToonProfile, registeredToonProfiles } from './registry.ts'
import { recorder, run } from './follow.fixture.ts'

test('two resolutions of one device each keep their buffer, none replacing the other’s', () => {
  const { device, made } = recorder()
  const a = { frame: 0 },
    b = { frame: 0 }
  const low = toonTablesOf(device, TOON_PROFILE_RESOLUTION, a)
  const high = toonTablesOf(device, TOON_PROFILE_RESOLUTION + 8, b)
  assert.notEqual(low.buffer, high.buffer)
  assert.equal(toonTablesOf(device, TOON_PROFILE_RESOLUTION, a), low, 'the first is served again')
  assert.equal(toonTablesOf(device, TOON_PROFILE_RESOLUTION + 8, b), high)
  assert.equal(made.length, 2, 'nothing made again')
})

test('a buffer is kept while a runtime records its texels, however long no one asks it, and retired when none does', () => {
  const { device, made } = recorder()
  const a = { frame: 0 },
    b = { frame: 0 }
  const at = (r: object, delta = 0) => toonTablesOf(device, TOON_PROFILE_RESOLUTION + delta, r)
  at(a)
  const still = at(b, 8)
  // A renders alone for any time: the still runtime B keeps its buffer.
  for (let i = 0; i < 1000; i++) at(a)
  destroyAllRetired(device)
  assert.equal(made.filter((m) => m.destroyed).length, 0, 'nothing retired while B records it')
  assert.equal(at(b, 8), still, 'B is served its own buffer again')
  // B switches resolution: the one it left, recorded by no one, is retired.
  at(b)
  destroyAllRetired(device)
  assert.deepEqual(
    made.map((m) => m.destroyed),
    [false, true],
    'the old resolution is retired',
  )
})

test('a resolution another runtime still records is not retired when one runtime leaves it', () => {
  const { device, made } = recorder()
  const a = { frame: 0 },
    b = { frame: 0 }
  toonTablesOf(device, TOON_PROFILE_RESOLUTION + 8, a)
  toonTablesOf(device, TOON_PROFILE_RESOLUTION + 8, b)
  toonTablesOf(device, TOON_PROFILE_RESOLUTION, a)
  destroyAllRetired(device)
  assert.equal(made.filter((m) => m.destroyed).length, 0, 'B still records it')
})

test('a disposed runtime releases its record: the buffer none records is retired, a shared one stays', () => {
  const { device, made } = recorder()
  const a = { frame: 0 },
    b = { frame: 0 },
    c = { frame: 0 }
  toonTablesOf(device, TOON_PROFILE_RESOLUTION, a)
  toonTablesOf(device, TOON_PROFILE_RESOLUTION, b)
  toonTablesOf(device, TOON_PROFILE_RESOLUTION + 8, c)
  releaseToonTables(a)
  destroyAllRetired(device)
  assert.equal(made.filter((m) => m.destroyed).length, 0, 'B shares the buffer of A')
  releaseToonTables(b)
  releaseToonTables(c)
  destroyAllRetired(device)
  assert.equal(made.filter((m) => m.destroyed).length, 2, 'no runtime records either: both retired')
})

test('a buffer grown while two runtimes share its resolution is destroyed with the last of them', () => {
  const { device, made } = recorder()
  const a = { frame: 0 },
    b = { frame: 0 }
  const at = (r: object) => toonTablesOf(device, TOON_PROFILE_RESOLUTION + 16, r)
  const small = at(a)
  at(b)
  // Enough new profiles to outgrow the room the buffer was made with.
  const holds = Array.from({ length: small.rows + 1 }, (_, i) => {
    const record = { released: new Set<() => void>() }
    holdToonProfile(record, { diffuseIndirectScale: 0.5 + i / 1000 }, true)
    return record
  })
  try {
    const grown = at(a)
    assert.notEqual(grown, small, 'a larger buffer')
    assert.equal(made.length, 2)
    releaseToonTables(a)
    destroyAllRetired(device)
    assert.deepEqual(
      made.map((m) => m.destroyed),
      [true, false],
      'the grown one stays: B uses it',
    )
    releaseToonTables(b)
    destroyAllRetired(device)
    assert.equal(made[1].destroyed, true, 'the grown one goes with the last runtime')
  } finally {
    for (const record of holds) holdToonProfile(record, null, false)
  }
})

test('a lost runtime or a replaced device destroys the buffer at once, without waiting for a submit', () => {
  const lostDevice = recorder()
  const gone = { frame: 0, lost: true }
  toonTablesOf(lostDevice.device, TOON_PROFILE_RESOLUTION, gone)
  releaseToonTables(gone)
  assert.equal(lostDevice.made[0].destroyed, true, 'lost: destroyed at once')
  const first = recorder(),
    second = recorder()
  const moved = { frame: 0 }
  toonTablesOf(first.device, TOON_PROFILE_RESOLUTION, moved)
  toonTablesOf(second.device, TOON_PROFILE_RESOLUTION, moved)
  assert.equal(first.made[0].destroyed, true, 'the old device’s buffer goes at once')
  assert.equal(second.made[0].destroyed, false)
  releaseToonTables(moved)
  destroyAllRetired(second.device)
  assert.equal(second.made[0].destroyed, true, 'a live device retires it with the frame')
})

test('every render of a host-driven runtime follows once, and two runtimes of one device each follow their own images', () => {
  const { device } = recorder()
  const tables = toonTablesOf(device, TOON_PROFILE_RESOLUTION, run)
  const host = { frame: 40, gate: run.gate },
    other = { frame: 40, gate: run.gate }
  const stamp = (r: object) => tables.followed.get(r)?.image
  followToonProfiles(device, TOON_PROFILE_RESOLUTION, host)
  assert.equal(stamp(host), 40, 'followed at the runtime’s image')
  assert.equal(stamp(other), undefined, 'the other runtime’s stamp is its own')
  followToonProfiles(device, TOON_PROFILE_RESOLUTION, other)
  assert.equal(stamp(other), 40, 'the same image number of another runtime follows too')
  host.frame++
  followToonProfiles(device, TOON_PROFILE_RESOLUTION, host)
  assert.equal(stamp(host), 41, 'a host render with no scheduler follows again')
  assert.equal(stamp(other), 40, 'and moves nothing of the other')
})

test('the lights following the buffer several times in a frame write it once', () => {
  const { device, writes } = recorder()
  const before = registeredToonProfiles().revision
  const record = { released: new Set<() => void>() }
  holdToonProfile(record, { diffuseIndirectScale: 0.9 }, true)
  try {
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    const once = writes.length
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    assert.equal(writes.length, once, 'the later asks of the frame write nothing')
    run.frame++
    followToonProfiles(device, TOON_PROFILE_RESOLUTION, run)
    assert.ok(registeredToonProfiles().revision > before)
  } finally {
    for (const hook of record.released) hook()
  }
})
