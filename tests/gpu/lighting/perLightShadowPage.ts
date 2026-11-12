// A box that casts a hard shadow from one point spot onto a floor, on a real world runtime on Dawn, drawn
// three ways in a fresh world each: with the light's shadow on and the one-pass projection (the default),
// with it on and the per-light path (`shadowOnePassProjection: false`), and with it off (the floor lit
// whole, to show where the shadow falls). A pixel's share is 0 or 1, which both masks hold exactly
// (`per-light-shadow.gpu.ts` derives the bound for the rest): the source is a point (no `radius`), so
// every ray of a pixel takes one path once nothing dithers its start (`HARD_SHARES`), and no mask
// denoise averages an edge into a share between.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import {
  beyondNoiseOf,
  darkenedBy,
  whereTheyDiffer,
  type Reading,
  type Timeline,
} from './perLightShadowReading.ts'

/** The most frames a world is given to open its session: it opens once the quality is decided and the models are loaded, and a frame drawn before draws nothing. */
const OPENING_FRAMES = 1200

/** The device of the world's session, once the first frames have opened it. */
async function openedDevice(world: ReturnType<typeof createWorld>) {
  for (let i = 0; i < OPENING_FRAMES; i++) {
    world.render()
    await animationFrame()
    try {
      return sessionOf(world).gpuDevice
    } catch {
      /* not drawing yet */
    }
  }
  throw new Error(`the world drew nothing after ${OPENING_FRAMES} frames`)
}

/** The settings that keep a pixel's share 0 or 1. A frame that nothing averages over time (this page's: no temporal
 *  antialiasing, its sequences frozen) traces at least `VSM_UNFILTERED_RAYS` rays, each started at its own point of
 *  the dither square across the light (`shadowSmrtTexelDitherScaleLocal`, `vsmTraceLight`): at an edge some meet the
 *  box and some miss it, a share in eighths. The masks' denoise (`shadowDenoise`, on by default) filters every pixel
 *  whose neighbourhood holds both 0 and 1 — an edge — into a share between, which the one-pass mask then rounds to
 *  4 bits after each pass and the per-light mask to 8. A share in eighths, the two paths differ by their roundings
 *  alone; a share the denoise made, by more: it weighs and places its taps by the shares it reads, which the two
 *  paths round differently (`per-light-shadow.gpu.ts`). */
const HARD_SHARES = { shadowDenoise: false, shadowSmrtTexelDitherScaleLocal: 0 }

/** How a case draws the light's shadow. */
type Case = {
  castShadow: boolean
  shadowOnePassProjection: boolean
  without?: Record<string, unknown>
}

