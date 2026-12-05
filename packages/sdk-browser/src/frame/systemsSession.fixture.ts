// A session that draws every system the debug panel turns off, each switch its own (the panel's
// systems group, `../modules/stats/panel/systems.ts`): the rest grid's floor and caster under a sun
// that faces the main view and asks for shafts, one cube capture of 5 m around the origin, the
// meshes' imprints the surface atlas captures, a sky of air and clouds, and an effect chain of a
// bloom and a motion blur, on the kit's device. What it encoded is read by its passes' labels, a
// system's labels its own (`SYSTEM_PASSES`).
import { validateSceneAtmosphere } from '../../../sdk-core/src/scene/core/atmosphere.ts'
import { resolveSettings, settingsWritten } from '../../../sdk-core/src/contracts/settingRules.ts'
import { BLOOM_RULES } from '../../../sdk-core/src/contracts/bloomRules.ts'
import { GAUSSIAN_BLUR_RULES } from '../../../sdk-core/src/contracts/gaussianBlurRules.ts'
import { MOTION_BLUR_RULES } from '../../../sdk-core/src/contracts/motionBlurOptions.ts'
import { DEPTH_OF_FIELD_RULES } from '../../../sdk-core/src/contracts/depthOfFieldRules.ts'
import { EffectChain } from '../../../sdk-core/src/world/effect/chain.ts'
import { Bloom } from '../../../sdk-core/src/world/effect/bloom.ts'
import { MotionBlur } from '../../../sdk-core/src/world/effect/motionBlur.ts'
import type { EffectKind } from '../../../sdk-core/src/world/effect/chain.ts'
import { createSceneCubeCaptureStore } from '../../../sdk-core/src/scene/cubeCapture/store.ts'
// The device first: the kit's device loads the SDK module before any engine module.
import { gridModuleSession } from './restGridModuleSession.fixture.ts'
import { MEMBERS } from './restGridScenes.fixture.ts'
import { applySkyToRuntime } from '../modules/sky/kit.fixture.ts'
import { createEffectsGate } from '../modules/effects/world/engine.ts'
import { families } from '../session/host/families.ts'
import type { EngineContext } from '../session/engine/types.ts'
import { word } from './render/skyFollow.fixture.ts'

/**
 * The labels of each system's passes, by the panel's name of the system: what a system that is off
 * encodes none of. The lights' are their lists, the shadows' maps and the shafts drawn of a light;
 * the bounce's its probes and the view probes; the reflections' their trace — not the screen's own
 * reflections, a pass of the screen tracing that stands in for them —; the temporal antialiasing's
 * its passes, not the velocity other passes read; the air's its tables, its sky, its haze and the
 * sky light's table of it, the clouds' every pass of theirs.
 */
export const SYSTEM_PASSES = {
  lights: [/^Trillion3D light tiles/, /^pagedShadow\./, /^Trillion3D light shafts/],
  shadows: [/^pagedShadow\./],
  bounce: [/^Trillion3D bounce/, /^Trillion3D view probes/],
  surfaceAtlas: [/^Trillion3D surface atlas/, /^Trillion3D imprint capture/],
  reflections: [/^Trillion3D reflection /],
  cubeCaptures: [/^Trillion3D cube capture/],
  antialiasing: [/^Trillion3D temporal /],
  atmosphere: [
    /^Trillion3D air/,
    /^Trillion3D sky$/,
    /^Trillion3D height fog/,
    /^Trillion3D sky light sky table/,
    /^Trillion3D cloud/,
    /^Trillion3D sky light clouds/,
  ],
  lightShafts: [/^Trillion3D light shafts/],
  bloom: [/^Trillion3D bloom/],
  motionBlur: [/^Trillion3D motion blur/],
  localExposure: [/^Trillion3D local exposure/],
} as const satisfies Readonly<Record<string, readonly RegExp[]>>

/** A system of `SYSTEM_PASSES`. */
export type SystemName = keyof typeof SYSTEM_PASSES

/** The label a command of the kit's device opened a pass under (`compute <label>`, `render <label>`),
 *  none for a copy or a clear. */
const labelOf = (command: string) => /^(?:compute|render) (.*)$/.exec(command)?.[1]

/** How many of `commands` are passes of `system`. */
export const passesOf = (commands: readonly string[], system: SystemName) =>
  commands.filter((command) => {
    const label = labelOf(command)
    return label !== undefined && SYSTEM_PASSES[system].some((pattern) => pattern.test(label))
  }).length

/** The effects module's word on the chain with the kinds of `off` off, the view's settings of each
 *  kind at their defaults. */
export function effectsOff(...off: EffectKind[]) {
  const defaults: Record<string, unknown> = resolveSettings(
    { ...BLOOM_RULES, ...GAUSSIAN_BLUR_RULES, ...MOTION_BLUR_RULES, ...DEPTH_OF_FIELD_RULES },
    {},
  )
  const gate = createEffectsGate((field) => defaults[field])
  for (const kind of off) gate.kinds[kind] = false
  return gate
}

/** The imprints of the grid's two meshes: one face each, the floor's span. */
const IMPRINTS = [0, 1].map((mesh) => ({
  ...{ mesh, hlodCell: false, mostlyTwoSided: false, min: [-2, -2, -1], max: [2, 2, 1] },
  imprints: [
    {
      ...{ origin: [0, 0, 0], extent: [2, 2, 0.1], direction: 5 },
      ...{ axisX: [1, 0, 0], axisY: [0, 1, 0], axisZ: [0, 0, 1] },
    },
  ],
}))

/** The session of every system, opened with `settings` over every family's default and `context`
 *  over its own (a world's word on a module), prepared, its sky given: `draw` draws images a
 *  millisecond apart, `passes` counts a system's passes among the commands from `from` on, `write`
 *  writes settings into its context as a world does. */
export async function systemsSession(
  settings: Record<string, unknown> = {},
  context: Partial<EngineContext> = {},
) {
  await families.effects.load()
  const effects = new EffectChain().add(new Bloom()).add(new MotionBlur())
  const captures = createSceneCubeCaptureStore()
  captures.add({ id: 'hall', influenceRadius: 5 })
  const session = gridModuleSession([MEMBERS.floor(), MEMBERS.caster()], settings, {
    ...{ meshImprints: IMPRINTS, effects, sceneCubeCapture: captures },
    ...context,
  } as Partial<EngineContext>)
  const { rt, gpu } = session
  // The sun faces the main view, so its shafts fall in the image.
  rt.lights.store.set('sun', {
    direction: [0.05, -0.05, 1],
    shaftOcclusion: true,
    shaftBloom: true,
  })
  rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
  await session.backend.prepare()
  applySkyToRuntime(rt, word({ atmosphere: true, clouds: true, sun: true }), {} as never)
  return {
    ...session,
    async draw(count: number) {
      for (let image = 0; image < count; image++) {
        await session.draw(1)
        await new Promise((land) => setTimeout(land, 1))
      }
    },
    /** The commands the device took so far: where a count from now starts. */
    mark: () => gpu.commands.length,
    passes: (system: SystemName, from = 0) => passesOf(gpu.commands.slice(from), system),
    write(written: Record<string, unknown>) {
      Object.assign(session.context, written)
      settingsWritten(session.context)
    },
  }
}
