import {
  FLAG_DOUBLE,
  FLAG_HAS_COLOR,
  FLAG_HAS_MAP,
  FLAG_HAS_NORMAL,
  FLAG_HAS_TANGENT,
  FLAG_HAS_UV,
  FLAG_LINE,
  FLAG_LIT,
  FLAG_MASK,
  FLAG_SAMPLED,
  FLAG_SPRITE,
  FLAG_VOXEL,
} from '../types.ts'
import { MODEL_SHIFT, SURFACE_MODEL } from '../../materials/surface/surfaceModelWord.ts'
import { CLASS_FEATURE } from './classWords.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { visPageIndex, visRowIn } from '../visWords.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
export type MaterialClassFeature = keyof typeof CLASS_FEATURE
/** Keys the features address: one more bit than the highest feature. */
export const FEATURE_CLASS_KEYS = maxOf(Object.values(CLASS_FEATURE)) * 2
/** Keys addressable: the features', then as many again for the classes of the surfaces that wear
 *  a graph — a class of them a graph's program over a set of features
 *  (`../../materials/graph/surfaceClasses.ts`). */
export const MATERIAL_CLASS_KEYS = 2 * FEATURE_CLASS_KEYS

/** Map slots of a row, as `../../geometry/rows/page/pageRowWriter.ts` resolves them: zero is the absence of a texture. */
type MaterialClassMaps = {
  rough: number
  metal: number
  ao: number
  emissive: number
  normal: number
  /** The surface carries an anisotropic or clear-coat lobe (`hasPhysicalLobes`). */
  physical?: boolean
  /** The record's shading model code (`shadingModelCode`): 0 for the default lit model. */
  shadingCode?: number
}

/** Class key of a row: its resolve-relevant flags, which maps it reads, and whether one of them
 *  reads a second UV set its geometry has (`secondUv`). */
export function materialClassKey(flags: number, maps: MaterialClassMaps, secondUv = false) {
  const f = CLASS_FEATURE
  let key = 0
  if (flags & FLAG_HAS_UV) key |= f.HAS_UV
  if (flags & FLAG_HAS_MAP) key |= f.HAS_MAP
  if (flags & FLAG_MASK) key |= f.HAS_MASK
  if (maps.rough) key |= f.HAS_ROUGH
  if (maps.metal) key |= f.HAS_METAL
  if (maps.ao) key |= f.HAS_AO
  if (maps.emissive) key |= f.HAS_EMISSIVE
  if (maps.normal) key |= f.HAS_NORMAL_MAP
  if (flags & FLAG_HAS_NORMAL) key |= f.HAS_VERTEX_NORMAL
  if (flags & FLAG_DOUBLE) key |= f.DOUBLE_SIDED
  if (flags & FLAG_HAS_TANGENT) key |= f.HAS_TANGENT
  if (flags & FLAG_SAMPLED) key |= f.HAS_SAMPLING
  if (flags & FLAG_HAS_COLOR) key |= f.HAS_VERTEX_COLOR
  // The physical path holds the second UV set's decode too: a class that reads neither a lobe
  // nor that set compiles none of it.
  if ((maps.physical && flags & FLAG_LIT) || secondUv) key |= f.HAS_PHYSICAL
  if (flags & FLAG_VOXEL) key |= f.VOXEL
  if (flags & (FLAG_SPRITE | FLAG_LINE)) key |= f.SHAPED
  if (((flags >>> MODEL_SHIFT) & 7) === SURFACE_MODEL.matcap) key |= f.MATCAP
  if (maps.shadingCode) key |= f.HAS_SHADING_MODEL
  return key
}

/**
 * Pipeline overrides of the resolve: the class key — the features the class holds — and one boolean
 * per feature, each an override expression the backend compiler folds. Without a class — the module
 * compiled alone — every feature is off.
 */
export const MATERIAL_CLASS_WGSL = wgslBlock(
  'MATERIAL_CLASS_WGSL',
  [],
  `override CLASS_KEY:u32=0u;
/** The key of the class's bin: its own key, but for a class of a graph's program, whose features
 *  \`CLASS_KEY\` holds. */
override CLASS_BIN:u32=CLASS_KEY;
${Object.entries(CLASS_FEATURE)
  .map(([name, bit]) => `override ${name}:bool=(CLASS_KEY&${bit}u)!=0u;`)
  .join('\n')}`,
)

/** A pixel's class key plus one, read off the page table (`pages`, the host's, and its uniform's
 *  `pageCount`), zero on the background and past the table (`visRowIn`): what the shading bins
 *  sort a pixel by (`shadeBinsWgsl.ts`). */
export const MATERIAL_CLASS_OF_WGSL = wgslBlock(
  'MATERIAL_CLASS_OF_WGSL',
  [visPageIndex, visRowIn],
  `fn materialClassOf(id:u32)->u32{
 if(!visRowIn(id,uni.pageCount)){return 0u;}
 return pages[visPageIndex(id)].materialClass+1u;
}`,
)
