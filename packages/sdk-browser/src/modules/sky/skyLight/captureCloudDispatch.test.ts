// The sky light's capture traces the clouds of the faces a frame draws in one compute pass and one
// dispatch, a slice of threads a face, before the faces' passes, each of which lays its own layer
// of the clouds; one frame and one trace block serve the faces, the faces' block holds the
// dispatch's first face and each face's matrix, and no depth is written, which the capture reads
// none of. A face a dispatch, into one texture its composition read, made each face's trace wait
// for the face before it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { resolveCloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../../sdk-core/src/modules/sky/quality.ts'
import { airlessAirOf } from '../../../lighting/atmosphere/airless.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createFogStandIns } from '../../../lighting/fog/read.ts'
import { materialEntries } from '../clouds/materialEntries.fixture.ts'
import { CLOUD_FACES_LAYOUT, CLOUD_TRACE_BINDING } from '../clouds/traceLayout.ts'
import { cloudsCompiled } from './captureClouds.ts'
import { createFaceDrawer } from './captureFaces.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import { faceCamera } from './faces.ts'
import { CUBE_FACES } from './layout.ts'
import { createSkyLightPipelines } from './pipelines.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import { createSkyLightTargets } from './targets.ts'

/** A turn of the loop the programs compile in. */
const settle = () => new Promise((done) => setImmediate(done))

/** The labels of the pass that traces the faces' clouds and of a face's (`captureFaces.ts`). */
const TRACED = 'Trillion3D sky light clouds'
const FACE = 'Trillion3D sky light face'
const WHITE = [1, 1, 1]
const POSITION = [3, 1.7, -40] as const
/** A cube of 32 texels a side, its clouds traced at 16: two groups of threads a side. */
const WIDTH = 32
const CLOUD_SIDE = 16

/** A capture's faces over a recording device, the clouds of the default part in them, the lower
 *  hemisphere laid with them, once the trace and the composition are compiled. */
async function setUp() {
  const kit = fakeDevice()
  const { device } = kit
  const made = createSkyLightPipelines(device, () => {}, DEFAULT_AIR_SHAPE)
  const t = createSkyLightTargets(device, made, WIDTH, CLOUD_SIDE)
  const base = skyLightInput(device, {})
  const blueNoise = device
    .createTexture({
      size: { width: 4, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const input = {
    ...base,
    width: WIDTH,
    position: POSITION,
    atmosphere: false,
    fogShown: false,
    part: { ...base.part, light: { ...base.part.light, lowerHemisphereIsSolidColor: true } },
    air: { ...base.air!, volumes: airlessAirOf(device).volumes },
    fog: createFogStandIns(device).read,
    clouds: {
      part: resolveCloudPart({}, DEFAULT_SKY_QUALITY),
      material: materialEntries(device).material,
      blueNoise,
      time: 0,
      air: { airPresent: true, lightScales: [WHITE, WHITE] },
    },
  } as unknown as SkyLightInputs
  const ready = () => cloudsCompiled(made, input) && made.pipelines.compose.ready
  for (let tries = 0; tries < 40 && !ready(); tries++) await settle()
  assert.ok(ready(), 'the trace and the composition compiled')
  return { kit, t, input, faces: createFaceDrawer(device, made) }
}

/** A bind group's resource at `binding`. */
const resourceAt = (group: unknown, binding: number) => {
  const entries = [...(group as GPUBindGroupDescriptor).entries]
  return entries.find((entry) => entry.binding === binding)?.resource
}

/** The texture a view of the kit names, beside the view's own descriptor (`fakeResources.ts`). */
type KitView = GPUTextureViewDescriptor & { texture: { depthOrArrayLayers: number } }

test('the clouds of a frame’s faces are traced in one dispatch, a slice a face, before each face lays its own layer', async () => {
  const { kit, t, input, faces } = await setUp()
  const colour = t.cloudViews.colour as unknown as KitView
  assert.deepEqual([colour.dimension, colour.texture.depthOrArrayLayers], ['2d-array', CUBE_FACES])
  // A sliced frame's two faces, then a whole cube's six.
  for (const [first, end, withSky] of [
    [2, 4, false],
    [0, CUBE_FACES, true],
  ] as const) {
    const count = end - first
    const passes = kit.computePasses.length,
      draws = kit.draws.length,
      writes = kit.writes.length
    kit.commands.length = 0
    faces.draw(kit.device.createCommandEncoder(), t, first, end, withSky, true, input)
    const opened = kit.commands.filter(
      (name) => name === `compute ${TRACED}` || name === `render ${FACE}`,
    )
    assert.deepEqual(
      opened,
      [`compute ${TRACED}`, ...Array<string>(count).fill(`render ${FACE}`)],
      `faces ${first} to ${end}: the trace first, then each face`,
    )
    const [traced] = kit.computePasses.slice(passes).filter(({ label }) => label === TRACED)
    assert.deepEqual(commandArgs(traced.commands, 'dispatchWorkgroups'), [[2, 2, count]])
    // The trace's group binds every face's layer of the colour, no depth, and the faces' block.
    const cloud = commandArgs(traced.commands, 'setBindGroup').find(([index]) => index === 1)![1]
    assert.equal(resourceAt(cloud, CLOUD_TRACE_BINDING.colour), t.cloudViews.colour)
    assert.equal(resourceAt(cloud, CLOUD_TRACE_BINDING.depth), undefined)
    assert.deepEqual(resourceAt(cloud, CLOUD_TRACE_BINDING.faces), {
      buffer: t.blocks.faces,
      size: CLOUD_FACES_LAYOUT.words * 4,
    })
    // One air's frame and one trace block for every face of the dispatch.
    const written = kit.writes.slice(writes)
    for (const block of [t.blocks.frame, t.blocks.trace])
      assert.deepEqual(
        written.filter(({ buffer }) => buffer === block).map(({ offset }) => offset),
        [0],
      )
    // The faces' block: the first face and each face's matrix in its slot.
    const [held] = written.filter(({ buffer }) => buffer === t.blocks.faces)
    const bytes = held.data as Uint8Array
    const floats = new Float32Array(bytes.buffer, bytes.byteOffset, CLOUD_FACES_LAYOUT.words)
    const { at } = CLOUD_FACES_LAYOUT
    assert.equal(new Uint32Array(floats.buffer, floats.byteOffset, floats.length)[at.first], first)
    for (let face = first; face < end; face++) {
      const from = at.inverseView + 16 * face
      assert.deepEqual(
        [...floats.subarray(from, from + 16)],
        [...faceCamera(face, POSITION).inverseViewProj],
        `face ${face}’s matrix`,
      )
    }
    // Each face's pass lays its own layer of the clouds.
    const laid = kit.draws
      .slice(draws)
      .filter(({ fragment }) => fragment === 'composeFaceMain')
      .map(({ groups }) => resourceAt(groups[0], 0) as unknown as KitView)
    assert.deepEqual(
      laid.map((view) => [view.dimension, view.baseArrayLayer, view.arrayLayerCount]),
      Array.from({ length: count }, (_, slice) => ['2d', first + slice, 1]),
    )
    assert.ok(
      laid.every((view) => view.texture === colour.texture),
      'of the traced colour',
    )
  }
})
