// The objects of a world that clear its grass: `auto` where fixed and opaque, `clear` always,
// `keep` never; hidden ones, see-through ones, moving ones and the engine's own none; a model
// looked at in O(1) at an image, a new shape where it changed alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import type { Geometry } from '../../../../../../sdk-core/src/world/geometry/geometry.ts'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { assignOffsetSwitches } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { markInternal } from '../../../../../../sdk-core/src/world/object/internalNode.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { createUndersideObjects } from './undersideObjects.ts'
import { EngineError } from '../../../../../../sdk-core/src/contracts/cache.ts'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { InstancedMesh } from '../../../../../../sdk-core/src/world/object/instancedMesh.ts'
import { Matrix4 } from '../../../../../../sdk-core/src/world/math/matrix4.ts'
import { families } from '../../../../session/host/families.ts'
import { registerWorld } from '../../../../session/world/session.ts'
import { createWorldSettings } from '../../../../session/world/settings.ts'
import type { WorldParts } from '../../../../session/world/worldParts.ts'
import { placedCopies } from '../../../../session/world/models/modelCopies.fixture.ts'
import { foliageDrawnIn } from '../../../foliage/world/engine.ts'
import { turnFoliage } from '../../../foliage/kit.fixture.ts'

let rank = 0

/** A model standing at x `x`, of one unit triangle, wearing `surface` (opaque by default). */
function model(x: number, surface = material.meshStandard({})) {
  const source = new Mesh(undefined, surface)
  const node = {
    index: rank++,
    _alive: true,
    visible: true,
    parent: null,
    _worldVersion: 1,
    materials: [],
    matrixWorld: { elements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]) },
    record: { scene: { source } },
    surface: async () => ({
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
      indices: Uint32Array.from([0, 1, 2]),
    }),
  }
  return node as unknown as LoadedModel & { _worldVersion: number; visible: boolean }
}

/** The surfaces' reads landed. */
const landed = () => new Promise((done) => setTimeout(done, 0))

/** `objects`' sets after their surfaces landed: the x of each shape of `auto` and of `clear`. */
async function setsOf(models: LoadedModel[]) {
  const objects = createUndersideObjects()
  objects.update(models)
  await landed()
  objects.update(models)
  const xs = (set: typeof objects.auto) => set.shapes.map((s) => s.placements[12]).sort()
  return { objects, auto: xs(objects.auto), clear: xs(objects.clear) }
}

test('auto clears where fixed and opaque, clear always, keep never', async () => {
  const plain = model(0),
    cleared = model(1, material.meshStandard({ transparent: true, opacity: 0.4 })),
    kept = model(2),
    glass = model(3, material.meshStandard({ transparent: true, opacity: 0.4 })),
    cutout = model(4, material.meshStandard({ alphaTest: 0.5 })),
    moving = model(5)
  assignOffsetSwitches(cleared, { grassUnder: 'clear' })
  assignOffsetSwitches(kept, { grassUnder: 'keep' })
  assignOffsetSwitches(moving, { mobility: 'movable' })
  const { auto, clear } = await setsOf([plain, cleared, kept, glass, cutout, moving])
  assert.deepEqual(auto, [0, 1], 'auto: the plain rock, and the one set clear')
  assert.deepEqual(clear, [1], 'clear alone: the one set clear, see-through as it is')
})

test('hidden objects and the engine’s own clear nothing', async () => {
  const hidden = model(0),
    own = model(1)
  hidden.visible = false
  markInternal(own as never)
  const { auto } = await setsOf([hidden, own, model(2)])
  assert.deepEqual(auto, [2])
})

test('an image where no model changed changes nothing; a moved model gets a new shape alone', async () => {
  const a = model(0),
    b = model(1)
  const { objects } = await setsOf([a, b])
  const [first, second] = objects.auto.shapes,
    revision = objects.auto.revision
  assert.equal(objects.update([a, b]), false)
  assert.equal(objects.auto.revision, revision)
  b._worldVersion++
  ;(b.matrixWorld.elements as Float64Array)[12] = 7
  assert.equal(objects.update([a, b]), true)
  assert.equal(objects.auto.revision, revision + 1)
  assert.ok(objects.auto.shapes.includes(first), 'the still one kept as it was')
  assert.ok(!objects.auto.shapes.includes(second), 'the moved one made anew')
  // A switch set to keep takes it out; a model gone takes it out too.
  assignOffsetSwitches(a, { grassUnder: 'keep' })
  objects.update([a, b])
  assert.equal(objects.auto.shapes.length, 1)
  objects.update([])
  assert.equal(objects.auto.shapes.length, 0)
})

