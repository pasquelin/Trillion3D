// The profiles' rows the lights read are written into the session's light buffer when the buffer
// does not hold them yet — another collection of the materials' profiles, or another sampling
// channel —, whichever view asks: a view made after a profile was added writes them, two views on
// one collection never write them again image after image.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { LIGHT_BUFFER_AT } from '../../frame/backend/state/lightBufferLayout.ts'
import { followSubsurfaceProfiles, profileHalves } from './litRows.ts'
import { holdSubsurfaceProfile, registeredSubsurfaceProfiles } from './registry.ts'
import { followSubsurfaceSettings } from './viewProfiles.ts'

/** A material's record: what it gives back when it is disposed. */
const record = () => ({ released: new Set<() => void>() })
const dispose = (owner: ReturnType<typeof record>) => owner.released.forEach((hook) => hook())

/** A view of its own (a GPU share no image read yet) under the session's settings `context`. */
const viewOf = (context: Record<string, unknown>) =>
  ({ context, gpu: {} }) as unknown as WebgpuPagesRuntime

test("the lights' rows follow the collection of profiles and the sampling channel, whichever view asks", () => {
  const rows: number[] = []
  const device = {
    queue: {
      writeBuffer: (_buffer: GPUBuffer, at: number) =>
        void (at === LIGHT_BUFFER_AT.profiles && rows.push(at)),
    },
  } as unknown as GPUDevice
  const buffer = {} as GPUBuffer
  const writes = (view: WebgpuPagesRuntime) => {
    const before = rows.length
    followSubsurfaceProfiles(view, device, buffer)
    return rows.length - before
  }
  const [skin, wax] = [record(), record()]
  try {
    holdSubsurfaceProfile(skin, { meanFreePathDistance: 0.31 })
    const settings: Record<string, unknown> = {}
    const main = viewOf(settings)
    assert.equal(writes(main), 1, 'the first collection written')
    assert.equal(writes(main), 0, 'and not again')
    holdSubsurfaceProfile(wax, { meanFreePathDistance: 0.62 })
    // A view made now reads its first collection — the second the session holds.
    const capture = viewOf({})
    assert.equal(writes(capture), 1, 'the new collection written by the view made after it')
    let again = 0
    for (let image = 0; image < 4; image++) again += writes(main) + writes(capture)
    assert.equal(again, 0, 'two views on one collection write it no more')
    settings.subsurfaceSamplingChannel = 0
    followSubsurfaceSettings(main)
    assert.equal(writes(main), 1, 'another sampling channel written')
  } finally {
    dispose(skin)
    dispose(wax)
  }
})

test("one collection's table is made once, whichever view's copy of its profiles asks", () => {
  const [skin, wax] = [record(), record()]
  try {
    holdSubsurfaceProfile(skin, { meanFreePathDistance: 0.33 })
    const first = registeredSubsurfaceProfiles()
    const revision = first.revision
    // Two views, each with its own copy of the collection (`followRegisteredProfiles`).
    const main = first.profiles.slice(),
      capture = first.profiles.slice()
    const table = profileHalves(main, revision, 0)
    assert.equal(profileHalves(capture, revision, 0), table, 'the same table for the other view')
    const other = profileHalves(capture, revision, 1)
    assert.notEqual(other, table, 'another sampling channel: its own table')
    assert.equal(profileHalves(main, revision, 0), table, 'both channels kept')
    holdSubsurfaceProfile(wax, { meanFreePathDistance: 0.64 })
    const next = registeredSubsurfaceProfiles()
    assert.notEqual(next.revision, revision)
    const grown = profileHalves(next.profiles.slice(), next.revision, 0)
    assert.notEqual(grown, table, 'another collection: made again')
    assert.ok(grown.length > table.length, 'with the profile it holds more')
  } finally {
    dispose(skin)
    dispose(wax)
  }
})
