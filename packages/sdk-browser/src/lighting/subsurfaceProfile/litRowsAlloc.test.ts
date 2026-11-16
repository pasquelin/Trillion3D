// The profiles' rows the lights read are followed at every lit image (`encodeLights.ts`,
// `followSubsurfaceProfiles`), each view's profiles with them (`followRegisteredProfiles`): while the
// collection of the materials' profiles stands, the registry answers in one record rewritten in
// place (`registeredSubsurfaceProfiles`) and nothing is created — measured as the optimiser
// compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported
// first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { followSubsurfaceProfiles } from './litRows.ts'
import { holdSubsurfaceProfile, registeredSubsurfaceProfiles } from './registry.ts'
import { followRegisteredProfiles } from './viewProfiles.ts'

test("an image follows the materials' profiles without creating anything while they stand", () => {
  const skin = { released: new Set<() => void>() }
  let written = 0
  const device = {
    queue: { writeBuffer: () => void written++ },
  } as unknown as GPUDevice
  const buffer = {} as GPUBuffer
  const view = { context: {}, gpu: {} } as unknown as WebgpuPagesRuntime
  try {
    holdSubsurfaceProfile(skin, { meanFreePathDistance: 0.35 })
    followSubsurfaceProfiles(view, device, buffer)
    assert.ok(written > 0, 'the collection written once')
    const before = written
    let revisions = 0
    const image = () => {
      followSubsurfaceProfiles(view, device, buffer)
      followRegisteredProfiles(view)
      revisions += registeredSubsurfaceProfiles().revision
    }
    const bytes =
      grown(image, [
        image,
        followSubsurfaceProfiles,
        followRegisteredProfiles,
        registeredSubsurfaceProfiles,
      ]) / SAMPLES
    assert.ok(bytes < 1, `${bytes} bytes an image`)
    assert.equal(written, before, 'and not again')
    assert.ok(revisions > 0)
  } finally {
    skin.released.forEach((hook) => hook())
  }
})