/** A page's mesh of `geometry` standing at x `x`, wearing `surface`, its world read. */
function pageMesh(x: number, shape: Geometry, surface = material.meshStandard({})) {
  const mesh = new Mesh(shape, surface)
  mesh.position.set(x, 0, 0)
  mesh.updateMatrixWorld()
  return mesh
}

test("a page's mesh clears by its drawn triangles, read once a geometry's version, fixed and opaque as a model", async () => {
  const slab = geometry.box(2, 0.2, 2),
    plain = pageMesh(0, slab),
    glass = pageMesh(4, slab, material.meshStandard({ transparent: true, opacity: 0.4 })),
    moving = pageMesh(8, slab)
  assignOffsetSwitches(moving, { mobility: 'movable' })
  const objects = createUndersideObjects()
  objects.update([], [plain, glass, moving])
  assert.deepEqual(
    objects.auto.shapes.map((s) => s.placements[12]),
    [0],
    'the plain slab alone',
  )
  const [shape] = objects.auto.shapes
  assert.equal(shape.positions, slab.attributes.position.array, 'its positions read, not copied')
  assert.equal(shape.indices.length, slab.index!.array.length)
  assert.deepEqual(Array.from(shape.box), [-1, -0.1, -1, 1, 0.1, 1])
  // An image where nothing changed reads nothing again.
  assert.equal(objects.update([], [plain, glass, moving]), false)
  // Its geometry written: a new shape, read again.
  slab.translate(0, 1, 0)
  assert.equal(objects.update([], [plain, glass, moving]), true)
  assert.notEqual(objects.auto.shapes[0], shape)
  assert.equal(objects.auto.shapes[0].box[1], 0.9)
})

test('a material made see-through on a still object is heard at the next image, and made opaque again', async () => {
  const surface = material.meshStandard({}),
    mesh = pageMesh(0, geometry.box(1, 1, 1), surface)
  const rock = model(2)
  ;(rock as unknown as { _dressVersion: number })._dressVersion = 0
  const { objects } = await setsOf([rock])
  objects.update([rock], [mesh])
  assert.equal(objects.auto.shapes.length, 2)
  surface.transparent = true
  assert.equal(objects.update([rock], [mesh]), true, "the mesh's material written in place")
  assert.equal(objects.auto.shapes.length, 1)
  surface.transparent = false
  objects.update([rock], [mesh])
  assert.equal(objects.auto.shapes.length, 2, 'opaque again')
  // A model's dress written (`setMaterial`, or a worn material written in place): told by its
  // version, read at the next image.
  const dress = rock as unknown as { _dressVersion: number; record: { scene: { source: Mesh } } }
  ;(dress.record.scene.source.material as { transparent: boolean }).transparent = true
  dress._dressVersion++
  assert.equal(objects.update([rock], [mesh]), true, "the model's dress written")
  assert.equal(objects.auto.shapes.length, 1)
})

/** A model of one unit triangle at x `x` under `scene`, whose surface the foliage module of the
 *  world of settings `settings` reads (refused while it is off), refused also for its first
 *  `failures` asks; `asks` counts them. */
function modelIn(scene: object, settings: object, x = 0, failures = 0) {
  const node = model(x) as LoadedModel & { parent: object; asks: number }
  node.parent = scene
  node.asks = 0
  node.surface = async () => {
    node.asks++
    if (!foliageDrawnIn(settings as never)) throw new Error('MODULE_OFF')
    if (node.asks <= failures) throw new Error('MODEL_SURFACE')
    return {
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
      indices: Uint32Array.from([0, 1, 2]),
    } as never
  }
  return node
}

/** A scene of a world, its settings, its foliage module on. */
function worldScene() {
  const scene = { visible: true, parent: null },
    settings = {}
  const parts = { switches: { settings } } as unknown as WorldParts
  registerWorld(
    { scene },
    { session: () => null, last: () => null, awaitPages: async () => {}, parts },
  )
  return { scene, settings }
}

/** `objects` brought level with `models` for `images` images, the reads landing between them. */
async function images(
  objects: ReturnType<typeof createUndersideObjects>,
  models: LoadedModel[],
  count: number,
) {
  for (let k = 0; k < count; k++) {
    objects.update(models)
    await landed()
  }
  objects.update(models)
}

