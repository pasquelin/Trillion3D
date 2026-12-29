import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  forwardPool,
  pagedShadowBindingsLabel,
  pagedShadowTraceBindingsLabel,
  type PagedShadowConsumerBindings,
  type PagedShadowMaskReadBindings,
  type PagedShadowTraceBindings,
} from './shadowBindings.ts'
import { pagedShadowConsumerWgsl } from './pagedShadowConsumerWgsl.ts'
import { BLEND_TRACE_BINDINGS, BLEND_PAGED_SHADOW_BINDINGS } from '../../gpu/bind/bindLayout.ts'
import {
  PAGED_SHADOW_NO_PIXEL_WGSL,
  pagedShadowFragmentSampleWgsl,
  pagedShadowFragmentTraceWgsl,
  pagedShadowMaskWgsl,
  pagedShadowTraceViewWgsl,
} from './shadowTraceWgsl.ts'
import { SHADOW_SLICE_WGSL } from './shadowSlice.ts'
import { pagedShadowSampleMapLocalWgsl } from '../shadows/pagedShadow/sampleMapWgsl.ts'
import { beerShadowReadWgsl } from '../../modules/volumes/engine.ts'
import { causticsReadWgsl, type CausticReadBindings } from '../../modules/water/engine.ts'
import { SHADOW_RULES } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  PAGED_SHADOW_TRACE_KINDS_BOTH,
  PAGED_SHADOW_TRACE_KINDS_SUN,
} from '../shadows/pagedShadow/trace/traceWgsl.ts'
import {
  TRANSLUCENT_SHADOW_FLAG_SHIFT,
  TRANSLUCENT_SHADOW_MARK,
} from '../../materials/surface/surfaceModelWord.ts'

/**
 * The shadow read of every lit surface, through the paged shadow maps (`../shadows/pagedShadow/`): one
 * estimator, the receiver's trace (`pagedShadowReceiverTraceWgsl`). A shadowed light's `params.y` is the rank of
 * its record in the frame's projection (`pagedShadowView.lights`) and two flags (`shadowSliceOf`), −1 without a
 * shadow (`pagedShadowEncode.ts`). The opaque lit passes read the trace the projection passes stored in the
 * frame's masks (`encodeOpaqueShadowProjection`) at their own pixel (`pagedShadowMaskPixel`, set by
 * `pagedShadowMaskAt`): a sun its layer of the suns' mask, a local light its lane of the pixel's mask, or,
 * past the lanes the mask keeps, one sample of its own map (`pagedShadowSampleMapLocal`). A translucent surface, which no mask holds, reads its own fragment on
 * the same view and maps, lit forward: by default one sample of the light's map
 * (`pagedShadowSampleFactor`), its local lights unshadowed (the project switches
 * `shadowTranslucentQuality` and `shadowTranslucentLocalLights`, `TranslucentShadow`); at quality 1
 * the projection's full trace (`pagedShadowTraceFactor`). A surface asks for more of its own — its local
 * lights' shadow, a trace of the local lights' or the sun's — by the marks its item's flags carry
 * (`translucentShadowBits`, `TRANSLUCENT_SHADOW_MARK`), the program holding the code of what any
 * surface of its scene asks (`TranslucentMaterialShadow`).
 *
 * A lit pass reads a shadow only for a light that has a shadow slot, and a light of no list of the
 * cell gives its points exactly zero before any shadow read (`declaredLight`, `lamp.falloff`), as the
 * lists rest on.
 *
 * `pass` names the read: `'mask'` for the opaque lit passes, with `sun` the binding of the suns' mask,
 * `local` that of the local lights' mask where the pass walks local lights; `'blend'` (the default) for a blend pass, which samples
 * (`quality` 0) or traces (`quality` past 0) its fragment, its local lights shadowed only with
 * `localShadows`. `trace`, the bindings a blend pass traces with (`BLEND_TRACE_BINDINGS` unless
 * given). The block lists what it calls, the maths library's declarations included.
 */
export const directShadowWgsl = (options: DirectShadowOptions = {}) =>
  options.pass === 'mask'
    ? maskShadowWgsl(options)
    : options.pass === 'perLight'
      ? perLightShadowWgsl(options)
      : blendShadowWgsl(options)

/** The body of a blend pass's `shadowFactor` where some kind is read: the kinds differ in how they are
 *  read, or in whether a surface may be shadowed by them, and a light of a kind no surface reads the
 *  shadow of is lit whole. `sun` and `local` are the expressions of the fragment that say whether
 *  each kind is traced. */
