// A frame whose cut finds its tables made again (`../../geometry/dag/queueGrowth.ts`,
// `tablesRemade`) draws its image on those in place, as any frame: it says it drew only as it drew,
// begins a temporal frame only for an image, and the next image measures each placement's motion
// from the pose the last image drew. Its cut waited on them: the frame drew no image yet said
// `drawn`, took its poses as drawn (`render.ts`, `posesDrawn`) and began a temporal frame
// (`../loop/hold.ts`, `beginTaaFrame`), and the next image measured the motion from a pose no image
// showed — a moving object smeared one image after each list its content outgrew as it streamed in
// (#1598). The red quad on a prepared runtime over the kit's device, moved along x at each frame;
// its lists asked caps that lay their flags out anew, as a setting does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { along, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from './render.ts'
import { setWebgpuTransforms } from './transform.ts'
import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import { WORLD_TABLE } from '../../geometry/dag/worlds/worldTable.ts'
import { cutListCaps } from '../../geometry/dag/lists/cutListCaps.ts'
import { fromF64Words } from '../../../../math/src/float/bits.ts'
import type { FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import type { FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** The verdicts of a frame whose image the display shows (`FrameMetrics.frameVerdict`). */
const SHOWN: ReadonlySet<FrameVerdict> = new Set(['drawn', 'swapped', 'noiseFinal'])

/** The copies `gpu` ran into the camera cut's readback slots (`../../geometry/dag/mainReadbacks.ts`). */
const readbacksOf = (gpu: { copies: readonly { to: GPUBuffer }[] }) =>
  gpu.copies.filter(({ to }) => to.label === 'Trillion3D DAG readback slot').length

test('a frame whose cut finds its tables made again draws on those in place: drawn as it says, a temporal frame for its image, the next image measuring the motion from the last pose drawn', async (t) => {
  const fixture = quadScene()
  const { rt, gpu } = await drawnQuad({}, fixture)
  const quad = fixture.source.children[0] as Object3D
  const selection = rt.run.gpuSelection
  const temporal = rt.gpu.temporal?.frame
  assert.ok(selection && temporal, 'the quad is cut, and drawn through its temporal pass')
  /** Where placement 0 stood along x as the poses were last kept: what an image measures its
   *  motion from at its eye (`../../geometry/dag/previousPoses.ts`) — the exact translation, its
   *  first double in its record's `Origin`, high word then low word. Not its `Matrix`'s word 12,
   *  which no cut reads: a move that only translates sends none of the matrix
   *  (`../../geometry/dag/worlds/worlds.ts`, `worldChangedAt`). */
  const keptX = () => {
    const texture = selection.poses.table.texture as unknown as FakeTexture
    const at = recordWordAt(WORLD_TABLE, texture, 'Origin', 0)
    return fromF64Words(texture.words![at], texture.words![at + 1])
  }
  /** A frame with the quad moved to `x`: whether its cut ran — the device recorded an image of it
   *  —, what it says of its image, whether it began a temporal frame, whether its cut was read
   *  back. */
  const frame = (x: number) => {
    setWebgpuTransforms(rt, [quad], along(x))
    const [images, sample, reads] = [gpu.images.length, temporal.stochasticSample, readbacksOf(gpu)]
    renderWebgpuPages(rt, camera())
    return {
      x,
      drew: gpu.images.length > images,
      verdict: rt.run.frameVerdict,
      begun: temporal.stochasticSample > sample,
      read: readbacksOf(gpu) > reads,
    }
  }
  const frames = [frame(0.25)]
  await selection.landed()
  // Caps that hold fewer candidate clusters than its pages: its flags laid out anew before the next
  // cut, as a setting asks — the frames' own ask of the setting's caps left out.
  selection.holdLists({ ...cutListCaps(rt.context), candidates: 2 })
  t.mock.method(selection, 'holdLists', () => {})
  frames.push(frame(0.5))
  // The kept pose follows the images: this one measures from the pose the one before drew.
  assert.equal(keptX(), 0.25, 'the remade frame measures from the pose drawn before it')
  await selection.landed()
  frames.push(frame(0.75))
  const drawn = frames.slice(0, -1).filter(({ drew }) => drew)
  assert.equal(keptX(), drawn.at(-1)?.x, 'the next image measures from the last pose drawn')
  for (const { x, drew, verdict, begun } of frames) {
    assert.equal(SHOWN.has(verdict), drew, `at ${x}: it says it drew as it drew (${verdict})`)
    assert.equal(begun, drew, `at ${x}: a temporal frame begun for an image alone`)
  }
  assert.deepEqual(
    [frames[1].drew, frames[1].read],
    [true, false],
    'drawn on the tables in place, its cut read back by none while they are made again',
  )
})
