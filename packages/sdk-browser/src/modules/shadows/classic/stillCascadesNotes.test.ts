// What the plan notes of a frame for a classic sun's cascades (`noteShadowMoves`, `stillCascades.ts`): whether a caster
// changed, the light store each sun reads its own light's revision in, the shadow settings' revision and the writes of
// the texture atlases' texels — each still while nothing moves, so a still classic world's shadows settle, and a page's
// canvas copied in for a masked caster draws the sun whole on the next plan.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  noteShadowMoves,
  pagedShadowMapSettings,
} from '../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { classicSunMoved } from './stillCascades.ts'
import { PROJECTION, VIEW } from '../pagedShadow/clipmap.fixture.ts'
import { picture, sourcesOver } from '../../../materials/virtual/sources/sources.fixture.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  settingsWritten,
  trackSettings,
} from '../../../../../sdk-core/src/contracts/settingRules.ts'

/** A runtime of what the plan's note reads: the shadow settings in `context`, the light store, the world's change
 *  boxes (`boxes()` of them), a cast list whose room is asked each frame, the textures' tally (`tally`) and
 *  the clusters whose finer group came in (`finer()` of them). */
const noteRuntime = (
  context: Record<string, unknown>,
  boxes: () => number,
  tally: { texelsWritten(): number } = { texelsWritten: () => 0 },
  finer = () => 0,
) => {
  const store = { slotOf: () => 0, revision: [1], membersEpoch: 2 }
  const lights = {
    store,
    changes: { count: boxes },
    finer: { count: finer },
    casts: { appended: true },
  }
  const vis = { textures: { residency: { tally } } }
  const run = { frame: 3, gate: { breakView() {} } }
  const rt = { context, views: { active: {} }, run, lights, vis }
  return { rt, runtime: rt as unknown as WebgpuPagesRuntime }
}
/** The moves the plan notes over `runtime`, its shadow settings followed by the note, as a frame does. */
const noted = (runtime: WebgpuPagesRuntime, ask: { diff: boolean; state: boolean } | null) => {
  noteShadowMoves(runtime, ask)
  return { ...pagedShadowMapSettings(runtime).moves! }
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

test('the plan notes the writes of the texture atlases’ texels, which a masked caster’s cutout reads', () => {
  let written = 4
  const { runtime } = noteRuntime({}, () => 0, { texelsWritten: () => written })
  const first = noted(runtime, STILL)
  assert.equal(first.texels, 4)
  assert.deepEqual(noted(runtime, STILL), first, 'none written: no move')
  written = 6
  assert.deepEqual(noted(runtime, STILL), { ...first, texels: 6 }, 'two places written')
})

test('a still classic sun is drawn whole on the plan after a page’s canvas a caster wears is copied in', () => {
  const canvas = new Texture(picture())
  const { atlas, sources, counters } = sourcesOver(canvas, null)
  const { runtime } = noteRuntime({}, () => 0, counters)
  const camera = { view: VIEW, projection: PROJECTION, eye: [0, 0, 0], perspective: true }
  const sun = { lightId: 'sun' }
  /** The gate of the next plan: whether it draws the sun whole. */
  const whole = () => {
    noteShadowMoves(runtime, STILL)
    return classicSunMoved(
      sun,
      camera,
      { width: 64, height: 64 },
      0,
      0,
      pagedShadowMapSettings(runtime),
    )
  }
  assert.deepEqual([whole(), whole()], [true, false], 'drawn once, then kept')
  assert.equal(sources.refresh(atlas, 1), true, 'the canvas’s new picture copied in')
  assert.deepEqual([whole(), whole()], [true, false], 'drawn whole on the next plan, then kept')
  sources.destroy()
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
    settingsWritten(rt.context)
    const changed = noted(runtime, STILL)
    assert.notEqual(changed.settings, frames[0]!.settings, 'a setting changed')
    assert.deepEqual(noted(runtime, STILL), changed, 'then stands again')
  })

// A cascade drawn from a coarse level is drawn again as the finer one lands (#1728).
test('the plan notes a caster changed for a cluster whose finer group came in', () => {
  let landed = 1
  const { runtime } = noteRuntime(
    {},
    () => 0,
    undefined,
    () => landed,
  )
  assert.equal(noted(runtime, STILL).casters, true)
  landed = 0
  assert.equal(noted(runtime, STILL).casters, false)
})