/** One image of the scene in a fresh world (the floor, a box, a point spot above it) and the timeline that led to it. */
async function image({ castShadow, shadowOnePassProjection, without }: Case, label: string) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'width:320px;height:180px;display:block'
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
    exposureMethod: 'manual',
    exposureApplyPhysicalCamera: false,
    shadowOnePassProjection,
    shadowRayCountLocal: 1,
    ...HARD_SHARES,
    // Four fresh worlds are read before any holds: their images are compared on one phase of the noise.
    freezeTemporalSequences: true,
    ...without,
  } as Parameters<typeof createWorld>[1])
  try {
    await world.ready
    world.exposure = 1
    world.scene.background = math.color('#15171d')
    const floor = object.mesh(geometry.box(12, 0.2, 8), material.meshStandard({ color: '#c9bba5' }))
    floor.position.set(0, -0.1, 0)
    const block = object.mesh(
      geometry.box(1.2, 1.2, 1.2),
      material.meshStandard({ color: '#a8784c' }),
    )
    block.position.set(0, 0.6, 0)
    world.scene.add(floor, block)
    world.scene.add(
      light.spot({
        color: '#ffd4a3',
        intensity: 900,
        intensityUnits: 'candelas',
        distance: 30,
        outerConeAngle: 0.7,
        innerConeAngle: 0.3,
        position: [-3, 6, 3],
        castShadow,
      }),
      light.hemisphere({ color: '#8aa4ff', groundColor: '#3b2c22', intensity: 0.5 }),
    )
    world.camera.position.set(1.5, 4.2, 7.5)
    world.camera.lookAt(0, 0.3, 0)
    world.camera.updateMatrixWorld(true)
    // The view held, by the proofs' own wait (`settleBy`): a world read at a fixed count of calls can be read before its programs are compiled and its shadow maps drawn.
    let drawn = 0,
      lastDrawn = -1,
      call = 0
    const held: number[] = []
    const holding = await settleBy(await openedDevice(world), () => {
      world.render()
      const metrics = lastFrameOf(world)
      if (metrics?.frameHeld) held.push(call)
      else {
        drawn++
        lastDrawn = call
      }
      call++
      return metrics
    })
    if (!holding)
      throw new Error(
        `the view did not hold within the proofs' settle budget: ${JSON.stringify({ world: label, calls: call, drawn, held: held.length, lastDrawn, castShadow, shadowOnePassProjection, without })}`,
      )
    await world.awaitPages()
    const timeline: Timeline = {
      drawn,
      held,
      lastDrawn,
      lastTimedImage: lastFrameOf(world)?.gpuPassMs?.frame ?? null,
      width: canvas.width,
    }
    return { pixels: Uint8Array.from(await sessionOf(world).capture()), timeline }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The public settings that leave one effect out, by the name the reading gives it. */
const EFFECTS: Record<string, Record<string, unknown>> = {
  ambientOcclusion: { ambientOcclusionIntensity: 0 },
  screenProbes: { screenProbes: false },
  reflections: { reflectionQuality: 'off' },
  contactShadows: { contactShadowLength: 0 },
}

/** Two worlds of the one-pass configuration with `without` set, against each other, after a first world of the same settings that
 *  compiles what they share: the first world of a configuration waits for its programs and draws a different number of images, the
 *  histories (occlusion, screen probes) then hold a different number of them. */
async function differingWithout(without: Record<string, unknown>) {
  const options = { castShadow: true, shadowOnePassProjection: true, without }
  await image(options, 'withoutEffect')
  const [a, b] = [await image(options, 'withoutEffect'), await image(options, 'withoutEffect')]
  return compareImages(a.pixels, b.pixels, { alpha: false }).differentPixels
}

export async function run(): Promise<Reading> {
  const { pixels: open, timeline: openTimeline } = await image(
    {
      castShadow: false,
      shadowOnePassProjection: true,
    },
    'open',
  )
  const { pixels: onePass, timeline: onePassTimeline } = await image(
    {
      castShadow: true,
      shadowOnePassProjection: true,
    },
    'onePass',
  )
  const { pixels: perLight, timeline: perLightTimeline } = await image(
    {
      castShadow: true,
      shadowOnePassProjection: false,
    },
    'perLight',
  )
  const { differentPixels, maxChannelError } = compareImages(onePass, perLight, { alpha: false })
  const { pixels: warm, timeline: warmTimeline } = await image(
    {
      castShadow: true,
      shadowOnePassProjection: false,
    },
    'warmPerLight',
  )
  const warmAgainstOnePass = compareImages(onePass, warm, { alpha: false })
  const warmAgainstFirst = compareImages(perLight, warm, { alpha: false })
  const { pixels: again, timeline: againTimeline } = await image(
    {
      castShadow: true,
      shadowOnePassProjection: true,
    },
    'again',
  )
  const same = compareImages(onePass, again, { alpha: false })
  // The per-light path with the mask denoise on (the default): its layers filtered at the shadow's edges, which the path
  // hands its frame (`takePerLightPath`, `perLightAfterLayer`).
  const { pixels: denoised } = await image(
    { castShadow: true, shadowOnePassProjection: false, without: { shadowDenoise: true } },
    'perLightDenoised',
  )
  const filtered = compareImages(perLight, denoised, { alpha: false })
  const withoutEffect: Reading['withoutEffect'] = {}
  for (const [name, settings] of Object.entries(EFFECTS))
    withoutEffect[name] = await differingWithout(settings).catch((error: unknown) => String(error))
  return {
    errors: [],
    darkened: { onePass: darkenedBy(onePass, open), perLight: darkenedBy(perLight, open) },
    against: { differing: differentPixels, maxChannelError },
    where: whereTheyDiffer(onePass, perLight, open),
    warmPerLight: {
      againstOnePass: {
        differing: warmAgainstOnePass.differentPixels,
        maxChannelError: warmAgainstOnePass.maxChannelError,
      },
      againstFirst: {
        differing: warmAgainstFirst.differentPixels,
        maxChannelError: warmAgainstFirst.maxChannelError,
      },
      timeline: warmTimeline,
    },
    sameConfiguration: { differing: same.differentPixels, maxChannelError: same.maxChannelError },
    denoised: { differing: filtered.differentPixels, maxChannelError: filtered.maxChannelError },
    beyondNoise: beyondNoiseOf(onePass, perLight, open, onePassTimeline.width),
    timelines: {
      open: openTimeline,
      onePass: onePassTimeline,
      perLight: perLightTimeline,
      again: againTimeline,
    },
    withoutEffect,
    pixels: open.length / 4,
  }
}
