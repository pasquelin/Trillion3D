import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { wgslFn, wgslStruct } from '../../../../../math/src/wgsl/decl.ts'
import {
  ALL_LIGHT_GROUPS_MASK,
  LIGHT_GROUP_COUNT,
  storedLightGroups,
} from '../../../../../sdk-core/src/contracts/lightGroupsAbi.ts'
import { MAX_DEPTH_LAYER } from '../../../../../sdk-core/src/lod/depthLayer.ts'

/**
 * What a placement adds to the clusters it draws, one record a placement (`PackedDag` world, the
 * `w` a visible cluster names): the words of a drawn cluster that no cluster decides
 * (`./clusterInfoLayout.ts` holds those). The host writes it when a placement is made, its
 * deformation's record moves, its object's offset switches change, the HLOD level it draws as
 * changes or its pages' deformed results are laid out again (`../../cluster/placementInfo.ts`); the
 * world itself is the root worlds' (`../../../placement/roots/rootWorlds.ts`), which the GPU holds
 * in doubles and the decode turns to single precision. The decode reads this and the cluster's
 * record and writes the drawn cluster's words (`../../../visibility/decode/decodeWgsl.ts`).
 *
 * `deform` is the float-pool record of the placement's deformation plus one (`PageInfo.deform`);
 * `switches` the object's offset switches (`PLACEMENT_EVALUATE`, `PLACEMENT_VELOCITY`, its marks and
 * light groups), from `PLACEMENT_LAYER_SHIFT` the placement's coplanar layer among the placed
 * objects it shares a plane with (`../../../placement/coplanar/`), which the decode adds to its
 * clusters' own (`placementLayer`), and, from
 * `PLACEMENT_HLOD_SHIFT`, the HLOD index the placement draws as (`drawnAsHlod`); `wpoDisableSq`,
 * `wpoCentre` and `wpoMost` the words of the object's offset (`../../rows/page/offsetRow.ts`), the centre
 * — of the whole copy's bounds, in its primitive's space (`PlacementRows.instanceData`) — written for
 * a copy that fades, which the fade of each of its meshes is measured to;
 * `outputs` the first of the placement's deformed results in the outputs' buffer (two words a page
 * of the placement, `NO_OUTPUTS` for a placement that deforms none of its pages); `infoShift` what
 * a page's index adds to reach its cluster record, `pageBase` the packed rank of the placement's
 * first page (`DagCutLinks.pageBase`); `markedDepth` the object's marked depth word (`markedDepthWord`,
 * `../../../../../sdk-core/src/contracts/markedDepthAbi.ts`): its request, stencil value and write mask, which the marked depth's emission reads
 * through the `placement` of a drawn cluster, and above them, from `PLACEMENT_FADE_SHIFT`, a copy's
 * fade group (`perInstanceFadeAmount`): its object's fade parameters, in the table the decode reads (`fades`,
 * `../../../session/world/models/copyFades.ts`), 0 for none. `random` is the random number of a
 * copy of a model's instances (`perInstanceRandom`), 0 for
 * every other placement. Both sit in what the record held free: it does not grow.
 */
const PLACEMENT_FIELDS = [
  ['deform', 'u32'],
  ['switches', 'u32'],
  ['wpoDisableSq', 'f32'],
  ['wpoMost', 'f32'],
  ['wpoCentre', 'vec3f'],
  ['outputs', 'u32'],
  ['infoShift', 'u32'],
  ['pageBase', 'u32'],
  ['markedDepth', 'u32'],
] as const

/** @internal What the record holds of a copy: its random number, which its padding leaves room for
 *  (`PLACEMENT_INFO`). Read by name by `visibility/programIdentity.test.ts`. */
export const PLACEMENT_COPY_FIELDS = [['random', 'f32']] as const

/** The record, a copy's random number named, as a program that reads it declares it. */
export const PLACEMENT_INFO = fieldLayout('PlacementInfo', [
  ...PLACEMENT_FIELDS,
  ...PLACEMENT_COPY_FIELDS,
] as const)

/** The record as a program that reads no copy's random number declares it: the same words, that one
 *  left unnamed in the padding, so that the text of such a program names nothing of a copy. */
export const PLACEMENT_INFO_PLAIN = fieldLayout('PlacementInfo', PLACEMENT_FIELDS)
/** That record as a dependency of a program's fragments: declared once whichever lists it. */
export const PLACEMENT_INFO_STRUCT_WGSL = wgslStruct('PlacementInfo', [], PLACEMENT_INFO_PLAIN.wgsl)

/** Where a copy's fade group lies in its record's `markedDepth`, above the marked depth's own 17
 *  bits: 15 bits, 32 767 groups. */
export const PLACEMENT_FADE_SHIFT = 17,
  PLACEMENT_FADE_GROUPS = 1 << (32 - PLACEMENT_FADE_SHIFT)

/** Words of a record, and its bytes. */
export const PLACEMENT_INFO_WORDS = PLACEMENT_INFO.words,
  PLACEMENT_INFO_BYTES = PLACEMENT_INFO.words * 4

/** The object evaluates its surfaces' offsets, and the offsets are a motion for the temporal pass
 *  (`RootOffsetRow.evaluate`, `.velocity`); the HLOD index the placement draws as lies above. */
