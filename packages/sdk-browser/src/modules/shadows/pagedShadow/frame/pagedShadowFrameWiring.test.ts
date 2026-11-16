// What a session's frame hands the shadows, on the engine's own frame on the kit's device (the rest grid's session,
// `restGrid.fixture.ts`). With masks of their own (`shadowOnePassProjection` false), a shadowed lamp added after the first image:
// the frame of the change projects its lights in one pass (`projectsOnePass`, read by `encodePagedShadowProjection`) and the lighting is
// bound with that packed mask (`pagedShadowMapMask`) and no light drawn alone, until the per-light path landed and the frames draw
// masks of their own again. A page
// view the page stops asking leaves the pool's band at a plan past its rhythm (`followParked`, read by `planMaps`): a feedback of
// it moves the bias no more; drawn again and held at rest, it is asked still and keeps its band. With the one pass, a translucent
// object casting its shadow under a shadowed lamp: the frame names the capsules' layers' variant (`PagedShadowFrameScratch.variant`) and the
// projection binds those layers (`fillTarget`), let go at the frame's end (`endFrameScratch`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { addSide, openGrid, tick, type Grid } from '../../../../frame/restGrid.fixture.ts'
import { observe } from '../../../../frame/restGridRows.fixture.ts'
import * as G from '../../../../scene/host/graph/graph.fixture.ts'
import {
  FRONT_LAMP,
  LAMP_SHADOWS,
  MEMBERS,
  SUN,
  gridScene,
  memberOf,
} from '../../../../frame/restGridScenes.fixture.ts'

/** The ticks the per-light path is given to land. */
const LANDING_TICKS = 30

/** The floor and the caster under the sun, the session opened with `settings`, `play` given it; closed after. */
async function played(settings: Record<string, unknown>, play: (grid: Grid) => Promise<void>) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster()])
  const grid = await openGrid(scene, { lights: [SUN], settings })
  try {
    await play(grid)
  } finally {
    await grid.engine.dispose()
  }
}

test('masks of their own, a shadowed lamp added after the first image: its frame projects in one pass and the lighting reads that mask, until the per-light path landed', async (t) => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  await played({ shadowOnePassProjection: false }, async (grid) => {
    await observe(grid, () => {})
    // What the lighting is bound with at each image (`bind`'s resources), read there: the frame's plan, which the frame's
    // masks are read through (`pagedShadowMapMask`, `pagedShadowPerLight`), is let go at its end.
    const deferred = grid.rt.gpu.deferred!
    const bind = deferred.bind
    const bound: { mask?: GPUTextureView; perLight?: unknown }[] = []
    t.mock.method(deferred, 'bind', (...args: Parameters<typeof bind>) => {
      bound.push({ mask: args[4]?.pagedShadowMask, perLight: args[4]?.perLight })
      return bind(...args)
    })
    grid.session.lights.addLight(FRONT_LAMP)
    await tick(grid)
    const mask = grid.rt.lights.pagedShadow?.mask
    assert.ok(mask?.locals, 'the frame of the change projects its lights in one pass')
    assert.equal(bound.at(-1)?.mask, mask.localsView, 'the lighting reads that packed mask')
    assert.equal(
      bound.at(-1)?.perLight,
      undefined,
      'no light drawn alone: the batched loop lights them',
    )
    let own = false
    for (let k = 0; k < LANDING_TICKS && !own; k++) {
      await tick(grid)
      own = !grid.rt.lights.pagedShadow?.mask?.locals
    }
    assert.equal(own, true, 'the per-light path landed: masks of their own again')
  })
})

test('a page view the page stops asking leaves the band at the next plan past its rhythm; asked again and held at rest, it keeps it', async (t) => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  await played({}, async (grid) => {
    const side = await addSide(grid)
    await observe(grid, () => {})
    const cache = grid.rt.lights.pagedShadow!.state.cache
    /** Whether a feedback of the page view's frame that took the whole pool moves the bias. */
    const moves = () => {
      const before = cache.pressureBias
      return cache.readPoolFeedback(0, before, side.view.id) !== before
    }
    // The page stops asking it; the main view drawn on, past the page view's rhythm.
    side.drawn = false
    await observe(grid, () => (memberOf(grid.scene, 'caster').position.x += 0.1))
    assert.equal(moves(), false, 'a view no longer asked holds no band')
    // Asked again: it plans, then rests, held, asked at every tick.
    side.drawn = true
    await observe(grid, () => (memberOf(grid.scene, 'caster').position.x -= 0.1))
    assert.equal(moves(), true, 'a view asked and held at rest keeps its band')
  })
})

/** A translucent pane over the caster, under the lamp, that casts its shadow (`transparentShadow`): a translucent object shadow. */
const GLASS = {
  name: 'glass',
  corners: [-1, -1, 1, 1, -1, 1, 0, 1, 1],
  surface: G.standardSurface({
    ...{ color: 0x3060ff, transparent: true, opacity: 0.5, transparentShadow: true },
  }),
  blend: true,
}

test('the one pass under a shadowed lamp, a translucent object casting its shadow: the frame names the capsules’ layers’ variant and the projection binds those layers', async (t) => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster(), GLASS])
  // The lamp's shadow taken at the grid's size (`LAMP_SHADOWS`): under the fade's least the local lights' gate gives it no map, and the
  // one pass projects the sun alone.
  const grid = await openGrid(scene, { lights: [SUN, FRONT_LAMP], settings: LAMP_SHADOWS })
  try {
    // What the projection's target named at each image, read as the lighting is bound, after the projection: the frame's end
    // lets the target go. An image whose projection stood names none: its masks are the last projection's.
    const deferred = grid.rt.gpu.deferred!
    const bind = deferred.bind
    const targets: { suns: unknown; capsule: unknown }[] = []
    t.mock.method(deferred, 'bind', (...args: Parameters<typeof bind>) => {
      const target = grid.rt.lights.pagedShadow?.frameScratch?.target
      targets.push({ suns: target?.suns, capsule: target?.capsule })
      return bind(...args)
    })
    await observe(grid, () => {})
    const scratch = grid.rt.lights.pagedShadow?.frameScratch
    assert.equal(scratch?.variant.capsule, true, 'the variant over the capsules’ layers')
    const projected = targets.filter((target) => target.suns)
    assert.ok(projected.at(-1)?.capsule, 'the projection binds the layers its shadow is laid into')
    assert.equal(scratch?.target.capsule, undefined, 'let go at the frame’s end')
  } finally {
    await grid.engine.dispose()
  }
})
