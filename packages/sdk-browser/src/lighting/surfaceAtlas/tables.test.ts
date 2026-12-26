import test from 'node:test'
import assert from 'node:assert/strict'
import { nextPow2 } from '../../../../math/src/scalar/integers.ts'
import {
  createSurfaceAtlas,
  type Placement,
  type SurfaceAtlas,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import type { SurfaceAtlasSettings } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { words } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import {
  commitSubmitted,
  destroyRetired,
  openEncoder,
  submitCommands,
} from '../../gpu/core/frameRetire.ts'
import { SURFACE_ATLAS_RULES } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { meshImprintsFromBounds } from '../../../../sdk-core/src/lighting/surfaceAtlas/boundsImprints.ts'
import {
  IMPRINT_MOVED_WORD,
  IMPRINT_WORDS,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/imprintRecords.ts'
import {
  addMeshImprints,
  setPlacement,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/placements.ts'
import { NO_MESH_IMPRINTS, TABLE_AT } from './layout.ts'
import { createSurfaceTables } from './tables.ts'

/** The placements the tables hold: their table is 64 KB of them, more than an image sends. */
const PLACEMENTS = 16384

/** Tables over a cache of `PLACEMENTS` placements on a device whose copies run as they are
 *  submitted, made by a first image: the tables written whole. */
function madeTables() {
  const gpu = fakeDevice({ deferred: true })
  const cache = createSurfaceAtlas({} as SurfaceAtlasSettings)
  const tables = createSurfaceTables(gpu.device)
  const placements = { cache, writes: 0 }
  write(placements, 0, PLACEMENTS)
  const image = imageOf(gpu, tables, cache)
  image.update()
  image.submit()
  return { gpu, cache, tables, placements, image: () => imageOf(gpu, tables, cache) }
}

/** `count` placements from `from` (wrapping) given new mesh imprints, a number no write gave before,
 *  as the cache's passes list them. */
function write(placements: { cache: SurfaceAtlas; writes: number }, from: number, count: number) {
  const { cache } = placements
  placements.writes++
  for (let k = 0; k < count; k++) {
    const id = (from + k) % PLACEMENTS
    cache.placements.set(id, {
      meshImprints: placements.writes * PLACEMENTS + k,
    } as unknown as Placement)
    cache.changes.placements.add(id)
  }
}

/** The mesh imprints each placement's word names, as the cache holds them. */
const wanted = (cache: SurfaceAtlas) =>
  Array.from(
    { length: PLACEMENTS },
    (_, id) => cache.placements.get(id)?.meshImprints ?? NO_MESH_IMPRINTS,
  )

/** One image's encoder: its updates, then its submit. */
function imageOf(
  gpu: ReturnType<typeof fakeDevice>,
  tables: ReturnType<typeof createSurfaceTables>,
  cache: SurfaceAtlas,
) {
  const encoder = openEncoder(gpu.device, () => gpu.device.createCommandEncoder())
  return {
    update: () => tables.update(cache, 1, 1, encoder),
    submit() {
      assert.ok(submitCommands(gpu.device, encoder))
      commitSubmitted(encoder)
      destroyRetired(gpu.device, encoder)
    },
  }
}

/** The mesh imprints the tables on the GPU name for each placement. */
function held(tables: ReturnType<typeof createSurfaceTables>) {
  const all = words((tables.buffer as unknown as { data: Uint8Array }).data)
  const at = all[TABLE_AT.placementsAt]
  return Array.from(all.subarray(at, at + PLACEMENTS))
}

/** The upload buffers made on `gpu`: the kept staging's and those of their own. */
const uploads = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.buffers.filter((buffer) => buffer.label === 'Trillion3D surface atlas tables upload').length

test('an image’s updates go up through the staging the tables keep: none makes a buffer once it holds them, and the tables read every word as written', () => {
  const { gpu, cache, tables, placements, image } = madeTables()
  assert.deepEqual(held(tables), wanted(cache), 'written whole')
  let made = uploads(gpu)
  // Three updates an image, each more than half the least staging (16 KB), as a drive's.
  const counts = [3000, 2500, 3500]
  for (let frame = 0; frame < 30; frame++) {
    // The first image grows the kept staging to hold its updates; none after makes a buffer.
    if (frame === 1) made = uploads(gpu)
    const one = image()
    for (const [k, count] of counts.entries()) {
      write(placements, frame * 977 + k * 3001, count)
      one.update()
    }
    // Every third, a second image encoded before the first is submitted: each reads its own words.
    if (frame % 3 === 2) {
      const after = wanted(cache)
      const next = image()
      write(placements, frame * 13, 2000)
      next.update()
      one.submit()
      assert.deepEqual(held(tables), after, `frame ${frame}: the first image's words`)
      next.submit()
    } else one.submit()
    assert.deepEqual(held(tables), wanted(cache), `frame ${frame}`)
  }
  assert.equal(uploads(gpu) - made, 0, 'no buffer made past the first image')
  const staging = tables.bytes - tables.buffer!.size
  assert.equal(staging, nextPow2(4 * 9000), 'the power of two over an image’s three updates')
})

test('the updates of an image past the tables’ own size have their own buffer, those alone: the kept staging never grows past the tables', () => {
  const { gpu, cache, tables, placements, image } = madeTables()
  const bound = nextPow2(tables.buffer!.size)
  let made = 0
  for (let frame = 0; frame < 3; frame++) {
    made = uploads(gpu)
    const one = image()
    for (let k = 0; k < 6; k++) {
      write(placements, k * 100, PLACEMENTS)
      one.update()
    }
    one.submit()
    assert.deepEqual(held(tables), wanted(cache), `frame ${frame}`)
    assert.ok(tables.bytes - tables.buffer!.size <= bound, 'the kept staging within the tables')
  }
  // Six of the whole table (64 KB) an image, the tables 96 KB: two fit the 128 KB of their power
  // of two, the last four have theirs.
  assert.equal(uploads(gpu) - made, 4, 'their own buffers, the others none')
})

test('an imprint’s record carries the clock its mesh imprints last moved at: a move sends it with the imprints it lists, a placement told again at the very matrix keeps it', () => {
  const settings = {} as SurfaceAtlasSettings
  resolveSettingsInto(SURFACE_ATLAS_RULES, {}, settings)
  const gpu = fakeDevice({ deferred: true })
  const cache = createSurfaceAtlas(settings)
  const tables = createSurfaceTables(gpu.device)
  const imprints = meshImprintsFromBounds(0, [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5])
  // A box of 4 metres, `x` metres along.
  const at = (x: number) => [4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 4, 0, x, 0, 0, 1]
  assert.ok(setPlacement(cache, 0, { world: at(2), imprints }))
  addMeshImprints(cache, cache.placements.get(0)!)
  const instance = cache.meshImprints.at(cache.placements.get(0)!.meshImprints)
  assert.ok(instance.numImprints > 0)
  /** The clock each imprint's record holds once an image sent what the cache changed. */
  const sent = () => {
    const image = imageOf(gpu, tables, cache)
    image.update()
    image.submit()
    const all = words((tables.buffer as unknown as { data: Uint8Array }).data)
    const first = all[TABLE_AT.imprintsAt] + instance.firstImprint * IMPRINT_WORDS
    return Array.from(
      { length: instance.numImprints },
      (_, k) => all[first + k * IMPRINT_WORDS + IMPRINT_MOVED_WORD],
    )
  }
  const clock = (value: number) => new Array<number>(instance.numImprints).fill(value)
  assert.deepEqual(sent(), clock(0), 'imprints that never moved')
  cache.frame = 7
  setPlacement(cache, 0, { world: at(2), imprints, lightGroups: 2 })
  assert.deepEqual(sent(), clock(0), 'told again at its matrix, its channels changed: no move')
  setPlacement(cache, 0, { world: at(3), imprints })
  assert.deepEqual(sent(), clock(7), 'moved by the update of clock 7')
  cache.frame = 9
  setPlacement(cache, 0, { world: at(3), imprints })
  assert.deepEqual(sent(), clock(7), 'told again where it stands at clock 9')
})

// Mutant: the tables destroyed at once when the cache is let go (`release`, in the middle of an image).
test('the tables let go in the middle of an image are destroyed once it is submitted, never before', () => {
  const { gpu, tables, image } = madeTables()
  const one = image()
  one.update()
  const buffer = tables.buffer!
  tables.dispose()
  assert.equal(tables.buffer, undefined, 'none to bind from then on')
  assert.ok(!gpu.destroyed.includes(buffer as never), 'alive while the image may still bind it')
  one.submit()
  assert.ok(gpu.destroyed.includes(buffer as never), 'destroyed once it is submitted')
})