const blendReadWgsl = (sun: string, local: string, localAny: boolean, localShadows: boolean) => {
  const differ = localAny && sun !== local
  const directional =
    differ || (localAny && !localShadows)
      ? `
 let directional=pagedShadowView.lights[channel].kind==LIGHT_KIND_DIRECTIONAL;`
      : ''
  const gate = !localAny
    ? `
 if(pagedShadowView.lights[channel].kind!=LIGHT_KIND_DIRECTIONAL){return 1.0;}`
    : localShadows
      ? ''
      : `
 if(!directional&&(translucentShadowBits&${TRANSLUCENT_SHADOW_MARK.local}u)==0u){return 1.0;}`
  const traced = differ ? `select(${local},${sun},directional)` : sun
  const read =
    traced === 'true'
      ? '\n return pagedShadowTraceFactor(channel,P,N);'
      : traced === 'false'
        ? '\n return pagedShadowSampleFactor(channel,P);'
        : `\n if(${traced}){return pagedShadowTraceFactor(channel,P,N);}\n return pagedShadowSampleFactor(channel,P);`
  return `\n let channel=shadowSliceRecord(slice);${directional}${gate}\n if(shadowSkipSun&&pagedShadowView.lights[channel].kind==LIGHT_KIND_DIRECTIONAL){return 1.0;}${read}`
}

/**
 * How a fragment of a program that reads its shadows as `read` reads each kind of light, as WGSL expressions over the surface's marks
 * `bits`: whether the suns' shadow (`sun`) and the local lights' (`local`) is the trace, whether a local light's reaches it at all
 * (`reachesLocal`). Always where the project's switch says, where the surface's mark does, else never: one sample. The one rule of the read
 * (`blendShadowWgsl`) and of the marks of the pages it reads (`../../modules/shadows/pagedShadow/layerMarks/layerMarksWgsl.ts`).
 */
export function translucentReadsOf(
  { quality, localShadows, classic, materials: asked }: TranslucentShadow,
  bits = 'translucentShadowBits',
) {
  const materials = asked ?? NO_TRANSLUCENT_MATERIAL_SHADOW,
    always = classic || quality > 0
  const where = (on: boolean, asks: boolean, mark: number) =>
    on ? 'true' : asks ? `(${bits}&${mark}u)!=0u` : 'false'
  const { directionalTrace, localTrace, local } = TRANSLUCENT_SHADOW_MARK
  return {
    sun: where(always, materials.directionalTrace, directionalTrace),
    local: where(always, materials.localTrace, localTrace),
    reachesLocal: where(localShadows, materials.local, local),
  }
}

/** The shadow read of a blend pass: one sample or the trace of its fragment. */
const blendShadowWgsl = (options: BlendShadowOptions) => {
  const {
    pagedShadow = BLEND_PAGED_SHADOW_BINDINGS,
    trace = BLEND_TRACE_BINDINGS,
    quality = TRANSLUCENT_SHADOW_DEFAULT.quality,
    localShadows = TRANSLUCENT_SHADOW_DEFAULT.localShadows,
    classic = false,
    kept = false,
    materials = NO_TRANSLUCENT_MATERIAL_SHADOW,
  } = options
  // The classic filter reads no edge bound.
  const edges = classic ? undefined : options.edges
  const asked = asksOfItsOwn(materials)
  // Without local shadows (`shadowTranslucentLocalLights` off, no surface asking for them), the
  // sun's code alone is compiled, and a shadowed local light is lit whole before any read; a
  // program of no sun reads none.
  const localAny = localShadows || materials.local
  const kinds =
    (options.kinds ?? PAGED_SHADOW_TRACE_KINDS_BOTH) &
    (localAny ? PAGED_SHADOW_TRACE_KINDS_BOTH : PAGED_SHADOW_TRACE_KINDS_SUN)
  const { sun, local } = translucentReadsOf({ quality, localShadows, classic, materials })
  const reads = localAny ? [sun, local] : [sun]
  const label = `directShadowWgsl(${pagedShadowBindingsLabel(pagedShadow)}, ${pagedShadowTraceBindingsLabel(trace)}, ${kinds}, ${quality > 0}, ${localShadows}${classic ? ', classic' : ''}${materialsLabel(materials)}${edges === undefined ? '' : `, edges ${edges}`}${kept ? ', kept' : ''})`
  if (!kinds) {
    return wgslBlock(
      label,
      [PAGED_SHADOW_NO_PIXEL_WGSL, shadowFactorWgsl('\n return 1.0;', asked, kept)],
      '',
    )
  }
  const traces = reads.some((read) => read !== 'false')
  const samples = reads.some((read) => read !== 'true')
  return wgslBlock(
    label,
    [
      SHADOW_SLICE_WGSL,
      pagedShadowConsumerWgsl(pagedShadow),
      ...(traces
        ? [pagedShadowFragmentTraceWgsl(pagedShadow.pool, trace, kinds, undefined, classic, edges)]
        : []),
      ...(samples
        ? [pagedShadowFragmentSampleWgsl(pagedShadow.pool, trace.view, kinds, 0, !traces)]
        : []),
      shadowFactorWgsl(blendReadWgsl(sun, local, localAny, localShadows), asked, kept),
    ],
    '',
  )
}

