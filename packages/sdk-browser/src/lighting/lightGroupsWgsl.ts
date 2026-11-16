import { wgslConsts } from '../../../math/src/wgsl/consts.ts'
import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import {
  ALL_LIGHT_GROUPS_MASK,
  DEFAULT_LIGHT_GROUPS_MASK,
} from '../../../sdk-core/src/contracts/lightGroupsAbi.ts'

/** The mask and the stored mask the shaders name, and the one decode of a stored mask (`storedToChannels`): every carrier
 *  (`sdk-core/src/contracts/lightGroupsAbi.ts`) shifts its word to the stored bits and this turns them to the mask, the default's
 *  bit turned back. */
export const LIGHT_GROUPS_WGSL = wgslBlock(
  'LIGHT_GROUPS_WGSL',
  [],
  `${wgslConsts({
    LIGHT_GROUPS_ALL: ALL_LIGHT_GROUPS_MASK,
    LIGHT_GROUPS_DEFAULT: DEFAULT_LIGHT_GROUPS_MASK,
  })}
fn storedToChannels(stored:u32)->u32{return (stored&LIGHT_GROUPS_ALL)^LIGHT_GROUPS_DEFAULT;}`,
)
