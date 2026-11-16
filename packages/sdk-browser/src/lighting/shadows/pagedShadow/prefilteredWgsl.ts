/**
 * THE PREFILTERED DISTANT SHADOW'S SHADER TEXT (`shadowPrefilteredDistant`): the constants of
 * `prefilteredConstants.ts` and the helpers over a record, a page table entry and a level's texel, listed
 * by the programs of a set that holds the feature (`prefilteredDeps`); a set without it compiles the text
 * it always did.
 */
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from './constants.ts'
import {
  PAGED_SHADOW_ENTRY_SECONDARY_BIT,
  PAGED_SHADOW_FILTER_ARGS_BORDER,
  PAGED_SHADOW_FILTER_ARGS_MERGE,
  PAGED_SHADOW_FILTER_ARGS_SEPARABLE,
  PAGED_SHADOW_FILTER_ARGS_SET_WORDS,
  PAGED_SHADOW_FILTER_LIST_FILTERABLE,
  PAGED_SHADOW_FILTER_LIST_SEPARABLE,
  PAGED_SHADOW_FILTERABLE_BORDER,
  PAGED_SHADOW_FILTERABLE_PAGE_BYTES,
  PAGED_SHADOW_FILTERABLE_PAGE_SIZE,
  PAGED_SHADOW_HISTORY_BLEND_WORD,
  PAGED_SHADOW_HISTORY_COVER_WORD,
  PAGED_SHADOW_HISTORY_IDS_WORD,
  PAGED_SHADOW_HISTORY_RECORDS_WORD,
  PAGED_SHADOW_HISTORY_SUN_WORD,
  PAGED_SHADOW_HISTORY_TABLE_WORD,
  PAGED_SHADOW_MAP_LEVEL_INDEX_MASK,
  PAGED_SHADOW_MAP_LEVEL_INDEX_SHIFT,
  PAGED_SHADOW_MAP_PREFILTERED_DISTANT,
  PAGED_SHADOW_PAGE_AUX_MASK,
  PAGED_SHADOW_PAGE_PRIMARY,
  PAGED_SHADOW_PAGE_SECONDARY,
} from './prefilteredConstants.ts'
import { PAGED_SHADOW_PAGE_ADDRESS_WGSL } from './pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from './projection/projectionDataWgsl.ts'

/** The constants above and the helpers over a record, a page table entry and a level's texel. */
export const PAGED_SHADOW_PREFILTERED_WGSL = wgslBlock(
  'PAGED_SHADOW_PREFILTERED_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_PAGE_ADDRESS_WGSL, PAGED_SHADOW_PROJECTION_DATA_WGSL],
  `
${wgslConsts({
  PAGED_SHADOW_PAGE_PRIMARY,
  PAGED_SHADOW_PAGE_SECONDARY,
  PAGED_SHADOW_PAGE_AUX_MASK,
  PAGED_SHADOW_ENTRY_SECONDARY_BIT,
  PAGED_SHADOW_MAP_PREFILTERED_DISTANT,
  PAGED_SHADOW_MAP_LEVEL_INDEX_SHIFT,
  PAGED_SHADOW_MAP_LEVEL_INDEX_MASK,
  PAGED_SHADOW_FILTERABLE_BORDER,
  PAGED_SHADOW_FILTERABLE_PAGE_SIZE,
  PAGED_SHADOW_FILTERABLE_PAGE_BYTES,
  PAGED_SHADOW_FILTER_ARGS_SET_WORDS,
  PAGED_SHADOW_FILTER_ARGS_SEPARABLE,
  PAGED_SHADOW_FILTER_ARGS_MERGE,
  PAGED_SHADOW_FILTER_ARGS_BORDER,
  PAGED_SHADOW_FILTER_LIST_SEPARABLE,
  PAGED_SHADOW_FILTER_LIST_FILTERABLE,
})}
/** Whether a page table entry is a secondary request: its page holds a filtered pool page. */
fn pagedShadowEntrySecondary(entry:u32)->bool{return (entry&PAGED_SHADOW_ENTRY_SECONDARY_BIT)!=0u;}
/** The entry of a page just granted, valid for rendering, \`secondary\` when a finer level's page
 *  falls back on it. */
fn pagedShadowPackSecondaryTableEntry(physicalAddress:vec2u,secondary:bool)->u32{
 return pagedShadowPackTableEntry(physicalAddress,true)|select(0u,PAGED_SHADOW_ENTRY_SECONDARY_BIT,secondary);
}
/** Whether the map is a level of a clipmap that holds a prefiltered distant shadow. */
fn pagedShadowMapPrefiltered(pd:PagedShadowProjectionData)->bool{return (pd.flags&PAGED_SHADOW_MAP_PREFILTERED_DISTANT)!=0u;}
/** The map's index in its clipmap, 0 for the finest level; set where \`pagedShadowMapPrefiltered\`. */
fn pagedShadowClipmapLevelIndex(pd:PagedShadowProjectionData)->u32{return (pd.flags>>PAGED_SHADOW_MAP_LEVEL_INDEX_SHIFT)&PAGED_SHADOW_MAP_LEVEL_INDEX_MASK;}
/** The place of a texel \`texel\` of a level's map: its page, and where it lies in it. */
struct PagedShadowLevelTexel{vPage:vec2i,inPage:vec2f,}
fn pagedShadowLevelTexelAt(texel:vec2f)->PagedShadowLevelTexel{
 let vPage=vec2i(floor(texel*(1.0/f32(PAGED_SHADOW_PAGE_TEXELS))));
 return PagedShadowLevelTexel(vPage,texel-vec2f(vPage*i32(PAGED_SHADOW_PAGE_TEXELS)));
}
`,
)

/** The history's header words, through the module's \`pagedShadowFilterableHistoryLoad(i:u32)->u32\`
 *  (\`filterableHistory\`). */
export const PAGED_SHADOW_HISTORY_WGSL = wgslBlock(
  'PAGED_SHADOW_HISTORY_WGSL',
  [],
  `
${wgslConsts({ PAGED_SHADOW_HISTORY_BLEND_WORD, PAGED_SHADOW_HISTORY_SUN_WORD })}
fn pagedShadowHistoryRecordsWord()->u32{return pagedShadowFilterableHistoryLoad(${PAGED_SHADOW_HISTORY_RECORDS_WORD}u);}
fn pagedShadowHistoryTableWord()->u32{return pagedShadowFilterableHistoryLoad(${PAGED_SHADOW_HISTORY_TABLE_WORD}u);}
fn pagedShadowHistoryCoverWord()->u32{return pagedShadowFilterableHistoryLoad(${PAGED_SHADOW_HISTORY_COVER_WORD}u);}
fn pagedShadowHistoryIdsWord()->u32{return pagedShadowFilterableHistoryLoad(${PAGED_SHADOW_HISTORY_IDS_WORD}u);}
/** The share of the previous frame the filter keeps: 0 while the history is not valid. */
fn pagedShadowHistoryBlend()->f32{return bitcast<f32>(pagedShadowFilterableHistoryLoad(PAGED_SHADOW_HISTORY_BLEND_WORD));}
/** The id of the current frame's first sun map: the sun maps' place in the history is their id less it. */
fn pagedShadowHistorySunBase()->u32{return pagedShadowFilterableHistoryLoad(PAGED_SHADOW_HISTORY_SUN_WORD);}
`,
)

/** The prefiltered block a program lists when its layout holds the feature. */
export const prefilteredDeps = (on: boolean) => (on ? [PAGED_SHADOW_PREFILTERED_WGSL] : [])