/**
 * The shadow read of the per-light draw (\`../deferred/perLightPassWgsl.ts\`): the program lights one shadowed local light at a time, and
 * the light's shadow is its layer of the screen mask (\`../../modules/shadows/pagedShadow/projection/perLightPass.ts\`), the layer the light's record names
 * (\`perLight.layer\`): the pixel's blue channel, the square root of the share, squared back. A light that casts none is lit whole, a
 * surface that faces away from the light unlit whatever the mask holds. The mask is at \`mask\` of group 0, read at the pixel
 * \`pagedShadowMaskAt\` names.
 */
const perLightShadowWgsl = ({ mask, volumeShadow }: PerLightShadowOptions) =>
  wgslBlock(
    `directShadowWgsl(perLight ${mask}${volumeShadow === undefined ? '' : ` volume ${volumeShadow}`})`,
    [
      ...(volumeShadow === undefined ? [] : [beerShadowReadWgsl(volumeShadow)]),
      shadowFactorWgsl(`
 let encoded=textureLoad(pagedShadowPerLightMask,pagedShadowMaskPixel,perLight.layer,0).z;
 return encoded*encoded${volumeShadow === undefined ? '' : '*beerShadowMask(light,P)'};`),
    ],
    `@group(0) @binding(${mask}) var pagedShadowPerLightMask:texture_2d_array<f32>;
/** The resolve's pixel: the mask is read there. */
var<private> pagedShadowMaskPixel:vec2i=vec2i(-1);
fn pagedShadowMaskAt(coord:vec2i){pagedShadowMaskPixel=coord;}`,
  )

/** The shadow read of an opaque lit pass: the trace the projection stored in the frame's masks. */
const maskShadowWgsl = ({
  sun,
  local,
  fallback,
  volumeShadow,
  waterCaustics,
}: MaskShadowOptions) => {
  // A sun in shadow reads no caustics.
  const sunShare = waterCaustics
    ? 'causticSunFactor(shadowSliceRecord(slice),P)'
    : 'pagedShadowSunFactor(shadowSliceRecord(slice))'
  return wgslBlock(
    `directShadowWgsl(${sun}, ${local ?? null}${fallback ? `, ${fallback.lightGrid} ${pagedShadowBindingsLabel(fallback.pagedShadow)} ${fallback.view}` : ''}${volumeShadow === undefined ? '' : ` volume ${volumeShadow}`}${waterCaustics ? ` caustics ${waterCaustics.map}` : ''})`,
    [
      pagedShadowMaskWgsl(sun, local, fallback?.lightGrid),
      SHADOW_SLICE_WGSL,
      ...(local !== undefined && fallback
        ? [
            pagedShadowConsumerWgsl(fallback.pagedShadow),
            pagedShadowTraceViewWgsl(fallback.view, PAGED_SHADOW_TRACE_KINDS_BOTH),
            pagedShadowSampleMapLocalWgsl(forwardPool(fallback.pagedShadow.pool)),
          ]
        : []),
      ...(volumeShadow === undefined ? [] : [beerShadowReadWgsl(volumeShadow)]),
      ...(waterCaustics ? [causticsReadWgsl(waterCaustics)] : []),
      shadowFactorWgsl(
        volumeShadow === undefined
          ? `
 if(shadowSliceIsSun(slice)){return ${sunShare};}${
   local === undefined ? '\n return 1.0;' : '\n return pagedShadowLocalFactor(slice,P);'
 }`
          : // The share of the light times the transmittance of the volumes toward it.
            `
 var share=1.0;
 if(shadowSliceIsSun(slice)){share=${sunShare};}${
   local === undefined ? '' : '\n else{share=pagedShadowLocalFactor(slice,P);}'
 }
 return share*beerShadowMask(light,P);`,
      ),
    ],
    waterCaustics
      ? `fn causticSunFactor(layer:u32,P:vec3f)->f32{
 let share=pagedShadowSunFactor(layer);
 if(share<=0.0){return 0.0;}
 return share*causticSunShare(layer,P);
}`
      : '',
  )
}