test('a surface refused once is asked again, ever more seldom while it is refused', async () => {
  const { scene, settings } = worldScene()
  const rock = modelIn(scene, settings, 0, 3)
  const objects = createUndersideObjects()
  await images(objects, [rock], 40)
  assert.equal(objects.auto.shapes.length, 1, 'read at its fourth ask')
  assert.equal(rock.asks, 4)
  const never = modelIn(scene, settings, 1, Infinity)
  await images(objects, [never], 200)
  assert.ok(never.asks > 3 && never.asks < 12, `asked ${never.asks} times over 200 images`)
})

test('the foliage module off clears nothing, and a model is read again once it runs', async () => {
  const { scene, settings } = worldScene()
  turnFoliage(settings as never, false)
  const rock = modelIn(scene, settings)
  const objects = createUndersideObjects()
  await images(objects, [rock], 3)
  assert.equal(objects.auto.shapes.length, 0, 'off at its first look')
  const asked = rock.asks
  await images(objects, [rock], 50)
  assert.equal(rock.asks, asked, 'not asked again while the module stays off')
  turnFoliage(settings as never, true)
  await images(objects, [rock], 1)
  assert.equal(objects.auto.shapes.length, 1, 'read once it runs')
  turnFoliage(settings as never, false)
  objects.update([rock])
  assert.equal(objects.auto.shapes.length, 0, 'its surface let go as the module stops')
  turnFoliage(settings as never, true)
  await images(objects, [rock], 1)
  assert.equal(objects.auto.shapes.length, 1, 'read again as it runs again')
})

test('a material of a list replaced in place is heard', () => {
  const box = geometry.box(1, 1, 1)
  const list = [material.meshStandard({}), material.meshStandard({})]
  const mesh = new Mesh(box, list)
  mesh.updateMatrixWorld()
  const objects = createUndersideObjects()
  objects.update([], [mesh])
  assert.equal(objects.auto.shapes.length, 1)
  list[0] = material.meshStandard({ transparent: true, opacity: 0.4 })
  assert.equal(objects.update([], [mesh]), true)
  assert.equal(objects.auto.shapes.length, 0, 'see-through now')
})

test('a body that moves set on a still object, or above it, takes it out', () => {
  const holder = new Group(),
    mesh = pageMesh(0, geometry.box(1, 1, 1)),
    other = pageMesh(3, geometry.box(1, 1, 1))
  holder.add(other)
  holder.updateMatrixWorld(true)
  const objects = createUndersideObjects()
  objects.update([], [mesh, other])
  assert.equal(objects.auto.shapes.length, 2)
  const kept = objects.auto.shapes.find((s) => s.placements[12] === 3)
  mesh.physics = 'dynamic'
  assert.equal(objects.update([], [mesh, other]), true)
  assert.equal(objects.auto.shapes.length, 1, 'its own body')
  assert.equal(objects.auto.shapes[0], kept, 'the other kept as it was')
  holder.physics = { type: 'kinematic', shape: { type: 'box', halfExtents: [1, 1, 1] } }
  objects.update([], [mesh, other])
  assert.equal(objects.auto.shapes.length, 0, 'a body above it')
  mesh.physics = 'static'
  objects.update([], [mesh, other])
  assert.equal(objects.auto.shapes.length, 1, 'static again')
})

test('a placement hidden clears nothing, and clears again once shown', () => {
  const mesh = new InstancedMesh(geometry.box(1, 1, 1), material.meshStandard({}), 3)
  for (let at = 0; at < 3; at++) mesh.setMatrixAt(at, new Matrix4().makeTranslation(4 * at, 0, 0))
  mesh.updateMatrixWorld()
  const objects = createUndersideObjects()
  const xs = () => {
    const [shape] = objects.auto.shapes
    return shape ? Array.from({ length: shape.count }, (_, c) => shape.placements[16 * c + 12]) : []
  }
  objects.update([], [mesh])
  assert.deepEqual(xs(), [0, 4, 8])
  mesh.setVisibleAt(1, false)
  assert.equal(objects.update([], [mesh]), true)
  assert.deepEqual(xs(), [0, 8])
  for (let at = 0; at < 3; at++) mesh.setVisibleAt(at, false)
  objects.update([], [mesh])
  assert.equal(objects.auto.shapes.length, 0, 'none shown')
  mesh.setVisibleAt(1, true)
  objects.update([], [mesh])
  assert.deepEqual(xs(), [4])
})

