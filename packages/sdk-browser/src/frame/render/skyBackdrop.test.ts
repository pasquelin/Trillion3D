// The backdrop in the frame: shown once its chain is built, a written picture or a turn shown at once —
// the image and the sky light read the same, the light at its capture's pace —; another picture built
// beside the one shown, which shows and lights until it is built (a swap: never dark, never a freed
// view); a refused picture said once, drawn nothing; a disposed texture let go until written again; a
// hidden backdrop keeping its picture; its program asked as it appears; nothing allocated at rest;
// without a backdrop nothing held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { getHeapStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { texture } from '../../materials/live/index.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { resolveBackdrop } from '../../../../sdk-core/src/modules/sky/backdrop.ts'
import { resolveSky } from '../../../../sdk-core/src/modules/sky/descriptor.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/quality.ts'
import { skyLightSource } from '../../../../sdk-core/src/modules/sky/skyLight.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import {
  followSkyBackdrop,
  releaseSkyBackdrop,
  skyBackdropPending,
  skyOfLight,
} from './skyBackdrop.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A runtime of what the backdrop reads: the frame's number, its device, what is said. */
function runtime() {
  const gpu = gatedDevice(BACKEND)
  const said: string[] = []
  const run = { frame: 0 }
  const rt = {
    run,
    gpu: { device: gpu.device },
    diag: { diagnosticFailure: (code: string) => said.push(code) },
  } as unknown as WebgpuPagesRuntime
  /** One image's look at the part of `fields`, or at none. */
  const follow = (fields: Record<string, unknown> | undefined) => {
    run.frame++
    return followSkyBackdrop(rt, gpu.device, fields && resolveBackdrop(fields))
  }
  return { rt, said, follow, ...gpu }
}

const floats = (width = 4, height = 2) =>
  texture.data(new Float32Array(width * height * 4), width, height, 'rgba32f')

/** A picture element, loading until `complete` is set. */
const loadingImage = () => ({ complete: false, naturalWidth: 0, width: 4, height: 2 })

test('a written picture or a turn shows at once, and the light reads what the image shows', async () => {
  const { rt, follow, land } = runtime()
  const map = floats()
  assert.equal(follow({ map }), undefined, 'its programs compiling: nothing shown, no light')
  assert.equal(skyBackdropPending(rt), true, 'and the view drawn on')
  await land()
  const first = follow({ map })!
  assert.ok(first)
  assert.equal(skyBackdropPending(rt), false, 'built')
  assert.equal(follow({ map }), first, 'the same object while it shows the same')
  map.needsUpdate = true
  assert.equal(skyBackdropPending(rt), true, 'the device holds an older picture')
  const written = follow({ map })!
  assert.notEqual(written.version, first.version, 'shown, and handed the light, at once')
  assert.equal(written.view, first.view, 'filled in place')
  assert.equal(follow({ map, rotation: 90 })!.turn[0], 1, 'a turn too')
  releaseSkyBackdrop(rt)
})

test('another picture is built beside the one shown, which shows and lights until it is built', async () => {
  const { rt, device, follow, land, destroyed } = runtime()
  const first = floats()
  follow({ map: first })
  await land()
  const shown = follow({ map: first })!
  const image = loadingImage()
  const next = texture.image(image as never)
  for (let frame = 0; frame < 3; frame++)
    assert.equal(follow({ map: next }), shown, 'the picture before, while the next loads')
  assert.equal(skyBackdropPending(rt), true, 'drawn on meanwhile')
  Object.assign(image, { complete: true, naturalWidth: 4 })
  assert.equal(follow({ map: next }), shown, 'and while its programs compile')
  await land()
  const swapped = follow({ map: next })!
  assert.notEqual(swapped.view, shown.view, 'the next, once built')
  destroyAllRetired(device)
  assert.ok(destroyed.length > 0, 'the picture before let go, after the frames that read it')
  // Another size of the same texture: the same swap, the light never handed a freed view.
  const wider = floats(8, 2)
  follow({ map: wider })
  const before = destroyed.length
  const handed = follow({ map: wider })!
  assert.equal(destroyed.length, before, 'nothing destroyed within the frame that hands it')
  assert.notEqual(handed.view, swapped.view)
  releaseSkyBackdrop(rt)
})

test('with nothing shown before it, a picture not built yet leaves the light its own sky', () => {
  const { follow } = runtime()
  const map = texture.image(loadingImage() as never)
  for (let frame = 0; frame < 3; frame++) assert.equal(follow({ map }), undefined)
  const sky = resolveSky({ skyLight: {}, backdrop: { map } } as never, DEFAULT_SKY_QUALITY)
  assert.equal(skyLightSource(sky.skyLight!), 'backdrop', 'the module asks the picture')
  const held = {}
  const lit = skyOfLight(held, sky, undefined)
  assert.equal(skyLightSource(lit.skyLight!), 'realTime', 'none handed: the light captures the air')
  assert.equal(skyOfLight(held, sky, undefined), lit, 'one object a sky')
  assert.equal(skyOfLight(held, sky, {} as never), sky, 'a picture handed: its own')
})