/** The \`shadowFactor\` of a program that uses one light's share twice (the water: its surface, then its volume): the read of the light whose
 *  slice is \`shadowKeptSlice\` is kept in \`shadowKept\`, below zero while none was. */
const KEPT_SHADOW_TEXT = `
var<private> shadowKeptSlice:i32=-2;
var<private> shadowKept:f32=-1.0;
fn shadowFactor(slice:i32,light:DirectLight,P:vec3f,N:vec3f,facing:bool)->f32{
 let share=shadowFactorRead(slice,light,P,N,facing);
 if(facing&&slice==shadowKeptSlice){shadowKept=share;}
 return share;
}`

/** \`shadowFactor\` reading a shadowed light's share through \`read\`; with \`marks\`, the fragment's
 *  surface's marks (\`translucentShadowBits\`) its stage sets from its flags; with \`kept\`,
 *  \`KEPT_SHADOW_TEXT\`. */
const shadowFactorWgsl = (read: string, marks = false, kept = false) =>
  // One name for every variant: a program holds one `shadowFactor`, and two variants listed together are refused by the assembler
  // as a name declared twice with different texts, not written twice into the module.
  wgslBlock(
    'shadowFactorWgsl',
    [],
    `/** Set by a pass that reads the sun's shadow apart (the water's separated sun, multiplied by its trace
 *  afterwards): the sun then reads as unshadowed here. */
var<private> shadowSkipSun:bool=false;${
      marks
        ? `
/** The marks of how the fragment's surface reads shadows past the project's switches
 *  (\`TRANSLUCENT_SHADOW_MARK\`), set by its stage from its item's flags. */
var<private> translucentShadowBits:u32=0u;`
        : ''
    }${kept ? KEPT_SHADOW_TEXT : ''}
fn ${kept ? 'shadowFactorRead' : 'shadowFactor'}(slice:i32,light:DirectLight,P:vec3f,N:vec3f,facing:bool)->f32{
 if(slice<0){return 1.0;}
 if(!facing){return 0.0;}${read}
}`,
  )

/**
 * How a translucent surface reads a light's shadow: the project's two switches, read once when the
 * session opens (`SHADOW_RULES.shadowTranslucentQuality`, `shadowTranslucentLocalLights`). `quality`
 * is 0, one sample of the light's map, or past 0, the receiver's full trace; `localShadows` says
 * whether a local light's shadow reaches the surface at all.
 */
export type TranslucentShadow = {
  quality: number
  localShadows: boolean
  /** The shadows are classic shadow maps (`shadowVirtualEnable` off): every light is read by the classic filter, whatever `quality` says. */
  classic?: boolean
  /** The program uses one light's share twice and keeps it: the water's. */
  kept?: boolean
  /** What the surfaces of the scene ask past the switches: the code the program holds. */
  materials?: TranslucentMaterialShadow
  /** The binding of the pool's edge bounds, where the programs' layout holds them (`grantsShadowEdges`,
   *  `../../blend/groupLayouts.ts`): the trace answers a window from them before its taps (`pagedShadowFragmentTraceWgsl`). */
  edges?: number
}

/**
 * What some surface of a scene asks of its own (`VisMaterial.translucentLocalLightShadow` and the
 * two after it), the facts a translucent program holds the code of: `local`, that a local light's
 * shadow reaches it where the project's switch says none does; `localTrace`, that the local lights'
 * shadow is traced; `directionalTrace`, that the sun's is. Each surface carries its own marks
 * (`TRANSLUCENT_SHADOW_MARK`), read in its fragments.
 */
export type TranslucentMaterialShadow = {
  local: boolean
  localTrace: boolean
  directionalTrace: boolean
}

/** No surface asks anything: the programs hold the switches' code alone. */
export const NO_TRANSLUCENT_MATERIAL_SHADOW: TranslucentMaterialShadow = {
  local: false,
  localTrace: false,
  directionalTrace: false,
}

/** Whether some surface asks anything of its own: its marks are then read in the program. */
export const asksOfItsOwn = ({ local, localTrace, directionalTrace }: TranslucentMaterialShadow) =>
  local || localTrace || directionalTrace

