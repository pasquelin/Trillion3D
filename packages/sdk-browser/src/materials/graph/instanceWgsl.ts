import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'

/** The parts a copy's random number is held to (`copyRandomOf`, `../../session/world/models/copyData.ts`):
 *  its row carries it at a part's middle, the one value every pass reads — the translucent pass
 *  hands it over in a lane that holds no finer (`../../blend/copyLane.ts`). */
export const COPY_RANDOM_PARTS = 16384

/**
 * The share of a copy of a model's instances its fade takes away at `eye`
 * (`mgInstance.y`, one less the reference's `PerInstanceFadeAmount`), from the drawn
 * cluster's record (`PageInfo.fade`), measured to the centre of the copy's bounds `at`, as the
 * reference measures it to an instance's (`LocalBoundsCenter`): `saturate((d − start) · scale)`,
 * the fade's start and scale the two half floats of `fade` (its group's, `copyFades.ts`), both
 * zero for none, which takes nothing away. The copy's random number is the record's `random`.
 */
export const INSTANCE_FADE_WGSL = wgslFn(
  'mgInstanceFadeOut',
  [],
  `fn mgInstanceFadeOut(fade:u32,at:vec3f,eye:vec3f)->f32{
 let f=unpack2x16float(fade);
 return saturate((length(at-eye)-f.x)*f.y);
}`,
)

/** What a copy of a model's instances carries to a graph, as two expressions of its host: its random
 *  number and the share its fade takes away. */
export interface CopyExpressions {
  readonly random: string
  readonly fadeOut: string
}

/** What the record `page` placed at `world` gives a copy, the eye at `eye`: the fade measured to the
 *  centre of its bounds (`PageInfo.wpoCentre`). */
export const recordCopy = (page: string, world: string, eye: string): CopyExpressions => ({
  random: `${page}.random`,
  fadeOut: `mgInstanceFadeOut(${page}.fade,(${world}*vec4f(${page}.wpoCentre,1.0)).xyz,${eye})`,
})

/** What a copy of a model's instances carries to a graph that reads it (`Uses.instance`): its random
 *  number and the share its fade takes away (`perInstanceRandom`, `perInstanceFadeAmount`), set by
 *  the graph's host before it calls an output (`instanceContext`), zeros where none is set. A private
 *  of its own rather than a member of `MgContext`: a graph that reads no copy declares a context
 *  that holds no word of it. */
export const GRAPH_INSTANCE_WGSL = wgslBlock(
  'GRAPH_INSTANCE_WGSL',
  [],
  'var<private> mgInstance:vec2f=vec2f(0.0);',
)

/** The statement that gives a graph that reads a copy's values (`Uses.instance`) the copy's random
 *  number and fade, `copy` (`GRAPH_INSTANCE_WGSL`). */
export const instanceContext = (copy: CopyExpressions) =>
  ` mgInstance=vec2f(${copy.random},${copy.fadeOut});
`