test('the copies the foliage density leaves out clear nothing, as they are not drawn', async () => {
  await families.modelCopies.load()
  const { copies } = placedCopies(8)
  const settings = createWorldSettings()
  const parts = { switches: { settings } } as unknown as WorldParts
  registerWorld(
    { scene: copies.parent },
    { session: () => null, last: () => null, awaitPages: async () => {}, parts },
  )
  ;(copies as { surface: unknown }).surface = async () => ({
    positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
    indices: Uint32Array.from([0, 1, 2]),
  })
  const objects = createUndersideObjects()
  const drawn = () => objects.auto.shapes[0]?.count ?? 0
  await images(objects, [copies], 1)
  assert.equal(drawn(), 8, 'every copy, scaling with none')
  copies.enableDensityScaling = true
  settings.set('foliageDensityScale', 0, 'quality')
  objects.update([copies])
  assert.equal(drawn(), 0, 'none at a density of 0')
  settings.set('foliageDensityScale', 0.5, 'quality')
  objects.update([copies])
  const { kept } = families.modelCopies.get()!.keptCopies(copies)
  const expected = Array.from({ length: 8 }, (_, at) => at).filter(kept)
  assert.ok(expected.length > 0 && expected.length < 8)
  const [shape] = objects.auto.shapes
  assert.deepEqual(
    Array.from({ length: shape.count }, (_, c) => shape.placements[16 * c + 12]),
    expected,
    'the copies the rows draw, by the same rule',
  )
})

test('a model compiled with no cook is asked no more, but as its module turns or for a new record', async () => {
  const { scene, settings } = worldScene()
  const rock = modelIn(scene, settings)
  rock.surface = async () => {
    rock.asks++
    throw new EngineError('MODEL_SURFACE', 'rock: it was compiled with no physics cook', {
      lasting: true,
    })
  }
  const objects = createUndersideObjects()
  await images(objects, [rock], 2)
  assert.equal(rock.asks, 1)
  for (let k = 0; k < 10_000; k++) objects.update([rock])
  await landed()
  assert.equal(rock.asks, 1, 'none over 10 000 images')
  // An address cut off (CORS, a blocker) is not asked again either.
  const cut = modelIn(scene, settings)
  cut.surface = async () => {
    cut.asks++
    throw new EngineError('RESOURCE_BLOCKED_BY_POLICY', 'tile.bin: cut off', { cutOff: true })
  }
  await images(objects, [cut], 2)
  for (let k = 0; k < 10_000; k++) objects.update([cut])
  assert.equal(cut.asks, 1)
  turnFoliage(settings as never, false)
  await images(objects, [rock], 1)
  turnFoliage(settings as never, true)
  await images(objects, [rock], 1)
  assert.equal(rock.asks, 2, 'asked as the module turned on again, never while off')
  ;(rock as unknown as { record: object }).record = { scene: rock.record.scene }
  await images(objects, [rock], 1)
  assert.equal(rock.asks, 3, 'a new record asked')
})

test('a model drawn by two worlds clears by the word of the foliage module of each', async () => {
  const one = worldScene(),
    two = worldScene()
  const here = modelIn(one.scene, one.settings, 0),
    there = modelIn(two.scene, two.settings, 5)
  ;(there as unknown as { record: object }).record = here.record
  const first = createUndersideObjects(),
    second = createUndersideObjects()
  await images(first, [here], 1)
  await images(second, [there], 1)
  assert.equal(first.auto.shapes.length, 1)
  assert.equal(second.auto.shapes.length, 1)
  turnFoliage(one.settings as never, false)
  first.update([here])
  second.update([there])
  assert.equal(first.auto.shapes.length, 0, 'off in the first world')
  assert.equal(second.auto.shapes.length, 1, 'the second world’s module runs')
  turnFoliage(two.settings as never, false)
  turnFoliage(one.settings as never, true)
  await images(first, [here], 1)
  await images(second, [there], 1)
  assert.equal(first.auto.shapes.length, 1, 'on again in the first')
  assert.equal(second.auto.shapes.length, 0, 'off in the second')
})

test('a file refused with a 401, a 403 or a 404 is asked again, ever more seldom, never given up', async () => {
  const { scene, settings } = worldScene()
  const objects = createUndersideObjects()
  for (const status of [401, 403, 404]) {
    const rock = modelIn(scene, settings)
    rock.surface = async () => {
      rock.asks++
      throw new EngineError('RESOURCE_HTTP_ERROR', `tile.bin: ${status}`, { status })
    }
    // Each image's refusal landed before the next: 12 000 images, the waits doubled to 2 048.
    for (let k = 0; k < 12_000; k++) {
      const asked = rock.asks
      objects.update([rock])
      if (rock.asks !== asked) await landed()
    }
    assert.ok(rock.asks >= 12 && rock.asks <= 16, `${status}: asked ${rock.asks} times`)
  }
})

