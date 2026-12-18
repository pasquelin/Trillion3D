// What is known ahead is made ahead, what arrives later is swapped in: the backdrop's programs hold
// the frames only before the session's first image (`backdropPass`, `askedWhileLoading`). On a
// session's handle, as a page draws, nothing landed beforehand: a backdrop that appears after the
// first image holds no frame while its pass's program and its picture's compile — the image keeps
// the background it had, nothing shown, nothing handed the light, the view drawn on — and shows from
// the frame they landed; a picture of another storage given then is built beside the one shown,
// which shows meanwhile. The same backdrop given before the first image holds the frames for its
// pass's program, as prepare's own do.
import test from 'node:test'
import assert from 'node:assert/strict'
import { texture } from '../../materials/live/index.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { landUntil } from '../../lighting/deferred/swapIn.fixture.ts'
import {
  buildBackdropPicture,
  makeBackdropPicture,
  releaseBackdropPicture,
  releaseSkyBackdrop,
  skyBackdropPending,
} from '../../modules/sky/kit.fixture.ts'
import { floatPicture } from '../../modules/sky/session/kit.fixture.ts'
import { backdropRuntime } from './skyBackdrop.fixture.ts'

const bytes = () => texture.data(new Uint8Array(8 * 2 * 4), 8, 2, 'rgba')

/** The frames `follow` looks at `map` until it shows, the compiles asked landed after each, none
 *  held: what each showed. */
async function untilShown(
  kit: ReturnType<typeof backdropRuntime>,
  map: ReturnType<typeof floatPicture>,
) {
  const views: (GPUTextureView | undefined)[] = []
  for (let frame = 0; frame < 8; frame++) {
    const view = kit.follow({ map })?.view
    views.push(view)
    if (view) return views
    assert.equal(pipelinesCompiling(kit.device), false, `frame ${frame}: none held`)
    assert.equal(skyBackdropPending(kit.rt), true, `frame ${frame}: the view drawn on`)
    await kit.land()
  }
  return views
}

test('a backdrop that appears after the first image holds no frame, nothing landed beforehand: the background it had, then it from the frame its programs land', async () => {
  const kit = backdropRuntime({ session: true })
  noteFirstImage(kit.device)
  const views = await untilShown(kit, floatPicture())
  assert.equal(views[0], undefined, 'its programs compiling: the background it had, no light')
  assert.ok(views.at(-1), 'shown, and lighting, from the frame they landed')
  assert.equal(skyBackdropPending(kit.rt), false, 'at rest')
  releaseSkyBackdrop(kit.rt)
})

test('its pass’s program landing between two images of a still view, the image after it is drawn, and shows it', async () => {
  const kit = backdropRuntime({ session: true })
  noteFirstImage(kit.device)
  const map = floatPicture()
  // The programs that build its picture landed already: the pass's program alone compiles.
  const built = makeBackdropPicture(kit.device, map)
  for (let tries = 0; tries < 8 && !built.built; tries++) {
    buildBackdropPicture(built)
    await kit.land()
  }
  releaseBackdropPicture(kit.device, built)
  assert.equal(kit.follow({ map }), undefined, 'its pass’s program compiling')
  await kit.land()
  assert.equal(skyBackdropPending(kit.rt), true, 'landed since the last image: the next one drawn')
  assert.ok(kit.follow({ map }), 'shown by it')
  assert.equal(skyBackdropPending(kit.rt), false, 'at rest')
  releaseSkyBackdrop(kit.rt)
})

test('a picture of another storage given after the first image is built beside the one shown, which shows meanwhile, no frame held', async () => {
  const kit = backdropRuntime({ session: true })
  noteFirstImage(kit.device)
  const first = (await untilShown(kit, bytes())).at(-1)
  assert.ok(first, 'the first picture shown')
  const map = floatPicture()
  const shown = kit.follow({ map })
  assert.equal(shown?.view, first, 'the next one building: the one shown stays')
  assert.equal(pipelinesCompiling(kit.device), false, 'no frame held for its programs')
  let frames = 0
  while (kit.follow({ map })?.view === first && frames++ < 8) await kit.land()
  assert.notEqual(kit.follow({ map })?.view, first, 'the new one from the frame it was built')
  releaseSkyBackdrop(kit.rt)
})

test('the same backdrop given before the first image holds the frames for its pass’s program, as prepare does', async () => {
  const kit = backdropRuntime({ session: true })
  const map = floatPicture()
  assert.equal(kit.follow({ map }), undefined, 'its programs compiling')
  assert.equal(pipelinesCompiling(kit.device), true, 'the first image waits for it')
  await landUntil(kit.land, () => kit.follow({ map }), 8)
  assert.equal(pipelinesCompiling(kit.device), false)
  assert.ok(kit.follow({ map }), 'shown once it landed')
  releaseSkyBackdrop(kit.rt)
})
