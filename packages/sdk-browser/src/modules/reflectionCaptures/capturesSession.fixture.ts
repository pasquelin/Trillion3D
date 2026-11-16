// A session of the rest grid's scene on the kit's device (`restGridModuleSession.fixture.ts`): the
// floor and the caster under the sun and, unless left out, one reflection capture in its scene's
// store, opened with `settings` over every family's default and `context` over its own (a world's
// word on the module), not yet prepared — how many captures its runtime made, what they hold on its
// device, the compiles its frames wait for on its own handle of the device, its images drawn and
// flushed under a still camera. For the reflection captures' pass slot's and module's tests.
import { createSceneReflectionCaptureStore } from '../../../../sdk-core/src/scene/reflectionCapture/store.ts'
// The device first: the kit's device loads the SDK module before any engine module.
import { gridModuleSession } from '../../frame/restGridModuleSession.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import { heldReflectionCaptures } from '../../frame/render/reflectionCaptureState.ts'
import type { EngineContext } from '../../session/engine/types.ts'

/** The capture the scene holds: a sphere of 5 m around the origin. */
export const HALL = { id: 'hall', influenceRadius: 5 }

/** Whether a resource the device made is one the captures hold, by its label: their cube array and
 *  scratch cubes, records, blocks, harmonics and depth stand-in — not the read side's stand-in of
 *  no capture, which the lighting binds whatever they do. */
const heldLabel = (label: string | undefined) =>
  !!label && label.startsWith('Trillion3D reflection capture') && !label.includes('stand-in')

/** The session of the grid's scene holding one capture (none where `capture` is false), opened
 *  with `settings` and `context` over its own, not prepared. */
export function capturesSession(
  settings: Record<string, unknown> = {},
  capture = true,
  context: Partial<EngineContext> = {},
) {
  const captures = createSceneReflectionCaptureStore()
  if (capture) captures.add(HALL)
  const session = gridModuleSession([MEMBERS.floor(), MEMBERS.caster()], settings, {
    sceneReflectionCapture: captures,
    ...context,
  })
  const { rt, gpu } = session
  return {
    ...session,
    captures,
    /** How many captures the runtime made and the lighting reads. */
    made: () => heldReflectionCaptures.get(rt)?.made ?? 0,
    /** The captures' buffers and textures the device made and has not destroyed. */
    alive: () =>
      [...gpu.buffers, ...gpu.textures].filter(
        (resource) => heldLabel(resource.label) && !gpu.destroyed.includes(resource),
      ).length,
  }
}

/** Images of `session` drawn a millisecond apart, so what its captures draw aside lands, until
 *  `done` or fifty of them. */
export async function drawnUntil(session: ReturnType<typeof capturesSession>, done: () => boolean) {
  for (let image = 0; image < 50 && !done(); image++) {
    await session.draw(1)
    await new Promise((land) => setTimeout(land, 1))
  }
}
