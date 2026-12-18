// The objects of a world that clear its grass, refused and let go (`undersideObjects.ts`): a model
// compiled with no cook, drawn by two worlds, a file refused with a 4xx, a switch written on a node, a
// surface held, a turn of the module, the module read once an image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { assignOffsetSwitches } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { createUndersideObjects } from './undersideObjects.ts'
import { EngineError } from '../../../../../../sdk-core/src/contracts/cache.ts'
import { turnFoliage } from '../../../foliage/kit.fixture.ts'
import {
  landed,
  pageMesh,
  modelIn,
  worldScene,
  images,
  refusedIn,
} from './undersideObjects.fixture.ts'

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

/** One model's record drawn in two worlds, each its own objects of the undersides, an image of
 *  each drawn. */
async function oneRecordInTwoWorlds() {
  const one = worldScene(),
    two = worldScene()
  const here = modelIn(one.scene, one.settings, 0),
    there = modelIn(two.scene, two.settings, 5)
  ;(there as unknown as { record: object }).record = here.record
  const first = createUndersideObjects(),
    second = createUndersideObjects()
  await images(first, [here], 1)
  await images(second, [there], 1)
  return { one, two, here, there, first, second }
}

test('a model drawn by two worlds clears by the word of the foliage module of each', async () => {
  const { one, two, here, there, first, second } = await oneRecordInTwoWorlds()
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
  assignOffsetSwitches(other, { castContactShadow: false })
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
  const { one, two, here, there, first, second } = await oneRecordInTwoWorlds()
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
