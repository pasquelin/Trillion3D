// What the plan notes of a frame for a classic sun's cascades (`noteShadowMoves`, `stillCascades.ts`): whether a caster
// changed, the light store each sun reads its own light's revision in, the shadow settings' revision and the texture
// tiles landed — each still while nothing moves, so a still classic world's shadows settle.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followShadowSettings, noteShadowMoves, vsmMapSettings } from '../vsm/frame/vsmFarShadow.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  settingsWritten,
  trackSettings,
} from '../../../../../sdk-core/src/contracts/settingRules.ts'

/** A runtime of what the plan's note reads: the shadow settings in `context`, the light store, the world's change
 *  boxes (`boxes()` of them), a cast list whose room is asked each frame, and the texture tiles landed (`tiles()`). */
const noteRuntime = (
  context: Record<string, unknown>,
  boxes: () => number,
  tiles: () => number = () => 0,
) => {
  const store = { slotOf: () => 0, revision: [1], membersEpoch: 2 }
  const lights = { store, changes: { count: boxes }, casts: { appended: true } }
  const vis = { textures: { residency: { tally: { landed: tiles } } } }
  const run = { frame: 3, gate: { breakView() {} } }
  const rt = { context, views: { active: {} }, run, lights, vis }
  return { rt, runtime: rt as unknown as WebgpuPagesRuntime }
}
/** The moves the plan notes over `runtime` once its shadow settings are followed, as a frame does. */
const noted = (runtime: WebgpuPagesRuntime, ask: { diff: boolean; state: boolean } | null) => {
  followShadowSettings(runtime)
  noteShadowMoves(runtime, ask)
  return { ...vsmMapSettings(runtime).moves! }
}

const STILL = { diff: false, state: false }

test('the plan notes a caster changed for a box the world declared or a run of the diff, never for the list’s room', () => {
  let boxes = 0
  const { rt, runtime } = noteRuntime({}, () => boxes)
  // The list's room is asked each frame (`reserveCasts`): its flag says no caster changed.
  const casters = (ask: typeof STILL | null) => noted(runtime, ask).casters
  assert.deepEqual([casters(null), casters(STILL)], [false, false], 'a still world')
  assert.equal(casters({ diff: true, state: false }), true, 'the diff runs')
  assert.equal(casters({ diff: false, state: true }), true, 'the state per view runs')
  boxes = 1
  assert.equal(casters(STILL), true, 'a box the world declared')
  boxes = 0
  assert.equal(noted(runtime, STILL).lights, rt.lights.store, 'the light store, read by each sun')
})

test('the plan notes the texture tiles landed, which a masked caster’s cutout reads', () => {
  let landed = 4
  const { runtime } = noteRuntime(
    {},
    () => 0,
    () => landed,
  )
  const first = noted(runtime, STILL)
  assert.equal(first.tiles, 4)
  assert.deepEqual(noted(runtime, STILL), first, 'none landed: no move')
  landed = 6
  assert.deepEqual(noted(runtime, STILL), { ...first, tiles: 6 }, 'two tiles landed')
})

// The proof kit's engines read a context whose writes are not tracked (`settingsRevision` NaN): their shadow settings'
// revision stands while the settings do, and moves at a change, as a tracked context's.
for (const [name, context] of [
  ['not tracked', {}],
  ['tracked', trackSettings({})],
] as const)
  test(`a still world's shadow settings, in a context ${name}, note one revision until one changes`, () => {
    const { rt, runtime } = noteRuntime(context as Record<string, unknown>, () => 0)
    const frames = [noted(runtime, STILL), noted(runtime, STILL), noted(runtime, STILL)]
    assert.ok(Number.isFinite(frames[0]!.settings), 'a number')
    assert.deepEqual(frames.slice(1), [frames[0], frames[0]], 'a still world notes no move')
    // A host's write: a tracked context's writer says it (`settingsWritten`).
    rt.context.shadowQuality = 0
    settingsWritten()
    const changed = noted(runtime, STILL)
    assert.notEqual(changed.settings, frames[0]!.settings, 'a setting changed')
    assert.deepEqual(noted(runtime, STILL), changed, 'then stands again')
  })
