// A cube capture's face copy reads its block through the one group the cube array's targets
// made over it (`CaptureTargets.groups.copy`), at each face's offset: a capture drawn again makes
// no group of the copy's block.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneCaptureHost } from '../sky/kit.fixture.ts'
import { CUBE_FACES } from '../sky/read/engine.ts'
import { landedCaptures, oneHall as run } from './captureRedo.fixture.ts'

test("a capture's six faces, and a capture drawn again, copy through the one group of the copy's block", async () => {
  const {
    gpu: { device, bindGroups },
    captures,
    failures,
  } = await landedCaptures()
  const lit = device
    .createTexture({
      size: [8, 8],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  let faces = 0
  // A host that draws each face at once and hands it to the copy.
  const host: SceneCaptureHost = {
    captureHdrViews: async ({ copy }) => {
      const encoder = device.createCommandEncoder()
      for (let face = 0; face < CUBE_FACES; face++, faces++)
        copy(encoder, lit, [8, 8], [8, 8], face, undefined)
    },
  }
  const copyGroups = () =>
    bindGroups.filter((group) =>
      Array.from(group.entries).some(
        (entry) =>
          (entry.resource as { buffer?: { label?: string } }).buffer?.label ===
          'Trillion3D cube capture copy blocks',
      ),
    ).length
  assert.equal(captures.due(run), true)
  await captures.run(host)
  captures.recapture()
  assert.equal(captures.due(run), true)
  await captures.run(host)
  assert.deepEqual(failures, [])
  assert.equal(faces, 2 * CUBE_FACES, 'every face copied, twice')
  assert.equal(copyGroups(), 1, "the targets' one group")
  captures.dispose((held) => held.destroy())
})
