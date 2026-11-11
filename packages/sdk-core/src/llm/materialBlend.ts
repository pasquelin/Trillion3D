import { GRAPH_FAMILIES, litFamily, surfaceFamilyOf } from '../world/material/surfaceFamily.ts'
import { isThinTranslucentGraph } from '../world/material/graph/outputs.ts'
import { composesWithBackground, type Blending } from '../world/constants/index.ts'

/** The blend a surface is drawn with, as what each kind reads names it
 *  (`MaterialKindReads.blends`, `materialBlend`): `'blend'` for a blended surface of the `'normal'`
 *  mode, its `blending` for one of another. */
export type MaterialBlend =
  | 'opaque'
  | 'mask'
  | 'blend'
  | 'additive'
  | 'subtractive'
  | 'multiply'
  | 'alphaComposite'
  | 'alphaHoldout'
  | 'transmissive'

/** What the blend of a material is made of (`materialBlend`): its fields of these names, as a
 *  material holds them, and the outputs the graph it wears wires. */
export interface MaterialBlendState {
  /** Whether it is a sky dome's. @defaultValue false */
  readonly sky?: boolean
  /** Whether it is see-through. @defaultValue false */
  readonly transparent?: boolean
  /** How it composes with what lies behind. @defaultValue "normal" */
  readonly blending?: Blending
  /** The alpha it cuts at, none at 0. @defaultValue 0 */
  readonly alphaTest?: number
  /** The share of light it lets through. @defaultValue 0 */
  readonly transmission?: number
  /** The graph it wears, by the outputs it wires; none. @defaultValue null */
  readonly graph?: { readonly outputs: Readonly<Record<string, unknown>> } | null
}

/**
 * The blend a surface material of `kind` holding `state` is drawn with: the key of what it leaves
 * unread (`MaterialKindReads.blends`), by precedence. A sky is drawn opaque by the sky pass,
 * transparent or not — masked where it cuts. A shadow catcher, a transparent surface and one whose
 * `blending` composes with the background (`composesWithBackground`: additive, subtractive,
 * multiply, held out) blend: `'blend'` in the `'normal'` mode, its `blending` in another. Any other
 * one that transmits — a physical kind's `transmission` above 0, or a lit kind whose graph wires a
 * thin translucent output — is `'transmissive'`, drawn by the transparent pass, its alpha test
 * included. Any other is `'mask'` where it cuts at its `alphaTest` or its graph wires
 * `opacityMask`, and `'opaque'` else. A kind no surface material is of throws a `TypeError`. The
 * probe of what each kind reads holds it to the engine's resolves.
 */
export function materialBlend(kind: string, state: MaterialBlendState): MaterialBlend {
  const family = surfaceFamilyOf(kind)
  if (family === undefined) throw new TypeError(`'${kind}' is no kind of surface material`)
  const sky = state.sky === true
  const blending = state.blending ?? 'normal'
  if (
    !sky &&
    (state.transparent === true || family === 'shadow' || composesWithBackground(blending))
  )
    return blending === 'normal' ? 'blend' : blending
  const outputs = GRAPH_FAMILIES.has(family) ? (state.graph?.outputs ?? undefined) : undefined
  const thin = litFamily(family) && !sky && isThinTranslucentGraph(outputs)
  if (thin || (family === 'physical' && !sky && (state.transmission ?? 0) > 0))
    return 'transmissive'
  return (state.alphaTest ?? 0) > 0 || outputs?.opacityMask !== undefined ? 'mask' : 'opaque'
}