test('a refused picture is said once and gives no light; no backdrop holds nothing', async () => {
  const { rt, said, follow, land } = runtime()
  const wrong = texture.data(new Uint8Array(32), 4, 2, 'rgba32f')
  for (let frame = 0; frame < 3; frame++) assert.equal(follow({ map: wrong }), undefined)
  assert.deepEqual(said, ['sky-backdrop-picture-refused'])
  const map = floats()
  follow({ map })
  await land()
  assert.ok(follow({ map }))
  assert.equal(follow(undefined), undefined)
  assert.equal(skyBackdropPending(rt), false, 'nothing held')
  assert.equal(follow({ map: texture.image(null as never) }), undefined, 'absent: refused')
  assert.deepEqual(said, ['sky-backdrop-picture-refused', 'sky-backdrop-picture-refused'])
})

test('a disposed texture is let go, shown nothing, until it is written again', async () => {
  const { rt, device, follow, land, destroyed } = runtime()
  const map = floats()
  follow({ map })
  await land()
  assert.ok(follow({ map }))
  const before = destroyed.length
  map.dispose()
  assert.equal(follow({ map }), undefined, 'given back')
  destroyAllRetired(device)
  assert.ok(destroyed.length > before, 'its picture destroyed after the frames that read it')
  assert.equal(follow({ map }), undefined, 'not sent again for nothing')
  map.needsUpdate = true
  assert.ok(follow({ map }), 'written: shown again')
  releaseSkyBackdrop(rt)
})

test('a picture disposed while it loads asks no view drawn on: nothing shows, nothing is owed', async () => {
  const { rt, device, follow, land, destroyed } = runtime()
  const map = texture.image({ ...loadingImage(), complete: true, naturalWidth: 4 } as never)
  follow({ map })
  await land()
  assert.ok(follow({ map }))
  map.image = loadingImage()
  map.needsUpdate = true
  assert.ok(follow({ map }), 'the picture before, while the new one loads')
  assert.equal(skyBackdropPending(rt), true, 'drawn on while it loads')
  const before = destroyed.length
  map.dispose()
  for (let frame = 0; frame < 3; frame++) assert.equal(follow({ map }), undefined)
  assert.equal(skyBackdropPending(rt), false, 'disposed: no image owed')
  destroyAllRetired(device)
  assert.ok(destroyed.length > before, 'its picture let go')
  releaseSkyBackdrop(rt)
})

test('the next picture disposed lets go of the one held too: a barred map holds nothing', async () => {
  const { rt, device, follow, land, destroyed } = runtime()
  const first = floats()
  follow({ map: first })
  await land()
  const shown = follow({ map: first })!
  // Bytes: another chain, whose programs still compile, built beside the one shown.
  const next = texture.data(new Uint8Array(8 * 2 * 4), 8, 2, 'rgba')
  assert.equal(follow({ map: next })?.view, shown.view, 'the one held shows meanwhile')
  assert.equal(skyBackdropPending(rt), true, 'the next under way')
  const before = destroyed.length
  next.dispose()
  assert.equal(follow({ map: next }), undefined, 'nothing shown')
  assert.equal(skyBackdropPending(rt), false)
  destroyAllRetired(device)
  assert.ok(destroyed.length >= before + 2, 'both pictures let go, the one held of another map too')
  releaseSkyBackdrop(rt)
})

test('a hidden backdrop keeps its picture on the device, and shows it again sending nothing', async () => {
  const { rt, device, follow, land, textures, destroyed } = runtime()
  const map = floats()
  follow({ map })
  await land()
  const shown = follow({ map })!
  const made = textures.length,
    gone = destroyed.length
  for (let frame = 0; frame < 3; frame++)
    assert.equal(follow({ map, visible: false }), undefined, 'neither drawn nor lighting')
  assert.equal(skyBackdropPending(rt), false)
  destroyAllRetired(device)
  assert.equal(destroyed.length, gone, 'its picture kept')
  assert.equal(follow({ map })!.view, shown.view, 'shown again')
  assert.equal(textures.length, made, 'nothing made, nothing sent')
  releaseSkyBackdrop(rt)
})

test('its program is asked as the backdrop appears, compiled while its picture loads', () => {
  const { follow, compiled } = runtime()
  follow({ map: texture.image(loadingImage() as never) })
  assert.equal(compiled.async, 1, 'the image behind the surfaces, before any picture went up')
})

test('a backdrop at rest allocates nothing an image', async () => {
  const { rt, device, follow, land } = runtime()
  const map = floats(),
    part = resolveBackdrop({ map, rotation: 30 })!
  follow({ map })
  await land()
  assert.ok(followSkyBackdrop(rt, device, part))
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  let least = Infinity
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < 20_000; i++) followSkyBackdrop(rt, device, part)
    gc()
    const before = getHeapStatistics().used_heap_size
    for (let i = 0; i < 10_000; i++) followSkyBackdrop(rt, device, part)
    least = Math.min(least, getHeapStatistics().used_heap_size - before)
  }
  assert.ok(least < 50_000, `${least} bytes over ten thousand images`)
  releaseSkyBackdrop(rt)
})

test('a backdrop at rest reads no size of its picture an image', async () => {
  const { rt, device, follow, land } = runtime()
  const map = floats(),
    part = resolveBackdrop({ map })!
  follow({ map })
  await land()
  assert.ok(followSkyBackdrop(rt, device, part))
  const image = map.image as { width: number }
  let reads = 0
  const width = image.width
  Object.defineProperty(image, 'width', { get: () => (reads++, width) })
  for (let frame = 0; frame < 10; frame++) followSkyBackdrop(rt, device, part)
  assert.equal(reads, 0, 'nothing looked at past its version')
  map.needsUpdate = true
  followSkyBackdrop(rt, device, part)
  assert.ok(reads > 0, 'a write is looked at')
  releaseSkyBackdrop(rt)
})
