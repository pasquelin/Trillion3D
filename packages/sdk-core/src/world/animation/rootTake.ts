// ROOT TAKE: which tracks of an action's clip move its mixer's root bone (`Action.rootMotion`),
// found once a bone name: the tracks its pose holds at their first key, Unreal's root lock. Read
// by the pose, the core's write while the mixers' rich update is on its way (`mixer.ts`) as that
// update's (`mixerRich.ts`); the bone's move over the stretches a clock passes is
// `rootMotion.ts`'s, which keeps its state on the take: the CDN core holds the tracks alone.
import type { Action } from './mixer.ts'
import type { Stretch } from './rootMotion.ts'

/** What an action taking root motion keeps of its clip's root bone, found once a bone name. */
export type RootTake = {
  /** The bone it was found for (`Mixer.rootBone`). */ bone: string
  /** The clip's track of the bone's position and of its quaternion, by rank; -1, none. */
  position: number
  quaternion: number
  /** What `rootMotion.ts` keeps of the bone's move, a type alone in the core; `undefined` until a
   *  clock moved it. */
  stretch: Stretch | undefined
}

/** `action`'s take of its mixer's root bone, found again when the bone's name changed; `null`
 *  while it takes no root motion or adds its clip (an additive action's moves none), the mixer
 *  names no bone or the clip moves it by no track. An update walked late passes the `bone` and
 *  whether it was `taken` as they stood when it was logged (`mixerLog.ts`'s `modeOf`). */
export function rootTakeOf(
  action: Action,
  bone = action.mixer.rootBone,
  taken = action.rootMotion && action.blendMode !== 'additive',
): RootTake | null {
  if (!taken || bone === null) return null
  let take = action._root as RootTake | undefined
  if (take?.bone !== bone) {
    const find = (field: string) =>
      action.clip.tracks.findIndex((tr) => tr.name === `${bone}.${field}`)
    action._root = take = {
      bone,
      position: find('position'),
      quaternion: find('quaternion'),
      stretch: undefined,
    }
  }
  return take.position < 0 && take.quaternion < 0 ? null : take
}