export const PLACEMENT_EVALUATE = 1,
  PLACEMENT_VELOCITY = 2,
  /** The object is a first-person one: its pages carry the bit in `PageInfo.marks`. */
  PLACEMENT_FIRST_PERSON = 4,
  /** The object is held out of the image's alpha: its rows carry `FLAG_HOLDOUT`. */
  PLACEMENT_HOLDOUT = 8,
  /** The object lets the contact shadow rays through its pixels: its pages carry the bit in `PageInfo.marks`. */
  PLACEMENT_NO_CONTACT_SHADOW = 16
/** The object's light groups, three bits above the contact shadow's, stored (`storedChannelsOf`: zero is
 *  the default): its pages carry them in `PageInfo.marks`, the lights' per-pixel test reads them. */
export const PLACEMENT_CHANNELS_SHIFT = Math.log2(PLACEMENT_NO_CONTACT_SHADOW) + 1
/** The object casts an indirect body shadow (`Object3D.castCapsuleIndirectShadow`): its pages carry the bit in `PageInfo.marks`, above the channels. */
export const PLACEMENT_CAPSULE_INDIRECT_CASTER = 1 << (PLACEMENT_CHANNELS_SHIFT + LIGHT_GROUP_COUNT)
/** The object takes no tyre mark (a `movable` object, or one a body that moves carries,
 *  `objectOffsetRow`): its pages carry the bit in `PageInfo.marks`, above the capsule caster's. */
export const PLACEMENT_NO_MARKS = PLACEMENT_CAPSULE_INDIRECT_CASTER << 1
/** The bits the deepest coplanar layer takes (`MAX_DEPTH_LAYER`): four. */
const PLACEMENT_LAYER_BITS = 32 - Math.clz32(MAX_DEPTH_LAYER)
/** The placement's coplanar layer, from the bit above the no-mark's, in bits no other switch holds —
 *  the record does not grow —, and the mask of its value. */
export const PLACEMENT_LAYER_SHIFT = PLACEMENT_CHANNELS_SHIFT + LIGHT_GROUP_COUNT + 2,
  PLACEMENT_LAYER_MASK = (1 << PLACEMENT_LAYER_BITS) - 1
/** The placement draws by a world's switch — its row lies in a cell file or is a row of an HLOD
 *  cell's actor (`filedCell`) —, the bit above the coplanar layer's: it shows in the image its switch
 *  hides what stood for it, so the decode never dithers it as it arrives (`../../../visibility/arrival.ts`). */
export const PLACEMENT_WORLD_SWITCHED = 1 << (PLACEMENT_LAYER_SHIFT + PLACEMENT_LAYER_BITS)
/** The HLOD index the placement draws as, from the bit above the world switch's: the last field of
 *  the word, read by a shift alone. */
export const PLACEMENT_HLOD_SHIFT = PLACEMENT_LAYER_SHIFT + PLACEMENT_LAYER_BITS + 1
/** The coplanar layer a placement's switches hold (`PLACEMENT_LAYER_SHIFT`): what the decode adds to
 *  its clusters' layers, and the ray query to its hits' distances. */
export const PLACEMENT_LAYER_WGSL = wgslFn(
  'placementLayer',
  [],
  `fn placementLayer(switches:u32)->u32{return (switches>>${PLACEMENT_LAYER_SHIFT}u)&${PLACEMENT_LAYER_MASK}u;}`,
)
/** The bits of the placement's switches the light groups take. */
export const PLACEMENT_CHANNELS_MASK = ALL_LIGHT_GROUPS_MASK << PLACEMENT_CHANNELS_SHIFT
/** The light groups an object's bits hold, stored (`PLACEMENT_CHANNELS_MASK`; zero is the default). */
export const placementStoredChannelsOf = (objectBits: number) =>
  (objectBits & PLACEMENT_CHANNELS_MASK) >>> PLACEMENT_CHANNELS_SHIFT
/** The mask of the light groups an object's bits hold. */
export const placementChannelsOf = (objectBits: number) =>
  storedLightGroups(placementStoredChannelsOf(objectBits))
/** The switches a placement's pages carry in `PageInfo.marks`, copied as they are. */
export const PLACEMENT_PAGE_MARKS =
  PLACEMENT_FIRST_PERSON |
  PLACEMENT_NO_CONTACT_SHADOW |
  PLACEMENT_CHANNELS_MASK |
  PLACEMENT_CAPSULE_INDIRECT_CASTER |
  PLACEMENT_NO_MARKS
/**
 * The bits of an object, one word a root (`RootOffsetRow.bits`, `objectBits`): what its node says that a placement, a page, a
 * blend item reads, in the placement's own bits, under the HLOD index (first person, holdout, no contact shadow, the channels,
 * the capsule caster, no tyre mark).
 * What a view reads of an object (`Object3D.ownerNoSee`, `onlyOwnerSee`) sits above them in the same word (`OBJECT_VIEW_BITS`,
 * `../../rows/page/offsetRow.ts`), out of this mask: no placement carries it.
 */
export const PLACEMENT_OBJECT_BITS = PLACEMENT_PAGE_MARKS | PLACEMENT_HOLDOUT
/** `outputs` of a placement that deforms none of its pages. */
export const NO_OUTPUTS = 0xffffffff
