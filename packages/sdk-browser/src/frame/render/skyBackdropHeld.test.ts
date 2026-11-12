// What is known ahead is made ahead, what arrives later is swapped in: the backdrop's pass program
// holds the frames only before the session's first image (`backdropPass`, `initialLoad`). A backdrop
// that appears after it, its program slow to compile, holds no frame: the image keeps the background
// it had — nothing shown, nothing handed the light — and the view is drawn on until the program lands,
// the backdrop shown from that frame on. The same backdrop given before the first image holds the
// frames for its program, as prepare's own do.
import test from 'node:test'
import assert from 'node:assert/strict'
import { texture } from '../../materials/live/index.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import {
  buildBackdropPicture,
  makeBackdropPicture,
  releaseBackdropPicture,
} from '../../modules/sky/backdrop/picture.ts'
import { releaseSkyBackdrop, skyBackdropPending } from './skyBackdrop.ts'
import { backdropRuntime } from './skyBackdrop.fixture.ts'

const floats = () => texture.data(new Float32Array(4 * 2 * 4), 4, 2, 'rgba32f')

/** A runtime whose session showed its first image or not (`initialLoad`), the programs that build a
 *  picture of `map`'s storage landed: a backdrop of it builds at once, its pass's program alone
 *  compiling. */
async function runtimeBuilding(map: ReturnType<typeof floats>, initialLoad: boolean) {
  const kit = backdropRuntime()
  Object.assign(kit.rt.run, { initialLoad })
  const picture = makeBackdropPicture(kit.device, map)
  for (let tries = 0; tries < 5 && !picture.built; tries++) {
    buildBackdropPicture(picture)
    await kit.land()
  }
  assert.ok(picture.built, 'the picture builds')
  releaseBackdropPicture(kit.device, picture)
  assert.equal(pipelinesCompiling(kit.device), false, 'nothing compiles yet')
  return kit
}

test('a backdrop that appears after the first image holds no frame: the background it had, then it from the frame its program lands', async () => {
  const map = floats()
  const { rt, device, follow, land } = await runtimeBuilding(map, false)
  assert.equal(follow({ map }), undefined, 'its program compiling: the background it had, no light')
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(skyBackdropPending(rt), true, 'the view drawn on until it lands')
  await land()
  assert.ok(follow({ map }), 'shown, and lighting, from the frame it landed')
  assert.equal(skyBackdropPending(rt), false, 'at rest')
  releaseSkyBackdrop(rt)
})

test('the same backdrop given before the first image holds the frames for its program, as prepare does', async () => {
  const map = floats()
  const { rt, device, follow, land } = await runtimeBuilding(map, true)
  assert.equal(follow({ map }), undefined, 'its program compiling')
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for it')
  await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.ok(follow({ map }), 'shown once it landed')
  releaseSkyBackdrop(rt)
})
