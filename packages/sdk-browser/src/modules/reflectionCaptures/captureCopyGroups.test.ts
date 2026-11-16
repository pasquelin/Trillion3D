// A reflection capture's face copy reads its block through the one group the cube array's targets
// made over it (`CaptureTargets.groups.copy`), at each face's offset: a capture drawn again makes
// no group of the copy's block.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { REFLECTION_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import { resolveReflectionCapture } from '../../../../sdk-core/src/scene/reflectionCapture/contracts.ts'
import type { SceneCaptureHost } from '../sky/kit.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { CUBE_FACES } from '../sky/read/engine.ts'
import { createReflectionCaptures } from './capture.ts'

const settings = resolveSettings(REFLECTION_CAPTURE_RULES, {})
const run = { revision: 1, captures: [resolveReflectionCapture({ id: 'hall' })], settings }

test("a capture's six faces, and a capture drawn again, copy through the one group of the copy's block", async () => {
  const { device, land, bindGroups } = gatedDevice()
  const failures: unknown[] = []
  const captures = createReflectionCaptures(device, {
    failed: (error) => failures.push(error),
    landed: () => {},
    captured: () => {},
    due: () => {},
  })
  for (let tries = 0; tries < 5 && pipelinesCompiling(device); tries++) await land()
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
          'Trillion3D reflection capture copy blocks',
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
