// The poll of the surface atlas's placements (`placements.ts`): due only when what it reads moved — a root, a
// surface, a channel, the rays' tracing —, a surface written in place telling its placement what it wears; where
// roots alone were written, see `placementsWritten.test.ts`.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { ImprintRoot } from './placements.ts'
import { cacheOf, disposeMade, placementsOf, root } from './placements.fixture.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { markCasting, nodeCasting } from '../../visibility/shader/castingMark.ts'

afterEach(disposeMade)

test('a sync where no root, surface, channel or tracing moved walks no placement, and one that did reads them', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const shown: ImprintRoot & { hidden?: boolean } = root(0, true)
  const roots = [shown]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1)
  // Written past its home: no number moved, so the sync takes nothing of it.
  shown.hidden = true
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1, 'nothing moved: no placement was walked')
  rootWritten()
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 0, 'the roots moved: the hidden one is taken back')
})

test('a surface written through its home makes the next sync walk the placements, and that one alone', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const surface = { version: 0, transparent: false, emissive: [0, 0, 0] }
  const worn: ImprintRoot & { hidden?: boolean } = { ...root(0, true), worn: { surface } }
  const roots = [worn]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  // A flag written past its home is seen only by a walk: the surface's write is what asks for one.
  worn.hidden = true
  surfaceWritten(surface as unknown as PageSurface)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 0)
  worn.hidden = false
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 0, 'the write was heard once: no walk since')
})

test('a surface written in place tells its placement what it wears now: glass made opaque, a lamp too small lit', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const glass = { version: 0, transparent: true, emissive: [0, 0, 0] }
  const lamp = { version: 0, transparent: false, emissive: [0, 0, 0] }
  // A box of 8 centimetres: under the least face an imprint takes (`surfaceAtlasMeshImprintsMinSize`), over an emissive one's.
  const small = Float64Array.of(-0.04, -0.04, -0.04, 0.04, 0.04, 0.04)
  const roots: ImprintRoot[] = [
    { ...root(0, true), worn: { surface: glass } },
    { ...root(5, true), localBox: small, worn: { surface: lamp } },
  ]
  const told = () => {
    placements.sync(cache, roots, 0, () => 1, true, 0)
    return [...cache.placements.values()].map((held) => [held.opaqueOrMasked, held.emissive])
  }
  assert.deepEqual(
    told(),
    [[false, false]],
    'the glass, translucent; the dark lamp too small to follow',
  )
  const { version } = placements
  glass.transparent = false
  surfaceWritten(glass as unknown as PageSurface)
  assert.deepEqual(told(), [[true, false]], 'the glass made opaque')
  assert.equal(placements.version, version, 'the same placements held')
  lamp.emissive = [1, 1, 1]
  surfaceWritten(lamp as unknown as PageSurface)
  assert.deepEqual(
    told(),
    [
      [true, false],
      [true, true],
    ],
    'the lamp lit, followed',
  )
  assert.ok(placements.version > version, 'one more placement held: the version moved')
})

test('light groups are read again when their count moves, and only then', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const roots = [root(0, true)]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  placements.sync(cache, roots, 0, () => 2, true, 0)
  assert.equal([...cache.placements.values()][0]!.lightGroups, 1, 'the same count: not read')
  placements.sync(cache, roots, 0, () => 2, true, 1)
  assert.equal([...cache.placements.values()][0]!.lightGroups, 2)
})

test('an object that gives no indirect light keeps no imprints, and takes them back once it gives it again', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const node = object.mesh(geometry.box(1, 1, 1))
  node.affectIndirectLighting = false
  const dark: ImprintRoot & { mark?: number } = { ...root(0, true), mark: nodeCasting(node) }
  const roots = [dark, root(5, true)]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1, 'the other object alone')
  node.affectIndirectLighting = true
  markCasting(dark, nodeCasting(node), 0)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 2, 'its mark written: its imprints come')
  node.affectIndirectLighting = false
  markCasting(dark, nodeCasting(node), 0)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1, 'and go')
})

test('a whole read of the roots tells again the placements whose roots changed alone, not those that stand', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  let told = 0
  const worn = () => ({
    surface: {
      version: 0,
      transparent: false,
      get emissive() {
        told++
        return [0, 0, 0]
      },
    },
  })
  const roots = [0, 10, 20].map((x): ImprintRoot => ({ ...root(x, true), worn: worn() }))
  const sync = (epoch: number) => {
    told = 0
    placements.sync(cache, roots, epoch, () => 1, true, 0)
    return told
  }
  const one = sync(0) / 3
  assert.ok(one > 0, 'each placement is told once')
  roots.push({ ...root(30, true), worn: worn() })
  assert.equal(sync(0), one, 'the new one alone')
  assert.equal(sync(1), 0, 'read again as they stood: none')
  assert.equal(cache.placements.size, 4)
})

test('a smaller least face takes in at the next sync the placement it was too small for', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const small = Float64Array.of(-0.04, -0.04, -0.04, 0.04, 0.04, 0.04)
  const roots: ImprintRoot[] = [root(0, true), { ...root(5, true), localBox: small }]
  const sync = () => placements.sync(cache, roots, 0, () => 1, true, 0)
  sync()
  assert.equal(cache.placements.size, 1)
  Object.assign(cache.settings, { surfaceAtlasMeshImprintsMinSize: 5 })
  sync()
  assert.equal(cache.placements.size, 2)
  sync()
  assert.equal(placements.polled, 0, 'once')
})