/** The marks a block name reads, empty where no surface asks. */
const materialsLabel = (materials: TranslucentMaterialShadow) =>
  asksOfItsOwn(materials)
    ? `, surfaces ask ${materials.local ? 'L' : ''}${materials.localTrace ? 'T' : ''}${materials.directionalTrace ? 'D' : ''}`
    : ''

/** The statement a fragment stage sets its surface's marks with from its item's `flags` (an
 *  expression of the stage), in a program whose surfaces ask (`asksOfItsOwn`). */
export const translucentMarksFrom = (flags: string) =>
  `translucentShadowBits=(${flags}>>${TRANSLUCENT_SHADOW_FLAG_SHIFT}u)&7u;`

/** The switches at their defaults: one sample, the sun's shadow alone. */
export const TRANSLUCENT_SHADOW_DEFAULT: TranslucentShadow = {
  quality: SHADOW_RULES.shadowTranslucentQuality.default,
  localShadows: SHADOW_RULES.shadowTranslucentLocalLights.default,
}

/** The switches as a block name reads them, empty where a program names none (the defaults). */
export const translucentShadowLabel = (read?: TranslucentShadow) =>
  read
    ? `${read.kept ? ', kept' : ''}, ${read.classic ? 'classic' : read.quality > 0 ? 'traced' : 'sampled'}${read.localShadows ? ', local' : ''}${read.materials ? materialsLabel(read.materials) : ''}${read.edges === undefined ? '' : `, edges ${read.edges}`}`
    : ''

/** What a shadow read takes (`directShadowWgsl`): the pass kind — a mask read at the binding of the
 *  mask array, or a blend pass's trace with the paged shadow maps' bindings, its trace bindings
 *  and the kinds it traces. */
type DirectShadowOptions = BlendShadowOptions | MaskShadowOptions | PerLightShadowOptions

type PerLightShadowOptions = {
  pass: 'perLight'
  /** The binding of the per-light mask, an array a layer a light. */
  mask: number
  /** Where the shadows the density volumes cast are bound (`beerShadowReadWgsl`); left out, none is read. */
  volumeShadow?: number
}

type BlendShadowOptions = {
  pass?: 'blend'
  pagedShadow?: PagedShadowConsumerBindings
  trace?: PagedShadowTraceBindings
  /** The light kinds the fragments trace (`pagedShadowTraceKindsOf`), both unless given. */
  kinds?: number
  /** One sample (0) or the full trace (past 0): `TRANSLUCENT_SHADOW_DEFAULT`'s unless given. */
  quality?: number
  /** Whether local lights shadow: `TRANSLUCENT_SHADOW_DEFAULT`'s unless given. */
  localShadows?: boolean
  /** The shadows are classic shadow maps: one read, the classic filter's, for every light (`TranslucentShadow.classic`). */
  classic?: boolean
  /** One light's share is kept for its stage to use again (`TranslucentShadow.kept`). */
  kept?: boolean
  /** What some surface asks of its own: none unless given. */
  materials?: TranslucentMaterialShadow
  /** The binding of the pool's edge bounds the trace answers a window from (`TranslucentShadow.edges`): none unless given. */
  edges?: number
}

type MaskShadowOptions = {
  pass: 'mask'
  /** The suns' mask (a layer a sun). */
  sun: number
  /** The local lights' mask, where the pass walks local lights. */
  local?: number
  /** Where the shadows the density volumes cast are bound (`beerShadowReadWgsl`); left out, none is read. */
  volumeShadow?: number
  /** Where the caustics of the water are bound (`causticsReadWgsl`); left out, none is read. */
  waterCaustics?: CausticReadBindings
  /** Where the shadowed lights' grid and the maps a light past the mask's lanes is read from are bound
   *  (`local` needs them). */
  fallback?: PagedShadowMaskReadBindings
}

/** The shadow read of a light at a point of a volume (the fog's, a density volume's): one sample of the light's paged shadow map,
 *  the sun's or a local light's, from the bindings `at` of the volume's program. */
export const volumeShadowWgsl = (at: {
  readonly pageTable: number
  readonly projectionData: number
  readonly shadowUniforms: number
  readonly shadowPool: number
  readonly shadowView: number
}) =>
  directShadowWgsl({
    pagedShadow: {
      pageTable: at.pageTable,
      projectionData: at.projectionData,
      uniforms: at.shadowUniforms,
      pool: at.shadowPool,
    },
    trace: { view: at.shadowView, noise: 0 },
    quality: 0,
    localShadows: true,
    kinds: PAGED_SHADOW_TRACE_KINDS_BOTH,
  })
