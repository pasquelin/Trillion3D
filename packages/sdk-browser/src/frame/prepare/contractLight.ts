import {
  sampledLightsKey,
  lightsFrontLayer,
  unlitSampledCutsOff,
} from '../../modules/sampledLights/engine.ts'
import { indirectWordsView } from '../../lighting/bounce/screen/indirectWordsHeld.ts'
import {
  askLightPatternPrograms,
  lightPatternResources,
} from '../../modules/lightPatterns/engine.ts'
import { densityVolumeShadowBufferOf, volumeShadowsOn } from '../../modules/volumes/engine.ts'
import { bendResourcesOf } from '../../lighting/contactShadow/bendTarget.ts'
import { lightProfileResources, profiledLights } from '../../modules/lightProfiles/engine.ts'
import { picturedRectLights } from '../../modules/rectLightPictures/engine.ts'
import {
  ambientCubemapOn,
  ambientCubemapResources,
} from '../../lighting/deferred/ambientCubemapFrame.ts'
import { someRowSurface } from '../../geometry/pages/rowSurfaces.ts'
import { isToonSurface } from '../../materials/surface/pixelModel.ts'
import { LIGHT_SETTINGS } from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import type { LitPrograms } from '../../lighting/deferred/contractVariants.ts'
import {
  FULL_CONTRACT,
  cutsIn,
  widen,
  type ContractKey,
  type LitPass,
} from '../../lighting/deferred/contractCuts.ts'
import { supportsMultipleClosures } from './closures.ts'
import { limitOf } from '../../materials/closures/closureLimit.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { cubeCapturesMade } from '../render/cubeCaptureState.ts'
import { skyLightReadOf } from '../render/skyLightState.ts'
import { cloudShadowOf } from '../render/encodeCloudShadow.ts'
import {
  pagedShadowConsumerResources,
  pagedShadowPerLight,
  pagedShadowMapMask,
  pagedMapShadowedLightGrid,
  pagedShadowSunShadowMask,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowConsumers.ts'
import {
  shadowsOn,
  volumetricShadowsOn,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { marksVolumeVoxels } from '../../blend/radianceMarkSetting.ts'
import { taaWanted } from '../backend/state/gpu.ts'
import { skyOcclusionRead } from '../../lighting/distanceField/ao/state.ts'
import { skyOcclusionPlanned } from '../render/encodeSkyOcclusion.ts'
import { toonDataOn, toonTexelsOf } from '../../lighting/toon/buffer.ts'
import { followToonProfiles } from '../../lighting/toon/follow.ts'
import { capsuleIndirectPlanned } from '../../lighting/bodyShadows/planned.ts'
import { capsuleIndirectRead } from '../../lighting/bodyShadows/indirectRead.ts'
import { lobesHeld, rowsWearLobes } from './lobesTarget.ts'
import { castsContactShadows } from '../../lighting/contactShadow/frame.ts'
import { bounceRigOwed, litProbes, litView, wantsContractLighting } from './lit.ts'
import { tracesFrontLayer } from '../../lighting/reflections/settings.ts'
import { readThinWaterSetting } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { readViewProbeSetting } from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import {
  waterExclusionVolumes,
  waterRipplesOn,
  ripplesFit,
  waterKeepsSun,
  waterTraces,
} from '../../modules/water/engine.ts'
import { waterCausticsOn } from '../../modules/water/caustics/engine.ts'
import type { BlendVariant } from '../../blend/variant.ts'
import { oitProgramsAsked } from '../../blend/oit/oitDevice.ts'
import { settingsRevision } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { readOrderIndependentTranslucencySetting as readOitSetting } from '../../../../sdk-core/src/contracts/orderIndependentTranslucencyOptions.ts'
import { firstImageShown, track, trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import { drawsLit, lightViewCode } from '../../visibility/shader/shadeMode.ts'
import { unlitLights } from '../render/captureLights.ts'
import { fogReadOf } from '../render/fogSphereGpu.ts'
import { bakedLightVolumeOf } from '../../modules/bakedLight/engine.ts'
import { frameRecord } from '../frameRecord.ts'
import { fillSlotResources } from '../slots/run.ts'
import { sortedTranslucencyRuns } from '../../modules/sortedTranslucency/world/engine.ts'

/** Whether the image can hold an as-is pixel: a row showed a surface as-is, or a diagnostic view
 *  the resolve paints writes the flag — a view of the lit image writes none (`drawsLit`).
 *  Otherwise every share is 0, and TAA and composition read no flags (OMB-11). */
export const readsAsIs = ({ vis, run }: WebgpuPagesRuntime) =>
  vis.asIsShown || !drawsLit(run.diagnostic)

/** Whether the surfaces `pass` lights carry an anisotropic or clear-coat lobe: its programs then
 *  hold the lobe code. The opaque lit passes', a row's that the targets hold the lobes of; the
 *  translucent layers', their items' (`refreshBlendScene`). */
function lobedFor(pass: LitPass, rt: WebgpuPagesRuntime) {
  if (pass === 'blend') return rt.blendState.lobed
  return lobesHeld(rt) && rowsWearLobes(rt)
}

/** Whether the surfaces `pass` lights cast contact shadows: the opaque lit passes' alone (`castsContactShadows`); a blend
 *  pass's cut is the scene's (`TranslucentScene`), the frame's key leaves it out. */
const contactFor = (pass: LitPass, rt: WebgpuPagesRuntime) =>
  pass === 'opaque' && castsContactShadows(rt)

/** Whether a light, or an object the surfaces `pass` lights belong to — the roots' for the opaque passes, the blend
 *  items' for the translucent layers —, is in a light group set other than the default's (channel 0 alone):
 *  the lit programs hold the test of the channels then, else none (`ContractKey.channelless`). */
const channelledFor = (pass: LitPass, rt: WebgpuPagesRuntime) =>
  rt.lights.store.channelled > 0 ||
  (pass === 'opaque' ? rt.vis.rootOffsets.channelled() > 0 : rt.blendState.channelled)

/** The key a first frame of `pass` asks for, fresh: the declared lights' and the pass's lobes, the
 *  shadow code only where a light takes a shadow (`shadowsOn`), the contact shadows' where the pass
 *  casts them. */
const keyFor = (pass: LitPass, rt: WebgpuPagesRuntime) => contractKey(rt, pass, shadowsOn(rt))

/** The lit programs prepare compiles beside the others when the image wants the contract (#1362),
 *  without bounce — the bounce's are no first image's (`startBounceLitPrograms`, #1677) —; a failed
 *  one is said, then or later. The one it starts is the one the first frame asks for (`keyFor`),
 *  read off the declared lights. */
export const litPrograms = (rt: WebgpuPagesRuntime): LitPrograms => ({
  precompile: wantsContractLighting(rt),
  key: keyFor('opaque', rt),
  toon: toonUnifiedOf(rt, litView(rt)),
  onFailure: (error) => rt.diag.diagnosticFailure('direct-lighting-program-failed', error),
  fogSphere: rt.setup.fogSphere,
})

/** Each runtime's variant of the world (`worldVariant`) and what it was made at: the settings' revision, whether the world holds a water
 *  exclusion volume, the device. */
const asked = new WeakMap<
  WebgpuPagesRuntime,
  {
    variant: BlendVariant
    settings: number
    exclusion: boolean
    ripples: boolean
    device: GPUDevice | undefined
  }
>()

/**
 * What the world asks of the blend programs now (`BlendVariant`): the project switch `sortedTranslucentPixels` while the sorted translucency module runs (`sortedTranslucencyRuns`), so a write of it, or a turn of the module, after the open is
 * followed as the object shadow's is (`followBlendWorld`); on a device that cannot bind the sorted buffers it asks nothing, and says so once
 * (`oitProgramsAsked`). Read at every frame's entry, it is kept while nothing it reads moved — the settings' revision (`settingsRevision`),
 * the water's exclusion volumes, whether its ripples are drawn, the device —: an entry at rest makes no variant. A context nothing tracks (a kit's) has no revision and is
 * read each time.
 */
export function worldVariant(rt: WebgpuPagesRuntime): BlendVariant {
  const settings = settingsRevision(rt.context),
    exclusion = waterExclusionVolumes(rt).volumes.size > 0,
    ripples = waterRipplesOn(rt),
    device = rt.gpu.device,
    held = asked.get(rt)
  if (
    held &&
    held.settings === settings &&
    held.exclusion === exclusion &&
    held.ripples === ripples &&
    held.device === device
  )
    return held.variant
  // Only a volumetric caster's surfaces read their object's shadow back: a scene of panes alone keeps the programs as they were.
  const objectShadow = volumetricShadowsOn(rt)
  const variant: BlendVariant = {
    exclusion,
    ripples: ripples && ripplesFit(device, exclusion),
    objectShadow,
    // The read folds the sorting's depth into its table where the device's textures are short (`grantsOit`).
    // The sorted translucency module off asks no stage, as the switch off does (`sortedTranslucencyRuns`).
    oit: oitProgramsAsked(
      sortedTranslucencyRuns(rt.context) && readOitSetting(rt, 'sortedTranslucentPixels'),
      device,
      objectShadow,
    ),
  }
  if (!held) asked.set(rt, { variant, settings, exclusion, ripples, device })
  else {
    held.variant = variant
    held.settings = settings
    held.exclusion = exclusion
    held.ripples = ripples
    held.device = device
  }
  return variant
}

/** The variant the programs are built for: the programs in place keep their object shadow and sorting verdicts (their layout is the one bound),
 *  only `followBlendWorld` builds them for the settings'; the world's where there are none. The water's cut is the world's. */
const heldVariant = (rt: WebgpuPagesRuntime): BlendVariant => {
  const world = worldVariant(rt),
    programs = rt.vis.blendPipelines
  return programs
    ? { ...world, objectShadow: programs.world.objectShadow, oit: !!programs.world.oit }
    : world
}

/** What the blend programs are built with (`createWebgpuBlendPipelines`): the session's
 *  context, and the key each pass's first frame asks for, as the lit programs' (`keyFor`); a failed
 *  variant is said, the pass's twin lighting in its place; how they cut at a view's plane (the
 *  project switch, `../../gpu/core/clipDistances.ts`) and whether they read the clouds' shade per
 *  vertex (the project switch `cloudShadowOnTranslucent`, `../../blend/cloudVertex.ts`), how their
 *  fragments read a light's shadow (the project switches `shadowTranslucentQuality` and
 *  `shadowTranslucentLocalLights`, `../../lighting/direct/shadowWgsl.ts`), whether they light a
 *  rectangle light as a rectangle (`translucentRectLights`), whether the settings trace the
 *  transparents' front layer (`reflectionFrontLayer`, the front stage compiled), and whether the
 *  temporal pass runs (`layerMotion`: the layers' motion pass started with each program). */
export const blendContext = (rt: WebgpuPagesRuntime) => {
  const lit = (pass: LitPass) => ({
    precompile: wantsContractLighting(rt),
    key: keyFor(pass, rt),
    onFailure: (error: unknown) =>
      rt.diag.diagnosticFailure('forward-lighting-program-failed', error),
  })
  return {
    ...rt.context,
    lit: lit('blend'),
    // Cut at a view's plane in every world: a planar mirror's view writes its plane (`planeClippingFor`).
    clipping: rt.setup.planeClipping,
    cloudShade: rt.blendState.cloudShade,
    translucentShadow: rt.setup.translucentShadow,
    translucentRectLights: rt.setup.translucentRectLights,
    sampledFront: lightsFrontLayer(rt),
    fogSphere: rt.setup.fogSphere,
    // The programs in place keep their object shadow and sorting verdicts (their layout is the one bound): only `followBlendWorld` builds them for the settings'.
    world: heldVariant(rt),
    closures: limitOf(rt.vis),
    rasters: rt.vis.rasters,
    frontLayer: tracesFrontLayer(rt),
    layerMotion: taaWanted(rt.gpu),
    waterReflects: waterTraces(rt),
    radianceMark:
      readViewProbeSetting(rt, 'viewProbeTranslucencyReflectionsProbeCache') ||
      marksVolumeVoxels(rt),
    waterSeparate: () => waterKeepsSun(rt),
    waterSunTrace: readThinWaterSetting(rt, 'thinWaterShadersSupportPagedShadowFiltering'),
  }
}

/**
 * The contract program a frame lights with, keyed on stable state alone, the kinds the store
 * counts as its lights change (#1362, `createLightKinds`): narrow while the scene's lights fit a tile list (#849); shadow
 * code while a light declares a shadow and `shadowed`, the shadow raster is fitted (#1249), the
 * read of a kind of light (a sun's, a local light's) while a light of that kind declares one;
 * rectangle code while a light is a rectangle (#1369); lobe code while a surface
 * the pass lights carries a lobe (`lobed`, `../../materials/surface/physicalLobes.ts`); contact shadow code
 * while the pass casts them (`contact`, `castsContactShadows`); the test of the light groups while a light or
 * an object is in a set other than the default's (`channelled`, `channelledFor`: the pass's objects); the cube code
 * while the image sets an ambient cubemap (`cubed`; the opaque lit passes' alone: a translucent surface takes none). Never on a slot held
 * this frame: a lamp that moves, a page that comes and goes, asks no other program. Written into
 * `key`, fresh unless a frame hands in the one it reuses from one image to the next.
 */
function contractKey(
  rt: WebgpuPagesRuntime,
  pass: LitPass,
  shadowed: boolean,
  key: Partial<ContractKey> = {},
) {
  const { store } = rt.lights,
    sun = store.shadowedSuns > 0,
    local = store.shadowedLocals > 0,
    rect = store.rects > 0
  // The simple lights follow the scene's in rank: the room they keep counts, never their number of the image, so that the program does not flip with them.
  key.narrow = store.count + store.simple.capacity <= LIGHT_SETTINGS.tileLights
  key.unshadowed = !shadowed || !(sun || local)
  key.rectless = !rect
  key.sunless = !key.unshadowed && !sun
  key.localless = !key.unshadowed && !local
  key.lobeless = !lobedFor(pass, rt)
  key.contactless = !contactFor(pass, rt)
  key.channelless = !channelledFor(pass, rt)
  // The profile atlas's programs also bind the rectangle lights' pictures (`LightProfileBindings.rectAtlas`); a profiled lamp
  // counts while the light profiles module runs (`profiledLights`), a pictured rectangle while the rect light pictures module
  // runs (`picturedRectLights`).
  key.profileless = profiledLights(rt) === 0 && picturedRectLights(rt) === 0
  key.cubeless = !(pass === 'opaque' && ambientCubemapOn(rt))
  // The opaque passes read the cube captures while any is made.
  key.captureless = !(pass === 'opaque' && cubeCapturesMade(rt))
  // The opaque passes read the shadows the density volumes cast while the scene has volumes that cast them.
  key.volumeShadow = pass === 'opaque' && volumeShadowsOn(rt)
  // The opaque passes multiply their sun by the caustics of the water where the image may draw them.
  key.caustics = pass === 'opaque' && waterCausticsOn(rt)
  // The opaque passes loop over a pixel's closures while the view's pixels hold several (`supportsMultipleClosures`).
  key.closures = pass === 'opaque' && supportsMultipleClosures(rt)
  // The sampled lighting lights the local lights (and the suns, if it is asked to) of the opaque passes once it is lighting them (`sampledLightsKey`).
  sampledLightsKey(rt, pass === 'opaque', key)
  return key as ContractKey
}

/** The ask each runtime's frame entry last made of the lit program (`askedOf`), by runtime. */
const askedKeys = new WeakMap<WebgpuPagesRuntime, number>()

/** The lit program's ask as one number: the lists' width, the bounce, the cuts, the tables planned and the toon choice. */
const askedOf = (key: DirectLightResources) =>
  ((cutsIn(key) * 2 + +!!key.narrow) * 2 + +!!key.bounceGrid) * 16 +
  +!!key.skyPlanned * 8 +
  +!!key.capsulePlanned * 4 +
  +!!key.toonUnified

/** The lit program the frame waits for (#1362): while the image wants the contract and no compiled
 *  program can light it, its compile — never the unlit stand-in meanwhile —, else nothing. */
export function litProgramPending(rt: WebgpuPagesRuntime) {
  const { deferred } = rt.gpu
  if (!deferred || !wantsContractLighting(rt)) return
  // A lit image already has its program: nothing to read (`deviceAnswering` asks every frame), unless a toon program is wanted or bound: a toon material or the setting turning on asks for
  // it in the middle of the session, and a toon program bound when the toon leaves is not the plain one's, which the session may never have compiled (a table precompiled for the toon
  // alone): the frame waits for the program the resolver lends for the key now (`toonUnifiedOf`).
  if (deferred.usesContract && !toonDataOn(rt) && !deferred.litProgram?.toon) return
  // The key is the pure planned one (`pickKeyOf`), the one the asks read, its sampled cuts as the frame's entry finds them (`imageSampledCuts`): off while their program compiles, the frame lit
  // meanwhile by the one that walks the lights, never held for it. The image may bind another key: where its `litPass` point fails to light it, the encode turns the cuts off again, and the
  // bind takes that key's program, compiled before, or the ready program the resolver lends while it compiles (`litResolver`) — never a frame held at the encode. A frame already lit by the
  // toon program the choice wants, whose ask is the one last resolved, has nothing to wait for.
  const key = pickKeyOf(rt)
  imageSampledCuts(rt, key)
  const asked = askedOf(key)
  if (deferred.litProgram?.toon === !!key.toonUnified && askedKeys.get(rt) === asked) return
  askedKeys.set(rt, asked)
  const pending = deferred.awaited(key)
  if (pending)
    heldAsks.set(rt, {
      program: deferred.awaitedLabel() ?? null,
      toon: !!key.toonUnified,
      bounce: !!key.bounceGrid,
      narrow: !!key.narrow,
      sampled: !!key.sampled,
      sampledSun: !!key.sampledSun,
    })
  return pending
}

/** What the frame was last held on the lit program for (`litProgramPending`), by runtime, written
 *  only as a frame is held on it, once an ask (`askedKeys`): the name of the program it waits for
 *  as its table compiles it, read of the one resolution that held it (`awaitedLabel`) — the one
 *  without the bounce where the frame asked the bounce (#1677) —, the toon program wanted, the
 *  bounce asked, the lists' width and the sampled cuts. */
const heldAsks = new WeakMap<
  WebgpuPagesRuntime,
  {
    program: string | null
    toon: boolean
    bounce: boolean
    narrow: boolean
    sampled: boolean
    sampledSun: boolean
  }
>()

/** The lit program a frame waits for, said for a trace (`traceHeldOnAnswer`): what it was held for
 *  (`heldAsks`), whether the toon decision holds the frame (a toon program wanted or bound), and
 *  the program the frame is lit with. None before a frame was held on it. */
export function litProgramAwaitedWhy(rt: WebgpuPagesRuntime) {
  const held = heldAsks.get(rt)
  if (!held) return null
  const deferred = rt.gpu.deferred,
    bound = deferred?.litProgram
  return {
    ...held,
    toonHold: toonDataOn(rt) || !!bound?.toon,
    boundToon: bound ? !!bound.toon : null,
    lit: !!deferred?.usesContract,
  }
}

/**
 * At prepare and a frame's entry, the lobe code its lit passes need — the opaque lit passes' where a row wears a
 * lobed surface, the translucent layers' where their items carry a lobe —, asked off the frame, the frame held while none can light it (`track`):
 * never an image of a lobed surface drawn without its lobes (#1483). After the first image that is the last
 * resort: an object or a value that brings a lobe joins once its program landed (`surfacePrograms.ts`). A pass waits for its program
 * with every code path (`lobedKeyOf`), which lights any lobed frame (`servingOf`); its own, asked by the frame, then
 * takes over. Where the scene holds a lobed surface that no resident row wears yet (`ShadeCensus.lobed`),
 * prepare (`preparing`) asks that program too, held as the first image's programs are: the rows that
 * stream in with the first images wear it, and the image they join binds it (#1677). After prepare it
 * is started ahead (`startLobedProgram`). O(1) once each landed, nothing asked by a scene without a lobe.
 */
export function askLobedPrograms(rt: WebgpuPagesRuntime, device: GPUDevice, preparing = false) {
  if (!wantsContractLighting(rt)) return
  askLightPatternPrograms(rt, device)
  const { deferred } = rt.gpu
  // The fog pass is asked now, the frames waiting for its compile, not at the first image it lays fog on.
  deferred?.askFog()
  if (deferred && (rowsWearLobes(rt) || (preparing && rt.vis.shadeCensus?.lobed)))
    track(device, deferred.awaited(lobedKeyOf(rt)), true, 'lobed lit program')
}

/** By each frame entry, and by prepare once the programs the first image binds landed
 *  (`startProgramsAhead`): the lit programs a bounce the host wants and a world it lights
 *  (`bounceRigOwed`) binds once its probes are there (`askBounce`): the one the bounced light's view
 *  reads, and the toon one where the decision says toon, started beside the probes' rigging, not
 *  after it (the key follows what the bounce wants, not the grid it has). No image waits for them,
 *  the first one included (#1677): a frame is lent the program without bounce meanwhile. */
export function startBounceLitPrograms(rt: WebgpuPagesRuntime) {
  if (wantsContractLighting(rt) && bounceRigOwed(rt)) rt.gpu.deferred?.askBounce(pickKeyOf(rt))
}

/** What a surface, or a light, asks of the lit program, a bit each: the lobes' code, the contact
 *  shadows' rays, the toon data, the loop over a pixel's closures. */
export const NEEDS = { lobes: 1, contact: 2, toon: 4, closures: 8 } as const

const wide: DirectLightResources = frameRecord({})

/** The key of the program that lights the image as it is and with what `needs` ask besides, whatever
 *  lights and objects join it (`widen`): one program lights the whole image, so the needs are
 *  written over the key of the one in place, the toon data and the several closures a pixel holds
 *  with it. One object, rewritten at each call. */
export function wideKeyOf(rt: WebgpuPagesRuntime, needs: number) {
  Object.assign(wide, pickKeyOf(rt))
  imageSampledCuts(rt, wide)
  if (needs & NEEDS.lobes) wide.lobeless = false
  if (needs & NEEDS.contact) wide.contactless = false
  if (needs & NEEDS.closures) wide.closures = true
  // After the sampled cuts, which decide the toon choice anew.
  if (needs & NEEDS.toon) wide.toonUnified = toonUnifiedOf(rt, litView(rt))
  widen(wide)
  return wide
}

/** The key of the lobed lit program the frames wait for: every code path before the first image,
 *  whose own key is not known whole; after it, the one the image binds, which any ready program that
 *  lights it lends itself for — never the wide one, which no image asks (`startLobedProgram`). */
function lobedKeyOf(rt: WebgpuPagesRuntime) {
  if (!rt.gpu.device || !firstImageShown(rt.gpu.device)) return FULL_CONTRACT
  const key = pickKeyOf(rt)
  imageSampledCuts(rt, key)
  key.lobeless = false
  return key
}

/** By each frame entry (`startProgramsAhead`): the lit program with lobes whatever lights and objects
 *  join (`wideKeyOf`), started where the scene holds a lobed surface (`ShadeCensus.lobed`), whichever
 *  rows are resident, no frame held — the row a move streams in finds it made, and
 *  `askLobedPrograms` holds none. Asked again where its key moved, never once it landed or was
 *  refused. */
export function startLobedProgram(rt: WebgpuPagesRuntime) {
  const { deferred } = rt.gpu
  if (!deferred || !rt.vis.shadeCensus?.lobed || !wantsContractLighting(rt)) return
  const { device } = rt.gpu
  const key = device && firstImageShown(device) ? wideKeyOf(rt, NEEDS.lobes) : FULL_CONTRACT,
    asked = askedOf(key)
  if (lobedSettled.get(deferred) === asked) return
  if (!deferred.landing(key)) lobedSettled.set(deferred, asked)
}

/** The key, as one number (`askedOf`), whose lobed lit program each lighting's entries found settled
 *  (`startLobedProgram`). */
const lobedSettled = new WeakMap<object, number>()

const contractResources: DirectLightResources = frameRecord({})

/** The program-key fields of the lit image: the lists' width and the cuts of the light code, written into `into`. */
function litKeyInto(rt: WebgpuPagesRuntime, into: DirectLightResources, active: boolean) {
  const { lights } = rt
  // The narrow resolve reads the narrow pass's lists (#849); a scene with no declared shadow, or
  // no rectangle, resolves without that code (#1249, #1369): all read off stable state.
  if (active) {
    // Lobe code while the targets hold the lobes of a surface that carries one (`physicalLobes.ts`).
    const shadowed = shadowsOn(rt) && (!!lights.pageLayout || !!lights.pagedShadow)
    contractKey(rt, 'opaque', shadowed, into)
    into.narrow &&= !!lights.tiles
  } else Object.assign(into, FULL_CONTRACT)
}

/** Whether the image shows the bounced light alone: the host asks for it (`lightingView` `'bounce'`) and the program that reads the probes is the one the frame is lent (`bounceReady`). The one rule
 *  of the view code (`surfaceLighting`) and of the toon choice (`toonUnifiedOf`); `direct` is the key resources the frame binds. */
export const bounceViewOf = (rt: WebgpuPagesRuntime, direct: DirectLightResources) =>
  rt.lights.store.lightingView === 'bounce' && !!rt.gpu.deferred?.bounceReady(direct)

/**
 * @internal THE ONE DECISION of the toon program, from the settings, read the same by the pick, the wait, the asks and the draw: the frame applies the toon diffuse once to
 * the sum of the lights where the image is lit, a material is toon (`toonDataOn`) and the view shows the whole lighting (the lighting term of the diagnostic mode is
 * 0 or 3, and not the bounced light's alone, `bounceViewOf`). `direct` is the key resources of the frame; none for the first frame's key, which has no probes.
 */
export function toonUnifiedOf(rt: WebgpuPagesRuntime, lit: boolean, direct?: DirectLightResources) {
  if (!lit || !toonDataOn(rt) || (direct && bounceViewOf(rt, direct))) return false
  const view = lightViewCode(rt.run.diagnostic)
  return (view === 0 || view === 3) && !(direct && toonSwapping(rt, direct))
}

const rowsWearToon = someRowSurface(isToonSurface)

/** Whether the toon program of the key `direct` still compiles, started now where it was not, over an image lit without it that shows
 *  no toon surface: the program in place draws that image exactly, and goes on until the toon one landed. Once a row wears a toon
 *  surface no other program lights it: the frame waits (`litProgramPending`). */
function toonSwapping(rt: WebgpuPagesRuntime, direct: DirectLightResources) {
  const { deferred } = rt.gpu
  if (!deferred?.usesContract || deferred.litProgram?.toon || rowsWearToon(rt.layout.clusters))
    return false
  const held = direct.toonUnified
  direct.toonUnified = true
  const swapping = !!deferred.landing(direct)
  direct.toonUnified = held
  return swapping
}

const pickResources: DirectLightResources = frameRecord({})

/** The tables of the lit program as the frame planned them at its entry (`planLitTables`), by runtime. */
const planned = new WeakMap<WebgpuPagesRuntime, { sky: boolean; capsule: boolean }>()

/**
 * Decides, once at the frame's entry, the tables the image's lit program holds: the sky light's occlusion and the indirect body shadows as the image will draw them
 * (`skyOcclusionPlanned`, `capsuleIndirectPlanned`). The pick, the wait, the asks and the bind all read this decision (`plannedInto`), never the state as the encoding left it
 * or as it stands at the draw: the program the frame is held for is the program it binds.
 */
export function planLitTables(rt: WebgpuPagesRuntime) {
  const held = planned.get(rt),
    at = held ?? { sky: false, capsule: false },
    active = wantsContractLighting(rt)
  at.sky = active && skyOcclusionPlanned(rt)
  at.capsule = active && capsuleIndirectPlanned(rt)
  if (!held) planned.set(rt, at)
}

/** The tables planned for the frame (`planLitTables`), the one source of the lit program's tables for the pick, the wait, the asks and the bind alike (`DirectLightResources.skyPlanned`), whatever the encoding then
 *  draws; read fresh only where no frame entered yet (the first program a session asks, before any frame). */
function plannedInto(rt: WebgpuPagesRuntime, into: DirectLightResources, lit: boolean) {
  const at = planned.get(rt)
  into.skyPlanned = lit && (at ? at.sky : skyOcclusionPlanned(rt))
  into.capsulePlanned = lit && (at ? at.capsule : capsuleIndirectPlanned(rt))
}

/**
 * What picks the lit program of the image (`bind`, `../../lighting/deferred/deferred.ts`) and nothing else: the key's cuts, the
 * lists' width, whether the probes' grid is named, the tables planned (`plannedInto`). A pure read, a scratch object of its own: the
 * frame entry that warms the program the image will bind resolves none of the resources `directLightResources` hands the passes.
 */
export function pickKeyOf(rt: WebgpuPagesRuntime) {
  const active = wantsContractLighting(rt),
    lit = litView(rt)
  litKeyInto(rt, pickResources, active)
  pickResources.bounceGrid = litProbes(rt)?.uniform
  plannedInto(rt, pickResources, lit)
  pickResources.toonUnified = toonUnifiedOf(rt, lit, pickResources)
  return pickResources
}

/** The shadow resources the deferred pass reads, none where the lighting is not the contract's. */
function shadowResources(rt: WebgpuPagesRuntime, active: boolean) {
  contractResources.pagedShadowMask = active ? pagedShadowMapMask(rt) : undefined
  contractResources.pagedShadowLightGrid = active ? pagedMapShadowedLightGrid(rt) : undefined
  contractResources.pagedShadowSunMask = active ? pagedShadowSunShadowMask(rt) : undefined
  contractResources.pagedShadow = active ? pagedShadowConsumerResources(rt) : undefined
}

/** The directional lights' ranks the sun's pass walks, and the bounce grid. */
function bounceResources(rt: WebgpuPagesRuntime, lit: boolean) {
  // The directional lights' ranks the sun's pass walks: none for a view whose light buffer is cleared
  // of its lights.
  contractResources.sunRanks = lit ? rt.lights.sunRanks : undefined
  // The grid is named only if it exists: without it, the deferred pass compiles and binds the
  // contract program alone, with no bounce.
  contractResources.bounceGrid = litProbes(rt)?.uniform
}

/** The sky light's cubes and harmonics, and the clouds' shade of the lights. */
function skyResources(rt: WebgpuPagesRuntime, active: boolean) {
  // The sky light's cubes and harmonics, and the clouds' shade of the lights: the stand-ins give none.
  contractResources.sky = active && rt.gpu.device ? skyLightReadOf(rt) : undefined
  contractResources.cloudShadow = active ? cloudShadowOf(rt) : undefined
}

/** The fog's cubemap and volume, and the haze the air built this image. */
function fogResources(rt: WebgpuPagesRuntime, active: boolean) {
  // What the fog's cubemap and volume this image built are read through (`encodeFogVolume`).
  contractResources.fog = active ? fogReadOf(rt) : undefined
  // The volume of the haze the air built this image, which the fog pass samples (`hazeSampledWgsl`).
  contractResources.haze = active ? rt.gpu.atmosphere?.hazeVolume : undefined
}

/** What the lit view reads of the passes before it: light shafts, light patterns, view probes,
 *  ambient occlusion, baked light volume, sky occlusion. */
function litPassResources(rt: WebgpuPagesRuntime, lit: boolean) {
  // The light shafts' occlusion mask the fog is multiplied by (`../../lighting/lightShafts/frame.ts`).
  contractResources.lightShaft = lit ? rt.gpu.lightShafts?.mask : undefined
  // The light patterns' atlas and table (`../../modules/lightPatterns/frame.ts`).
  contractResources.lightPattern = lit
    ? lightPatternResources(rt, 'lightPatternDeferred')
    : undefined
  // The light profiles' atlas, where the scene names any (`../../modules/lightProfiles/frame.ts`).
  contractResources.lightProfile = lit ? lightProfileResources(rt) : undefined
  // The screen-space contact shadows' array of the image (`../../lighting/contactShadow/bendTarget.ts`), none where it marched none.
  contractResources.contactBend = lit ? bendResourcesOf(rt) : undefined
  // The shadows the density volumes cast this image (`encodeDensityVolumes`, the `shadows` phase), none where it built none.
  contractResources.volumeShadowMaps = lit ? densityVolumeShadowBufferOf(rt.gpu) : undefined
  // The toon profiles' rows, patterns and peak table (`../../lighting/toon/buffer.ts`), a header alone where no material is toon: the buffer is followed
  // first (grown and written where the profiles changed), so that the one named here is the one the lights read this image.
  contractResources.toonTables =
    lit && rt.gpu.device ? followToonProfiles(rt.gpu.device, toonTexelsOf(rt), rt.run) : undefined
  // The ambient cubemap's cube, whole with its mips, and its colour (`../../lighting/deferred/ambientCubemapFrame.ts`).
  contractResources.ambientCubemap = ambientCubemapResources(rt, lit)
  // What the view probes left of the pixels' indirect light this image (`../../modules/bounce/viewProbes/frame.ts`).
  contractResources.screenIndirect = lit
    ? (rt.gpu.viewProbes?.indirect ?? indirectWordsView(rt))
    : undefined
  contractResources.screenNearBounce = lit ? rt.gpu.viewProbes?.nearBounce : undefined
  contractResources.screenIndirectClosures = lit ? rt.gpu.viewProbes?.indirectClosures : undefined
  contractResources.screenNearBounceClosures = lit
    ? rt.gpu.viewProbes?.nearBounceClosures
    : undefined
  // What the passes of the pass slots left this image — the ambient occlusion — (`../slots/run.ts`): none where their code is absent.
  fillSlotResources(rt, contractResources, lit)
  // The baked light volume, where the scene has one and the setting reads it
  // (`../../lighting/deferred/volumetricLightPass.ts`).
  contractResources.bakedLightVolume =
    lit && rt.gpu.device ? bakedLightVolumeOf(rt, rt.gpu.device) : undefined
  // The tables the lit program is picked from, as planned (`plannedInto`), and the sky light's field-sky occlusion this image drew (`../render/encodeSkyOcclusion.ts`): the buffers the program that applies it reads.
  plannedInto(rt, contractResources, lit)
  contractResources.skyShadowing = lit ? skyOcclusionRead(rt) : undefined
  // The indirect body shadows this image drew (`../../lighting/bodyShadows/indirectRead.ts`).
  contractResources.capsuleIndirect = lit ? capsuleIndirectRead(rt) : undefined
  // The toon diffuse applied once to the sum of the lights: the program that writes the toon data.
  contractResources.toonUnified = toonUnifiedOf(rt, lit, contractResources)
  // The shadowed local lights lit one by one (`shadowOnePassProjection` false).
  contractResources.perLight = lit ? pagedShadowPerLight(rt) : undefined
}

/** The resources the last `directLightResources` of the frame resolved: the one object, as it stands. */
export const heldDirectLightResources = () => contractResources

/**
 * Contract resources the deferred pass binds, or nothing when they do not exist. Each is returned as
 * it is held elsewhere, never copied or rebuilt: the pass compares what it is given to what it has
 * bound, and rebuilds its bind group only if that has changed. The object itself is reused from one
 * image to the next, never made again.
 */
export function directLightResources(rt: WebgpuPagesRuntime) {
  const { lights } = rt,
    active = wantsContractLighting(rt),
    // A view that is not lit (`ViewOverrides.lighting`) reads the light buffer cleared of its
    // lights, and no list, probe, reflection nor occlusion.
    lit = litView(rt)
  contractResources.lights = active && !lit ? unlitLights(rt) : lights.buffer
  contractResources.tiles = lit ? lights.tiles?.buffer : undefined
  // The lights the sun's pass and the local lights' pass walk: none for a view whose light buffer is
  // cleared of its lights, nor while the lights are off (`lampsOn`): neither pass is drawn.
  const shine = lit && lights.lampsOn
  contractResources.suns = shine ? lights.store.suns : 0
  // Simple lights are local lights: the pass is drawn while the image has any (their count: it only gates the draw, no program flips with it).
  contractResources.locals = shine ? lights.store.locals + lights.store.simple.count : 0
  litKeyInto(rt, contractResources, active)
  shadowResources(rt, active)
  bounceResources(rt, lit)
  skyResources(rt, active)
  // The share of the radiance the opaque trace wrote this image (`../../modules/reflections/traceFrame.ts`).
  contractResources.reflection = lit ? rt.gpu.reflection?.targetView : undefined
  fogResources(rt, active)
  litPassResources(rt, lit)
  return contractResources
}

/**
 * The sampled cuts of the lit program the image binds, read once its `litPass` point encoded the
 * sampled lighting: turned off where it did not light this image (`unlitSampledCutsOff`; a kernel
 * compiling, an input missing), or where the program that holds them still compiles
 * (`sampledProgramSwapped`), its local lights then walked, with the toon choice that reads the key
 * (`toonUnifiedOf`): each image binds the cuts it lit with, never the last image's. The hold reads
 * them at the frame's entry (`litProgramPending`), before the `litPass` point encoded: an image
 * whose point then fails to light binds the key without them, compiled before, or a ready program
 * lent while it compiles.
 */
export function imageSampledCuts(rt: WebgpuPagesRuntime, into: DirectLightResources) {
  if (unlitSampledCutsOff(rt, into) || sampledProgramSwapped(rt, into))
    into.toonUnified = toonUnifiedOf(rt, litView(rt), into)
}

/** The name the sampled cuts' lit program is followed under in the ledger (`sampledProgramSwapped`). */
const SAMPLED_PROGRAM = 'sampled lit program'

/**
 * The sampled cuts of `into` turned off while the lit program that holds them lends nothing yet:
 * that program is asked — its compile started, its landing telling the frame gate as a lit
 * program's does (`createDeferredLighting`'s `onReady`) — and swapped in, in the ledger as such so
 * a page's read waits for it (`trackSwapped`), the image walking its local lights meanwhile with the
 * program already compiled: asked by the first image the sampled lighting lights (the cuts follow
 * `litLast`), no frame held on it. Whether it turned them off.
 */
function sampledProgramSwapped(rt: WebgpuPagesRuntime, into: DirectLightResources) {
  const { deferred, device } = rt.gpu
  if (!into.sampled || !deferred || !device) return false
  const compiling = deferred.awaited(into)
  if (!compiling) return false
  trackSwapped(device, compiling, SAMPLED_PROGRAM)
  into.sampled = into.sampledSun = false
  return true
}
