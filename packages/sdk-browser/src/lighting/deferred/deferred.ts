import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import { CONTRACT_COMPOSITIONS, UNLIT_COMPOSITIONS } from './shaders.ts'
import { createContractVariants, type LitPrograms } from './contractVariants.ts'
import { cutsIn } from './contractCuts.ts'
import { createDeferredPlaceholders } from './setup.ts'
import type { ComposedImage, DirectLightResources } from './program.ts'
import type { PerLightLights } from '../../modules/shadows/engine.ts'
import { createTileClassification } from './classify.ts'
import { createSurfaceColourPass, createUnlitPass } from './colourPass.ts'
import { createComposer, type Composer } from './composer.ts'
import { litSteps, type LitProgram } from './litProgram.ts'
import { type ClearColor, ZERO_DIRECT, createDeferredView } from './view.ts'
import { createToneLut } from '../toneLut.ts'
import { createHeightFogPass, type FogPassResources } from '../fog/fogPass.ts'
import { createVolumetricLightPass } from './volumetricLightPass.ts'
import { createToonDataTargets, type ToonDataViews } from './toonData.ts'
import { HDR_COMPOSITION_PASS, HDR_PRESENT_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { onRetryLanded, trackSwapped, type LandingGate } from './compileLedger.ts'
import { createRestingPrograms, type RestingPrograms } from './restingPrograms.ts'
import { clearedAttachment } from '../../gpu/core/passTargets.ts'

/** Whether these resources light with the bounce program. */
const bounceOf = ({ bounceGrid }: DirectLightResources) => !!bounceGrid

/** The key of the lit program a frame bound to `direct` asks: whether it bounces, the lists' width and the cuts of its light code. */
const keyOf = (direct: DirectLightResources) =>
  [bounceOf(direct), !!direct.narrow, cutsIn(direct)] as const

/** The whole ask of the lit program a frame bound to `direct` makes (`litResolver`), THE ONE KEY of `bind`, `awaited`, the per-light and bounce asks: its key, the failure hearer, the sky light's occlusion
 *  and the body shadows as planned for the frame (`DirectLightResources.skyPlanned`), the toon data. */
const litKeyOf = (direct: DirectLightResources, onFailure?: (error: unknown) => void) =>
  [
    ...keyOf(direct),
    onFailure,
    !!direct.skyPlanned,
    !!direct.capsulePlanned,
    !!direct.toonUnified,
  ] as const

type DeferredView = ReturnType<typeof createDeferredView>
type ContractVariants = ReturnType<typeof createContractVariants>

/** What the lighting keeps between its calls: the frame's lit program, which `bind` picks and every
 *  pass of the frame then draws with (none: the unlit view's), what the frame was bound to — its
 *  surfaces, depth, lit image and resources —, the raw-output switch, the view of the lit image
 *  asked for, and the size this image draws, from `update`: its targets may be larger
 *  (`renderScale.ts`). */
type LightingState = {
  active: LitProgram | undefined
  /** The programs no longer lent, each giving its groups back once it rested long enough. */
  readonly resting: RestingPrograms<LitProgram>
  surface?: SurfaceBuffer
  depth?: GPUTextureView
  hdr?: GPUTextureView
  direct: DirectLightResources
  /** Diagnostic views output raw values: no filmic curve, no sRGB, no composed background. The
   *  indirect-irradiance view is one, and lighting says so, not the caller. */
  rawOutput: boolean
  /** The lighting term the image shows in place of the lit surface (`setLightView`). */
  lightView: number
  readonly drawn: number[]
}

/** What the lighting is made of: its view, the stand-ins of the resources a frame leaves out, the
 *  tone table its compositions read, the lit programs (`createContractVariants`), the passes that
 *  need no program of a key, and the promise that the lit one `prepare` asked has landed. */
type LightingParts = {
  /** The device the programs compile on: the bounce's are on its ledger as programs swapped in (`askBounce`). */
  device: GPUDevice
  view: DeferredView
  placeholders: ReturnType<typeof createDeferredPlaceholders>
  tone: ReturnType<typeof createToneLut>
  variants: ContractVariants
  statics: Statics
  litReady: Promise<void>
  /** Who hears a lit program land (the frame gate's revision of the resources, `createDeferredLighting`). */
  onReady?: () => void
}

/** The passes that need no program of a key: the surfaces' classification into tiles, the lit image's
 *  first pass, the unlit view's, the composition of both views, and the fog (made at the first lit
 *  image, `askFog`). */
type Statics = {
  classification: ReturnType<typeof createTileClassification>
  /** The toon data targets of the lit image, made at the first image whose program writes them (`ContractKey.toonData`). */
  toonData: ReturnType<typeof createToonDataTargets>
  colour: Awaited<ReturnType<typeof createSurfaceColourPass>>
  unlit: Awaited<ReturnType<typeof createUnlitPass>>
  unlitComposer: Composer
  /** The lit composition, once the first lit program awaited it. */
  litComposed(): Composer | undefined
  fog(): ReturnType<typeof createHeightFogPass> | undefined
  askFog(): void
  /** The baked light volume's light pass, made at the first lit image that has a lightmap
   *  (`lightPass`). */
  volumetricLight(): ReturnType<typeof createVolumetricLightPass>
  /** Gives back the target that pass left the light in, its pipeline kept, where it was made: the baked
   *  light module stopped. */
  releaseVolumetricLight(): void
  release(): void
}

/** The fog pass and the lightmap's light pass, each made at its first ask. */
function lazyPasses(
  device: GPUDevice,
  uniform: GPUBuffer,
  lit: LitPrograms | undefined,
  failed: (error: unknown) => void,
) {
  let fogPass: ReturnType<typeof createHeightFogPass> | undefined
  let lightmapPass: ReturnType<typeof createVolumetricLightPass> | undefined
  return {
    askFog() {
      fogPass ??= createHeightFogPass(device, uniform, lit?.fogSphere !== false, failed)
    },
    fog: () => fogPass,
    volumetricLight: () => (lightmapPass ??= createVolumetricLightPass(device, uniform, failed)),
    releaseVolumetricLight: () => lightmapPass?.releaseTarget(),
    release() {
      fogPass?.release()
      lightmapPass?.release()
    },
  }
}

/** The lit composition, made when a lit program first asks (`createContractVariants`): a scene
 *  that is never lit never compiles it. */
function lazyLitComposer(device: GPUDevice, bindings: Parameters<typeof createComposer>[2]) {
  let litComposition: Promise<Composer> | undefined,
    litComposer: Composer | undefined,
    released = false
  return {
    ready: () =>
      (litComposition ??= createComposer(device, CONTRACT_COMPOSITIONS, bindings, 'LIT').then(
        (made) => {
          // Released while it was being made: nothing will ever name it.
          if (released) made.release()
          return (litComposer = made)
        },
      )),
    current: () => litComposer,
    release() {
      released = true
      litComposer?.release()
    },
  }
}

/** The program the first frame asks for, and its wide twin, compiled where `lit` asks it: prepare
 *  waits for it, without bounce, which lights any first frame — the returned promise —; the bounce
 *  pair is started once the programs the first image binds landed (#1677). */
function precompileFirst(
  variants: ReturnType<typeof createContractVariants>,
  lit: LitPrograms | undefined,
) {
  if (!lit?.precompile) return Promise.resolve()
  return variants.precompile(false, lit.key, lit.toon)
}

/** Deferred and frozen-source lighting programs: the lit ones from the start when `lit` says so,
 *  else compiled lazily for the active lighting mode. */
export async function createDeferredLighting(
  device: GPUDevice,
  onReady?: () => void,
  lit?: LitPrograms,
) {
  const view = createDeferredView(device)
  const placeholders = createDeferredPlaceholders(device)
  // The table every lit composition reads its display value from, made at its first ask.
  const tone = createToneLut(device)
  const bindings = { uniform: view.buffer, placeholders, tone }
  const failed = (error: unknown) => lit?.onFailure?.(error)
  const litComposer = lazyLitComposer(device, bindings)
  // Programs, never a branch: the unlit view, and the contract ones (`contractVariants.ts`).
  const variants = createContractVariants(device, bindings, onReady, lit, litComposer.ready)
  const litReady = precompileFirst(variants, lit)
  const classification = createTileClassification(device, failed)
  const toonData = createToonDataTargets(device)
  const lazy = lazyPasses(device, view.buffer, lit, failed)
  if (lit?.precompile) lazy.askFog()
  // A pipeline that lands on a retry redraws the view like a program that lands: the toon diffuse pipelines retried while the plain programs were lent. Heard only once the constructors above, which may throw, are through: nothing would stop it.
  const stopLanded = onReady && onRetryLanded(device, onReady)
  const made = await Promise.all([
    createUnlitPass(device, view.buffer, 'DEFERRED'),
    createSurfaceColourPass(device, view.buffer),
    createComposer(device, UNLIT_COMPOSITIONS, bindings, 'UNLIT'),
  ]).catch((error: unknown) => {
    stopLanded?.()
    classification.dispose()
    toonData.release()
    lazy.fog()?.release()
    view.dispose()
    placeholders.dispose()
    tone.dispose()
    variants.release()
    throw error
  })
  const [unlit, colour, unlitComposer] = made
  const statics: Statics = {
    classification,
    toonData,
    colour,
    unlit,
    unlitComposer,
    litComposed: litComposer.current,
    // The fog pass and the lightmap's light pass, their release the statics' own below.
    ...lazy,
    release() {
      stopLanded?.()
      classification.dispose()
      toonData.release()
      colour.release()
      unlit.release()
      unlitComposer.release()
      litComposer.release()
      lazy.release()
    },
  }
  return lightingOf({ device, view, placeholders, tone, variants, statics, litReady, onReady })
}

/** The calls that set a term of the view uniform. */
function viewSetters(state: LightingState, view: DeferredView) {
  return {
    /** Outputs the image in raw values, without the display chain. For a measurement view. */
    setRawOutput(value: boolean) {
      state.rawOutput = value
    },
    setJitter: view.setJitter,
    /** The lighting term a view of the lit image shows in place of the surface (`writeLightView`). */
    setLightView(code: number) {
      state.lightView = code
      view.writeLightView(code)
    },
    /** The same from this point of `encoder` on, what it drew before reading the term the image was
     *  set to (`showLightView`): a view's term over the lit image drawn first. */
    showLightView(encoder: GPUCommandEncoder, code: number) {
      state.lightView = code
      view.showLightView(encoder, code)
    },
    /** The shading models' switches (`writeModelSwitches`). */
    setModelSwitches: view.writeModelSwitches,
    /** The subsurface model's transmittance distance (`writeSubsurfaceDistance`). */
    setSubsurfaceDistance: view.writeSubsurfaceDistance,
    /** How the lit passes apply the ambient occlusion of this image (`writeAmbientOcclusion`). */
    setAmbientOcclusion: view.writeAmbientOcclusion,
    /** How the indirect pass reads the view probes' history of this image (`writeViewProbes`). */
    setViewProbes: view.writeViewProbes,
    /** The view's projection and forward axis, which every pass that projects a point reads (`writeProjection`). */
    setProjection: view.writeProjection,
    /** The look of the light a surface reflects (`writeReflectionLook`). */
    setReflectionLook: view.writeReflectionLook,
    /** What the thin water asks of the fog (`writeWaterLaid`). */
    setWaterLaid: view.writeWaterLaid,
  }
}

/** The lighting's calls that ask the lit programs of a variant table for what a frame lit with some resources needs. */
function variantAsks(device: GPUDevice, variants: ContractVariants) {
  // The program a frame is lent with the probes named, as the bind will pick it (`litResolver`): the table of its body shadows and of the toon choice, no sky occlusion with a bounce.
  const bounceOf = (
    direct: DirectLightResources,
    toon: boolean,
    resolve: ContractVariants['peek'] = variants.resolve,
  ) =>
    resolve(true, !!direct.narrow, cutsIn(direct), undefined, false, !!direct.capsulePlanned, toon)
  const bounceProgram = (...key: Parameters<typeof bounceOf>) => bounceOf(...key).program
  /** The compile of the bounce program of these resources started, on the ledger as a program
   *  swapped in (`trackSwapped`): no frame waits for it — the one without bounce is lent meanwhile —,
   *  a page's read does, so the image it reads is lit with the bounce (#1677). */
  const startBounce = (direct: DirectLightResources, toon: boolean) =>
    trackSwapped(device, bounceOf(direct, toon).exact.pending, BOUNCE_LABEL)
  return {
    /** What a frame lit with these resources waits for: the lit program's compile while no ready
     *  one can light it, else nothing (`contractVariants.ts`). */
    awaited: (direct: DirectLightResources) => variants.awaited(...litKeyOf(direct)),
    /** `awaited` for what draws without the program until it landed: no frame waits (`landing`,
     *  `contractVariants.ts`). */
    landing: (direct: DirectLightResources) => variants.landing(...litKeyOf(direct)),
    /** The name of the lit program the last `awaited` returned the compile of (`contractVariants.ts`),
     *  none where it returned none: what a trace of the held frame says. */
    awaitedLabel: () => variants.awaitedLabel(),
    /** Starts the compile of the bounce program of the key these resources ask, before the probes it reads exist: the bounce wants it, and it compiles beside the probes' rigging
     *  instead of after it. Always the program with no toon data, which the bounced light's view is lit with and `bounceReady` reads, and, where the one decision of the toon
     *  program (`toonUnifiedOf`) says toon, the toon table's too. No frame waits for it (`startBounce`): once the probes are there the one without bounce is lent while it compiles. */
    askBounce: (direct: DirectLightResources) => {
      startBounce(direct, false)
      if (direct.toonUnified) startBounce(direct, true)
    },
    /** Whether the bounce program of the key these resources ask is the one a frame is lent with the probes named (`bounceGrid`): the bounced light's view is drawn only then
     *  (`toonUnifiedOf`, `setLightView`), one rule for the view and for the toon choice. A pure read: it asks nothing and compiles nothing (`litResolver.peek`; the frame's own asks
     *  are `awaited` and `bind`). */
    bounceReady: (direct: DirectLightResources) =>
      !!direct.bounceGrid && !!bounceProgram(direct, false, variants.peek)?.bounce,
  }
}

/** The lighting's calls over the per-light path of the lit programs; `onReady` is called once a
 *  pipeline swapped in lands, as when a lit program does. */
function perLightAsks(variants: ContractVariants, onReady?: () => void) {
  const landing: LandingGate = { resourcesChanged: () => onReady?.() }
  return {
    /** Whether a frame lit with these resources draws its shadowed local lights one by one (`drawLights`): the program its bind will pick
     *  has the per-light path's pipelines compiled — those that read the packed mask where `packed`, else those of masks of their own.
     *  A pure read (`peek`): it asks and compiles nothing. The projection reads it before the bind (`projectsOnePass`). */
    perLightDraws: (direct: DirectLightResources, packed: boolean) =>
      !!variants.peek(...litKeyOf(direct)).program?.perLight.ready(packed),
    /** Swaps in the per-light path's pipelines (`PerLightProgram.swappedIn`) of the one program a frame lit with these resources binds (the one it is lent, else the toon program about to be lent, else the exact one);
     *  while the exact program compiles, its own, made before its other passes (`Variant.early`), so they compile beside it, never after it (#1677):
     *  asked before the session's first image, which waits for them, started after it, no frame held — the frames meanwhile light every local light by the batched loop (`drawLights`) — and the view drawn again once they land (`landing`).
     *  Returns the compile of the program of the key itself while it is pending: the caller holds the frames on it before the first image, and its landing draws the view again after it (`onReady`).
     *  A bounce program is no image's to wait for, the first one included (#1677): none is returned for it — its compile is the bounce's ask's (`startBounce`) —, and its pipelines are started, never held. */
    askPerLight: (direct: DirectLightResources, packed: boolean) => {
      const ahead = !!direct.bounceGrid
      // The path follows the program the image will bind once compiled, never the one lent while it compiles: what it compiles follows the lights' configuration, not which compile happened to land first.
      const { program, asking, exact } = variants.resolve(...litKeyOf(direct))
      if (!exact.program) {
        exact.early?.perLight?.swappedIn(packed, landing, ahead)
        return ahead ? undefined : exact.pending
      }
      // Its pipelines are asked for the one program the frame binds, once: the one it is lent (from another table where the toon or sky table is not ready), else a toon program about to be lent (`asking`), else this one. The other is
      // not asked (it waits for its turn, when it is the one lent), so that no stand-in's pipelines are compiled for nothing.
      ;(program ?? asking ?? exact.program).perLight.swappedIn(packed, landing, ahead)
    },
  }
}

/** The lighting's calls that lay the fog over a lit image or a layer of its own. */
function fogCalls(
  state: LightingState,
  statics: Statics,
  placeholders: LightingParts['placeholders'],
) {
  return {
    /** Lays the fog over the lit image, after the lights and the sky (`fogPass`); nothing while the
     *  pass is not asked or not compiled. */
    fog: fogPass(state, statics, placeholders),
    /** The fog pass's group 0 and layout over the frame's resources, for a pass that lays the fog over a layer of its own (the hair strands'
     *  composition, `fogOverModules`); none while the pass is not asked or compiled. */
    fogBinding: () => {
      const pass = statics.fog()
      const resources = fogResourcesOf(state, placeholders)
      if (!pass?.ready || !resources) return undefined
      return { layout: pass.layout, fogSphere: pass.fogSphere, group: pass.groupOf(resources) }
    },
    /** Lays the fog over the water pass's copy of the scene (`fogBehindWaterPass`). */
    fogBehindWater: fogBehindWaterPass(state, statics, placeholders),
  }
}

/** The lighting's calls over the composition of the program the frame is lit with (`composerOf`),
 *  bound to what `state` says the frame lights. */
function compositionCalls(
  composerOf: () => Composer,
  statics: Statics,
  view: DeferredView,
  state: LightingState,
) {
  return {
    /** True once the frame's program composes the finishing in (#963); the first call compiles
     *  what it needs, and `sink` hears why it cannot. */
    composesFinish: (sink: (phase: string, error: unknown) => void) =>
      composerOf().compositions.composesFinish(sink),
    /** The compile of the lit program's finishing compositions once that program is composed
     *  (`Compositions.finishCompile`), whether a frame bound it yet or not: asked ahead of the image
     *  that finishes (`askFinish`); none once they are compiled. */
    finishCompile: (sink: (phase: string, error: unknown) => void) =>
      statics.litComposed()?.compositions.finishCompile(sink),
    /** Composes the lit image, or the one handed in, and composes again an image the canvas alone
     *  got (`composePasses`). */
    ...composePasses(composerOf, view, state),
  }
}

/** The baked light volume's light pass as the baked light module reads it
 *  (`../../modules/bakedLight/frame.ts`). */
const volumetricLightCalls = (statics: Statics) => ({
  /** The pass's pipeline, the pass made at the first ask: one of the programs no image reads the
   *  lightmap without. */
  volumetricLightProgram: () => statics.volumetricLight().pipeline,
  /** Gives back the target the lightmap's light is left in, retired with the image that may still
   *  name it, its pipeline kept: the baked light module stopped. */
  releaseVolumetricLight: statics.releaseVolumetricLight,
})

/** The name the bounce program's compile is tracked under on the compile ledger (`askBounce`). */
const BOUNCE_LABEL = 'bounce lit program'

/** The state of a lighting no frame was bound with yet. */
function newLightingState(): LightingState {
  return {
    active: undefined,
    resting: createRestingPrograms<LitProgram>(),
    direct: {},
    rawOutput: false,
    lightView: 0,
    drawn: [1, 1],
  }
}

/** The lighting's calls over its parts (`LightingParts`). */
function lightingOf(parts: LightingParts) {
  const { device, view, placeholders, tone, variants, statics, litReady, onReady } = parts
  const state = newLightingState()
  /** The composition of the program the frame is lit with: the lit chain's once a lit program is
   *  picked (it awaited it), else the unlit view's. */
  const composerOf = (): Composer =>
    (state.active && statics.litComposed()) || statics.unlitComposer
  return joined({
    uniform: view.buffer,
    /** What an absent contract resource is worth: the blend pass binds the same. */
    placeholders,
    /** The tone table the lit compositions read: baked again, when its settings or the scene's
     *  display curve changed, by the frame before the composition (`../../post/finish/toneFrame.ts`). */
    toneLut: tone,
    ...viewSetters(state, view),
    /** Settled once the lit program prepare started has landed, or failed (`LitPrograms`). */
    litReady,
    get usesContract() {
      return !!state.active
    },
    /** The lit program the frame was bound to, none for the unlit view's: the strands' light is made over its layouts and groups. */
    get litProgram() {
      return state.active
    },
    /** The view of the lit image the frame is lit for (`setLightView`, `LIT_VIEWS`), zero the lit image: the translucent layers show the
     *  same term (`../../blend/uniforms.ts`, `BlendView.lightView`). */
    get lightView() {
      return state.lightView
    },
    /** Writes the view uniform of this image (`view.ts`). */
    update: viewUpdate(state, view),
    /** Select and lazily compile the active lighting program. */
    bind: programBind(state, variants, statics, composerOf),
    settle: () => variants.settle(),
    ...variantAsks(device, variants),
    ...perLightAsks(variants, onReady),
    /** Asks for the fog pass, made at the first lit image: its compile holds the frames. */
    askFog: () => statics.askFog(),
    /** Draws the lit image's light (`lightPass`). */
    light: lightPass(state, statics, placeholders, view.buffer),
    ...volumetricLightCalls(statics),
    /** Replaces the lit image by the shading furnace test (`furnaceWgsl.ts`), `samples` samples of each set at a pixel; nothing where the frame is not lit. Returns the draws made. */
    furnace: furnacePass(state, statics),
    ...fogCalls(state, statics, placeholders),
    ...compositionCalls(composerOf, statics, view, state),
    dispose() {
      view.dispose()
      placeholders.dispose()
      tone.dispose()
      statics.release()
      variants.release()
    },
  })
}

/** The lighting's `update`: writes the view uniform of this image (`view.ts`), and keeps the size
 *  it draws. */
function viewUpdate(state: LightingState, view: DeferredView) {
  return (
    inverseViewProjection: ArrayLike<number>,
    camera: readonly number[],
    width: number,
    height: number,
    clear: ClearColor,
    diagnostic: boolean,
    direct: ArrayLike<number> = ZERO_DIRECT,
  ) => {
    const raw = diagnostic || state.rawOutput
    state.drawn[0] = width
    state.drawn[1] = height
    view.write(inverseViewProjection, camera, width, height, clear, raw, direct)
  }
}

/** The lighting's `bind`: selects, and lazily compiles, the frame's lit program (none: the unlit view),
 *  and names what the frame is lit from. */
function programBind(
  state: LightingState,
  variants: ContractVariants,
  statics: Statics,
  composerOf: () => Composer,
) {
  return (
    surface: SurfaceBuffer,
    depth: GPUTextureView,
    hdr: GPUTextureView,
    wantsContract: boolean,
    direct: DirectLightResources = {},
    onFailure?: (error: unknown) => void,
  ) => {
    // A program still compiling lends the frame the best one ready, the toon one only once its pipelines are compiled, the frame waiting for it meanwhile (`awaited`):
    // the one resolver of the frame's program (`litResolver`, `contractVariants.ts`).
    const active = (wantsContract && variants.pick(...litKeyOf(direct, onFailure))) || undefined
    state.resting.lend(state.active, active)
    state.active = active
    state.surface = surface
    state.depth = depth
    state.hdr = hdr
    state.direct = direct
    composerOf().bind(surface, hdr)
    if (state.active) statics.askFog()
  }
}

/**
 * The lighting's `light`: the surfaces cut into tiles by the class of their pixels (`tileClass.ts`),
 * then the lit image in one render pass (`createLitProgram`): written whole (the background, the
 * surfaces shown as they are, the emission), then the light of the directional lights, of the local
 * lights, and the indirect light added to it. The unlit view draws its one pass. Returns the draws made.
 */
function lightPass(
  state: LightingState,
  statics: Statics,
  placeholders: ReturnType<typeof createDeferredPlaceholders>,
  uniform: GPUBuffer,
) {
  return (encoder: GPUCommandEncoder, hdr: GPUTextureView, target?: readonly number[]) => {
    const { active, surface, depth, drawn, direct } = state
    if (!surface || !depth) throw new Error('SURFACE_NOT_BOUND')
    const [width, height] = drawn
    if (!active) {
      statics.toonData.release()
      statics.unlit.draw(encoder, hdr, surface, width, height)
      return 1
    }
    const { classification } = statics
    classification.ensure(width, height)
    classification.encode(encoder, surface.stores()[1], uniform, width, height)
    // The lightmap's light on the pixels, left in a texture the indirect pass reads (`volumetricLightPass.ts`):
    // none while its pipeline compiles, or where the image reads no lightmap.
    direct.volumetricLight = undefined
    if (direct.bakedLightVolume) {
      const gather = statics.volumetricLight()
      if (gather.ready)
        direct.volumetricLight = gather.draw(
          encoder,
          surface,
          depth,
          direct.bakedLightVolume,
          width,
          height,
        )
    }
    active.bind(surface, depth, direct, classification.lists)
    const occlusion = direct.ambientOcclusion ?? placeholders.ambientOcclusion
    // The toon data's targets are the size of the lit image's target, which the pass's attachments share.
    // A program that writes no toon data gives the targets back (retired, so the frames in flight keep them).
    let toon: ToonDataViews | undefined
    if (active.toon) toon = statics.toonData.ensure(...sizeOf(target, drawn))
    else statics.toonData.release()
    const pass = statics.colour.begin(encoder, hdr, width, height, toon)
    statics.colour.record(pass, surface, occlusion, !!toon)
    return (
      1 +
      drawLights(
        statics.colour,
        active,
        encoder,
        hdr,
        pass,
        classification.draws,
        state.lightView,
        perLightOf(state.lightView, direct),
        drawn,
        toon,
      )
    )
  }
}

/** The lighting's `furnace`: a pass over the lit image as it stands, the frame's lit program drawing the shading furnace test over the tiles the lit pass drew. */
function furnacePass(state: LightingState, statics: Statics) {
  return (encoder: GPUCommandEncoder, hdr: GPUTextureView, samples: number) => {
    const { active, drawn } = state
    if (!active) return 0
    const pass = statics.colour.resume(encoder, hdr, drawn[0], drawn[1])
    const made = active.drawFurnace(pass, statics.classification.draws, samples)
    pass.end()
    return made
  }
}

/** The size of the lit image's target: given by the caller, else the size drawn. */
const sizeOf = (target: readonly number[] | undefined, drawn: readonly number[]) =>
  [target?.[0] ?? drawn[0], target?.[1] ?? drawn[1]] as const

/** The shadowed local lights the frame lights one by one (`DirectLightResources.perLight`), where the view shows the whole lighting;
 *  else none, and the batched loop lights them. */
const perLightOf = (lightView: number, direct: DirectLightResources) =>
  (lightView === 0 || lightView === 3) && !direct.sampled ? direct.perLight : undefined

/**
 * The lights of the lit image, one driver for both paths: the steps of `litSteps` in their order, into the pass `pass` the colour
 * began. On the batched path they are the indirect light's, the sun's and the local lights', one pass. With per-light lights
 * (`shadowOnePassProjection` false) the pass is ended before each light's draw and begun again over the image as it stands
 * (`resume`), the light's mask encoded between them (`PerLightLights.encodeMask`): the lights are drawn in the order of their
 * records, after the indirect light's draw, which the first pass holds with the sun's and the local lights' and followed, where the toon diffuse is unified, by its step (lights that read the packed mask of the one-pass
 * projection, `clusteredDeferredShading` false, have none to encode: their draws stay in the pass). While the path's pipelines compile —
 * read here, swapped in by the frame's entry (`askPerLight`), no frame held — the image is lit as the batched path lights it: the local
 * lights' step lights every local light by the whole loop, the shadowed ones by their lanes of the packed mask — the image
 * `clusteredDeferredShading` true draws —, no per-light step is drawn and no mask encoded. With masks of their own
 * (`shadowOnePassProjection` false) the frame projects its shadowed lights in one pass meanwhile, where that pass's pipelines are
 * compiled (`projectsOnePass`), and the loop reads that packed mask, written this frame; where they are not, it reads the lighting's
 * stand-in, the shadowed lights left dark there, until a landing draws the view again. Returns the draws made.
 */
function drawLights(
  colour: Statics['colour'],
  active: LitProgram,
  encoder: GPUCommandEncoder,
  hdr: GPUTextureView,
  first: GPURenderPassEncoder,
  draws: GPUBuffer,
  lightView: number,
  lights: PerLightLights | undefined,
  [width, height]: readonly number[],
  toon: ToonDataViews | undefined,
) {
  // The lights drawn one by one: none while the path cannot draw them, the batched loop lighting them all.
  const perLight = lights?.ready() && active.perLight.ready(!lights.mask) ? lights : undefined
  let pass = first,
    made = 0
  for (const step of litSteps(lightView, perLight ? perLight.count : 0)) {
    // The lights that read the packed mask have no mask to encode between their draws: the pass goes on.
    if (typeof step === 'number' && perLight!.mask) {
      pass.end()
      perLight!.encodeMask(encoder, step)
      pass = colour.resume(encoder, hdr, width, height, toon)
    }
    made += active.drawStep(pass, draws, step, perLight)
  }
  // The toon data the lights added, in a pass of the lit image's one target: the pass that wrote it cannot read it.
  if (toon) {
    pass.end()
    pass = colour.resume(encoder, hdr, width, height)
    made += active.drawStep(pass, draws, 'toon', perLight, toon)
  }
  pass.end()
  return made
}

/** What the fog passes are bound to this frame, none while the frame is not lit or bound. */
function fogResourcesOf(
  state: LightingState,
  placeholders: ReturnType<typeof createDeferredPlaceholders>,
): FogPassResources | undefined {
  const { active, surface, depth, direct } = state
  if (!active || !surface || !depth || !direct.lights) return undefined
  return {
    surface,
    depth,
    lights: direct.lights,
    fog: direct.fog ?? placeholders.fog,
    lightShaft: direct.lightShaft ?? placeholders.lightShaft,
    haze: direct.haze ?? placeholders.hazeVolume,
  }
}

/** The lighting's `fog`: the fog laid over the lit image, once the lights and the sky are in it —
 *  holding its light out where `holdout` says, the loading mist over it where `mist` says —, from the resources the frame was bound to (`bind`): its light buffer, the fog's cubemap and volume,
 *  the light shafts' mask and the haze's volume, each by its stand-in where the image has none. */
function fogPass(
  state: LightingState,
  statics: Statics,
  placeholders: ReturnType<typeof createDeferredPlaceholders>,
) {
  return (encoder: GPUCommandEncoder, hdr: GPUTextureView, holdout = false, mist = false) => {
    const pass = statics.fog()
    const resources = fogResourcesOf(state, placeholders)
    if (!pass || !resources) return
    pass.draw(encoder, hdr, resources, state.drawn[0], state.drawn[1], holdout, mist)
  }
}

/** The lighting's `fogBehindWater`: the fog over the scene without the thin water, at the depths the water pass's copy holds, from the
 *  resources the frame was bound to; nothing while the fog pass is not asked or compiled. */
function fogBehindWaterPass(
  state: LightingState,
  statics: Statics,
  placeholders: ReturnType<typeof createDeferredPlaceholders>,
) {
  return (
    encoder: GPUCommandEncoder,
    target: GPUTextureView,
    waterDepth: GPUTextureView,
    width: number,
    height: number,
  ) => {
    const pass = statics.fog()
    const resources = fogResourcesOf(state, placeholders)
    if (!pass?.ready || !resources) return
    pass.drawBehindWater(encoder, target, resources, waterDepth, width, height)
  }
}

/** The size of the image a composition reads, `drawn`, of the display it shows it at, `shown`, and
 *  of the surfaces a debug view's as-is pixels are read from, `surface` (`drawn` where absent). */
type ComposeSource = {
  drawn: readonly number[]
  shown: readonly number[]
  surface?: readonly number[]
}
/** A source at the display's size: read pixel for pixel. */
const AT_DISPLAY: ComposeSource = { drawn: [1, 1], shown: [1, 1] }

/** The composition's passes, their views set at each frame: into the display colour (`target`) alone
 *  (`plain`), into it and the canvas (`shown`) at once (`presented`), or into the canvas alone
 *  (`canvasOnly`). */
function composeDescriptors() {
  const target = clearedAttachment()
  const shown = clearedAttachment()
  const descriptor = (label: string, colorAttachments: GPURenderPassColorAttachment[]) => ({
    label,
    colorAttachments,
  })
  return {
    target,
    shown,
    plain: descriptor(HDR_COMPOSITION_PASS, [target]),
    presented: descriptor(HDR_PRESENT_PASS, [target, shown]),
    canvasOnly: descriptor(HDR_PRESENT_PASS, [shown]),
  }
}

/** What an image composed onto the canvas alone keeps, the view's own, to be composed again into
 *  the display colour (`recompose`): the background, the image the chain left and its finishing,
 *  whether it held as-is pixels, whether it was drawn below the display's size (`upscales`) and
 *  whether its lit chain sharpens (`sharpens`), the
 *  composer it was composed with, the lit image and the surfaces that composer was bound to, and
 *  the view's own copy of the view uniform it read (`viewUniformCopy`). The composer is the
 *  lighting's one, which another view's image binds to its own: what it is bound to is kept
 *  beside it and bound again (`recompose`); another view's image rewrites none of the rest. */
export interface KeptComposition {
  clear: GPUColor
  composed: ComposedImage | undefined
  asIs: boolean
  upscales: boolean
  sharpens: boolean
  composer: Composer
  hdr: GPUTextureView
  surface: SurfaceBuffer
  own: GPUBuffer
}

/** The lighting's `compose`, `keep` and `recompose`, one draw (`composeDraw`); `state` names the lit
 *  image and the surfaces the frame's composer was bound to (`bind`). */
function composePasses(composerOf: () => Composer, uniform: DeferredView, state: LightingState) {
  const draw = composeDraw()
  return {
    /** Composes the lit image, or the one handed in, and keeps what composes again an image the
     *  canvas alone got (`composePass`). */
    compose: composePass(composerOf, uniform, state, draw),
    /** What `compose` keeps of an image for the canvas alone, composing nothing now (`keepPass`). */
    keep: keepPass(composerOf, uniform, state),
    /** Composes again an image composed onto the canvas alone, or kept for it (`recomposePass`). */
    recompose: recomposePass(draw),
  }
}

/** The lighting's `compose`: composes the lit image, or `composed`: the temporal output, or the
 *  effect chain's, finished by its group when it has one and the composition's finishing pipelines
 *  are compiled (`finishes`; else plain), a debug view's as-is pixels drawn over it from the
 *  surfaces; reading none when `asIs` says none is in the frame, with the composer of the program
 *  the frame is lit with (`composerOf`). `source` is the size of the image composed and the
 *  display's, which it upscales to where it was drawn below it (`writeSource`); none, an image at
 *  the display's size. With a `presentation`, the display colour `view` is written as well, unless
 *  the view hands `own`, its own copy of the view uniform (`viewUniformCopy`): nothing reads the
 *  display colour this image, the canvas alone gets it, read through that copy, the lighting's
 *  copied into it once its words are written; what composes it again is returned
 *  (`KeptComposition`), none else. */
function composePass(
  composerOf: () => Composer,
  uniform: DeferredView,
  state: LightingState,
  draw: ReturnType<typeof composeDraw>,
) {
  return (
    encoder: GPUCommandEncoder,
    view: GPUTextureView,
    clear: GPUColor,
    presentation?: GPUTextureView,
    composed?: ComposedImage,
    asIs = true,
    source: ComposeSource = AT_DISPLAY,
    own?: GPUBuffer,
  ): KeptComposition | undefined => {
    const composer = composerOf(),
      copy = presentation && own
    const composition = composer.composition(composed, asIs, copy)
    const upscales = uniform.writeSource(source.drawn, source.shown, source.surface),
      sharpens = uniform.sharpens()
    if (!composition) throw new Error('SURFACE_NOT_BOUND')
    // The canvas alone: the lighting's words copied into the view's own first, which it reads.
    if (copy) uniform.copyInto(encoder, copy)
    draw(
      encoder,
      composer,
      composition,
      view,
      clear,
      composed,
      upscales,
      sharpens,
      presentation,
      !!copy,
    )
    if (!copy) return undefined
    const { hdr, surface } = state
    return {
      clear,
      composed,
      asIs,
      upscales,
      sharpens,
      composer,
      hdr: hdr!,
      surface: surface!,
      own: copy,
    }
  }
}

/** The lighting's `keep`: what `compose` keeps of an image for the canvas alone, read through `own`,
 *  composing nothing now: the canvas is taken later and the image composed onto it then
 *  (`recompose`) — a paced image, at its slot (`frame/loop/slot.ts` `presentAtSlot`). */
function keepPass(composerOf: () => Composer, uniform: DeferredView, state: LightingState) {
  return (
    encoder: GPUCommandEncoder,
    clear: GPUColor,
    composed: ComposedImage | undefined,
    asIs: boolean,
    source: ComposeSource,
    own: GPUBuffer,
  ): KeptComposition => {
    const composer = composerOf()
    if (!composer.composition(composed, asIs, own)) throw new Error('SURFACE_NOT_BOUND')
    const upscales = uniform.writeSource(source.drawn, source.shown, source.surface),
      sharpens = uniform.sharpens()
    uniform.copyInto(encoder, own)
    const { hdr, surface } = state
    return {
      clear,
      composed,
      asIs,
      upscales,
      sharpens,
      composer,
      hdr: hdr!,
      surface: surface!,
      own,
    }
  }
}

/** The lighting's `recompose`: composes again into `view` alone an image composed onto the canvas
 *  alone, or kept for it (`keep`), from what it kept (`KeptComposition`): its composer bound again
 *  to the view's own lit image and surfaces, read through the view's own copy of the uniform — the
 *  words the canvas got, whatever view lit the shared lighting or wrote its uniform since. Onto
 *  `canvas` instead where one is handed: alone where its pipeline is compiled, `view` with it until
 *  then (`composeDraw`). */
function recomposePass(draw: ReturnType<typeof composeDraw>) {
  return (
    encoder: GPUCommandEncoder,
    view: GPUTextureView,
    kept: KeptComposition,
    canvas?: GPUTextureView,
  ) => {
    const { composer, composed } = kept
    composer.bind(kept.surface, kept.hdr)
    const composition = composer.composition(composed, kept.asIs, kept.own)
    if (!composition) throw new Error('SURFACE_NOT_BOUND')
    draw(
      encoder,
      composer,
      composition,
      view,
      kept.clear,
      composed,
      kept.upscales,
      kept.sharpens,
      canvas,
      !!canvas,
    )
  }
}

/** The draw of `composition` by `composer`'s pipelines into `view`, and the canvas `presentation`
 *  with it (`compose`): the canvas alone where `alone` says, until its pipeline lands both, through
 *  what is compiled already — the one that drops the tests the image answers false, its source at
 *  the display's size (`upscales`), its colour fringe (`ComposedImage.fringes`) and its sharpening
 *  (`sharpens`), once compiled (`compositions.ts`). */
function composeDraw() {
  const { target, shown, plain, presented, canvasOnly } = composeDescriptors()
  const groups: GPUBindGroup[] = []
  return (
    encoder: GPUCommandEncoder,
    composer: Composer,
    composition: NonNullable<ReturnType<Composer['composition']>>,
    view: GPUTextureView,
    clear: GPUColor,
    composed: ComposedImage | undefined,
    upscales: boolean,
    sharpens: boolean,
    presentation?: GPUTextureView,
    alone = false,
  ) => {
    target.view = view
    target.clearValue = clear
    if (presentation) {
      shown.view = presentation
      shown.clearValue = clear
    }
    const { compositions } = composer,
      finish = compositions.finishes(!!composed?.finish) ? composed?.finish : undefined,
      fringes = composed?.fringes ?? true,
      { input } = composition
    const canvas = alone
      ? compositions.canvas(input, !!finish, upscales, fringes, sharpens)
      : undefined
    const kind = presentation ? 'present' : 'draw'
    const pipeline =
      canvas ?? compositions.pipeline(input, !!finish, kind, upscales, fringes, sharpens, !alone)
    // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
    // next write made one, at each image.
    groups[0] = composition.group
    if (finish) groups[1] = finish
    if (groups.length !== (finish ? 2 : 1)) groups.length = finish ? 2 : 1
    drawFullscreenTriangle(
      encoder,
      canvas ? canvasOnly : presentation ? presented : plain,
      pipeline,
      groups,
    )
  }
}