test('a switch written on any node walks no object up again: a body set alone does', () => {
  const mesh = pageMesh(0, geometry.box(1, 1, 1)),
    other = pageMesh(3, geometry.box(1, 1, 1))
  const objects = createUndersideObjects()
  objects.update([], [mesh])
  // The walks up from the mesh at an image, counted by its parent's reads.
  let reads = 0
  const parentOf = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(Mesh.prototype) as object,
    'parent',
  )!
  Object.defineProperty(mesh, 'parent', {
    configurable: true,
    get() {
      reads++
      return parentOf.get!.call(this)
    },
  })
  objects.update([], [mesh])
  const still = reads
  reads = 0
  other.renderOrder = 7
  assignOffsetSwitches(other, { castShadow: false })
  objects.update([], [mesh])
  assert.equal(reads, still, 'another node written: no walk more')
  reads = 0
  other.physics = 'dynamic'
  objects.update([], [mesh])
  assert.ok(reads > still, 'a body that moves set: walked up again')
})

test('a file refused with another 4xx — a bad request, gone, withheld — is asked no more', async () => {
  const { scene, settings } = worldScene()
  const objects = createUndersideObjects()
  for (const status of [400, 405, 410, 451]) {
    const rock = modelIn(scene, settings)
    rock.surface = async () => {
      rock.asks++
      throw new EngineError('RESOURCE_HTTP_ERROR', `tile.bin: ${status}`, { status })
    }
    await images(objects, [rock], 2)
    for (let k = 0; k < 10_000; k++) objects.update([rock])
    assert.equal(rock.asks, 1, `${status}`)
  }
})

test('a surface held is let go once no world clears by it — its module stopped in each —, kept while one does', async () => {
  const one = worldScene(),
    two = worldScene()
  const here = modelIn(one.scene, one.settings, 0),
    there = modelIn(two.scene, two.settings, 5)
  ;(there as unknown as { record: object }).record = here.record
  const first = createUndersideObjects(),
    second = createUndersideObjects()
  await images(first, [here], 1)
  await images(second, [there], 1)
  assert.equal(here.asks + there.asks, 1, 'read once for the record')
  turnFoliage(one.settings as never, false)
  first.update([here])
  await images(second, [there], 1)
  assert.equal(second.auto.shapes.length, 1, 'the second world clears by it still')
  assert.equal(here.asks + there.asks, 1, 'not read again')
  turnFoliage(two.settings as never, false)
  second.update([there])
  turnFoliage(one.settings as never, true)
  turnFoliage(two.settings as never, true)
  await images(first, [here], 1)
  assert.equal(here.asks + there.asks, 2, 'let go once none cleared by it: read again')
  assert.equal(first.auto.shapes.length, 1)
})

/** A model of `modelIn` refused for good at every ask. */
function refusedIn(scene: object, settings: object) {
  const rock = modelIn(scene, settings)
  rock.surface = async () => {
    rock.asks++
    throw new EngineError('MODEL_SURFACE', 'rock: no cook', { lasting: true })
  }
  return rock
}

test('a turn of the module while a placement is hidden, or between two images, is heard', async () => {
  const { scene, settings } = worldScene()
  const objects = createUndersideObjects()
  const hidden = refusedIn(scene, settings)
  await images(objects, [hidden], 2)
  assert.equal(hidden.asks, 1)
  hidden.visible = false
  turnFoliage(settings as never, false)
  objects.update([hidden])
  turnFoliage(settings as never, true)
  objects.update([hidden])
  hidden.visible = true
  await images(objects, [hidden], 1)
  assert.equal(hidden.asks, 2, 'off then on while hidden: asked as it shows')
  const between = refusedIn(scene, settings)
  await images(objects, [between], 2)
  turnFoliage(settings as never, false)
  turnFoliage(settings as never, true)
  await images(objects, [between], 1)
  assert.equal(between.asks, 2, 'off then on between two images: asked')
})

test('the module of the world is read once an image, not walked up from each model', async () => {
  const { scene, settings } = worldScene()
  const models = [0, 1, 2].map((x) => modelIn(scene, settings, x))
  let reads = 0
  for (const rock of models)
    Object.defineProperty(rock, 'parent', {
      configurable: true,
      get() {
        reads++
        return scene
      },
    })
  const objects = createUndersideObjects()
  await images(objects, models, 1)
  reads = 0
  objects.update(models)
  // Each model walked up once to say it is shown, and one of them once more for its world.
  assert.ok(reads <= models.length + 2, `${reads} reads of a parent`)
})
