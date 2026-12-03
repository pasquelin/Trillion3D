// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLOUD_SHADOW_BLOCK } from '../../../lighting/atmosphere/cloudShadowRead.ts'
import { wordViews } from '../../../gpu/core/wordViews.ts'
import {
  cloudShadowSetOf,
  createCloudShadowHeld,
  encodeCloudShadows,
  type CloudShadowParts,
  type CloudShadowRunInput,
} from './shadowRunLight.ts'

// The set the clouds' shadow maps hand their lookups is held by the run: an image over the same
// maps hands the same set, its frames written in place, allocating nothing, where each image made
// the maps' list and a set. A set's maps never change under it: other maps are another set, and an
// image whose map alternates between two histories finds its own of the last two.

const view = (name: string) => ({ label: name }) as unknown as GPUTextureView
const none = view('none')

/** A run's parts over no device: no map is asked, so no pass is encoded. */
function partsOf() {
  return {
    occlusion: { release() {} },
    release() {},
    none,
    lookup: {} as GPUSampler,
    block: {
      buffer: {} as GPUBuffer,
      words: wordViews(new ArrayBuffer(CLOUD_SHADOW_BLOCK.words * 4)),
      send() {},
    },
    held: createCloudShadowHeld(none),
  } as unknown as CloudShadowParts
}

const encoder = {} as GPUCommandEncoder
const input = {
  part: { quality: { cloudShadowMap: false } },
  lights: [undefined, undefined],
  eye: [0, 100, 0],
} as unknown as CloudShadowRunInput

test("an image over the same maps hands the set held, another map's another set", () => {
  const parts = partsOf()
  const first = encodeCloudShadows(parts, encoder, input)
  assert.equal(encodeCloudShadows(parts, encoder, input), first, 'the same set')
  assert.deepEqual(first.maps, [none, none], 'the stand-in where no light has a map')
  assert.equal(first.camera, input.eye)
  const a = view('a'),
    b = view('b')
  const overA = cloudShadowSetOf(parts, a, none, none)
  assert.notEqual(overA, first, 'another map: another set')
  const overB = cloudShadowSetOf(parts, b, none, none)
  assert.equal(cloudShadowSetOf(parts, a, none, none), overA, 'the history before finds its own')
  assert.equal(cloudShadowSetOf(parts, b, none, none), overB)
  assert.deepEqual(overB.maps, [b, none], "a set's maps never change under it")
})

test("an image of the clouds' shadow maps hands its set allocating nothing", () => {
  const parts = partsOf()
  const image = () => void encodeCloudShadows(parts, encoder, input)
  image()
  const bytes = grown(image, [encodeCloudShadows, cloudShadowSetOf])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
