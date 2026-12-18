// The lit quad's session at the balanced quality level, a move of the settings that makes its
// shadows' set again with programs not compiled, the images while the set held stays and the
// landing of the next set's programs: read by the set's move's tests (`shadowsSetMove.test.ts`,
// `shadowsSetMoveForget.test.ts`).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { compilesHeld, shadowed, shadowedWorld, type Session } from './shadowedWorld.fixture.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

/** The balanced level's quality and pool, the occlusion culling on, the sun's clipmap at levels 3
 *  to 20. */
export const LEVEL_3 = {
  shadowQuality: 3,
  shadowMaxPoolPages: 512,
  shadowOcclusionCulling: true,
  shadowResolutionLodBiasDirectional: 0,
  shadowClipmapLastLevel: 20,
}

/** The fine level's quality, bias and a larger pool, the occlusion culling off — a set of other
 *  programs —, the sun's clipmap at levels 3 to 18: what a page holds and the sun's levels moved. */
export const MOVED = {
  shadowQuality: 5,
  shadowMaxPoolPages: 1024,
  shadowOcclusionCulling: false,
  shadowResolutionLodBiasDirectional: -1.5,
  shadowClipmapLastLevel: 18,
}

/** The lit quad's session at `LEVEL_3` and `settings` in a world opened for `t`, prepared, its images
 *  settled and its asynchronous compiles held from `hold` until `land`, those `apart` names until
 *  `landApart` (`compilesHeld`); the set it holds. */
export async function levelThree(
  t: TestContext,
  settings: Record<string, unknown> = {},
  apart?: (label: string) => boolean,
) {
  const world = shadowedWorld(t, { ...LEVEL_3, ...settings })
  const session = world.open()
  const compiles = compilesHeld(session, apart)
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  await settleImages(session)
  const held = session.rt.lights.pagedShadow
  assert.ok(held && shadowed(session), 'quality 3: the sun casts')
  return { world, session, held, ...compiles }
}

/** `count` images of `session` while the set `held` stays: each drawn at once, none held on the
 *  programs, shadowed, from `held` planned with the settings of quality 3 and its sun's 18 levels. */
export async function heldImages(session: Session, held: object, count: number) {
  const { rt } = session
  for (let image = 0; image < count; image++) {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.12 + image * 0.02, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the programs')
    assert.equal(rt.lights.pagedShadow, held, 'the set held stays')
    assert.equal(shadowed(session), true, 'every image shadowed')
    assert.equal(
      rt.lights.pagedShadow?.state.maps.shadows.shadowQuality,
      3,
      'planned as its last plan',
    )
    assert.equal(
      rt.lights.pagedShadowLights?.plan[0]?.sunLevels,
      18,
      "the sun's levels as it was planned",
    )
  }
  assert.equal(session.waitedFor().includes('shadows set programs'), false, 'no frame waits')
}

/** The programs held landed (`land`) and told (`causes`), then two images of `session` drawn, each
 *  shadowed: the image that swaps the next set in, and the one after it. */
export async function landed(session: Session, land: () => void, causes: number[]) {
  land()
  await stepUntil(() => causes.includes(CAUSE.programLanded), 200, turn)
  for (let image = 0; image < 2; image++) {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.2 + image * 0.02, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, 'drawn')
    assert.equal(shadowed(session), true, 'every image across the swap shadowed')
  }
}

/** How many times `causes` holds the landing of a program. */
export const landings = (causes: number[]) =>
  causes.filter((cause) => cause === CAUSE.programLanded).length
