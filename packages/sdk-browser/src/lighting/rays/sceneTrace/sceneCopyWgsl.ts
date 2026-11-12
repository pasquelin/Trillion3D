import { wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { INSTANCE_FADE_WGSL } from '../../../materials/graph/instanceWgsl.ts'
import { TRACED_MATERIAL_WORDS } from '../../reflections/translucency/materialWords.ts'
import type { CopyMovesSince } from '../../../placement/copyMoves.ts'

/** The words a placement takes in the scene trace's table past the placements' material words, where the session draws copies of
 *  models' instances (`WebgpuVisState.drawsCopies`): its random number, its fade group's word at the view's scale (`copyFades.ts`)
 *  and the centre of the whole copy in its primitive's space, which every mesh of the copy measures its fade to — zeros for a
 *  placement of no copy, and the centre's for a copy of no fade. The centre is the copy's, not the primitive's (its root's box in the
 *  trace's geometry), so that a copy's meshes fade as one. */
export const SCENE_COPY_WORDS = 5

/** The copy words of a root written at `at` of `words` (`floats` the same words), with the `stamp` of what they depend on besides the
 *  roots — a whole table to write again where it moved — and the ranks whose words moved since (`moved`, from the reader's mark): while
 *  the roots and the stamp stand, only those are written again. */
export type TracedCopyReader<Root> = ((
  root: Root,
  words: Uint32Array,
  floats: Float32Array,
  at: number,
) => void) & {
  readonly stamp: readonly unknown[]
  /** The ranks whose copy words moved past `mark` — those of `ranks` from `from` on, read at once —, and the mark they reach;
   *  none where the marks were let go (the table is then written whole). */
  moved(mark: number): CopyMovesSince | undefined
}

/** Where placement `placement`'s copy words begin in the scene trace's table: past the placements' material words, which
 *  begin at `materialWord`, as many as the placements between `placementWord` and `cellsWord` have room for
 *  (`SCENE_COPY_WORDS`). In the programs of a session that draws copies alone, whose table holds the words. */
export const SCENE_COPY_AT_WGSL = wgslFn(
  'stCopyAt',
  [],
  `fn stCopyAt(placement:u32)->u32{
 return stParams.materialWord+${TRACED_MATERIAL_WORDS}u*(stParams.cellsWord-stParams.placementWord)+placement*${SCENE_COPY_WORDS}u;
}`,
)

/**
 * `stCopyOf(placement)`: the random number of placement `placement`'s copy and the share its fade takes away (`perInstanceRandom`,
 * `perInstanceFadeAmount`), read from its copy words (`SCENE_COPY_WORDS`, past the placements' material words: where they begin
 * follows from the words the parameters name, `materialWord` and the room of the placements between `placementWord` and
 * `cellsWord`): the fade measured from the trace's eye to the centre of the whole copy placed by its world, as the raster's resolve
 * measures it from the image's. In the programs of a session that draws copies alone, whose table holds the words; the host lists
 * the scene trace.
 */
export const SCENE_COPY_WGSL = wgslFn(
  'stCopyOf',
  [INSTANCE_FADE_WGSL, SCENE_COPY_AT_WGSL],
  `fn stCopyOf(placement:u32)->vec2f{
 let at=stCopyAt(placement);
 let random=bitcast<f32>(stTable[at]);
 let fade=stTable[at+1u];
 if(fade==0u){return vec2f(random,0.0);}
 let local=bitcast<vec3f>(vec3u(stTable[at+2u],stTable[at+3u],stTable[at+4u]));
 let placed=(worldsWorldAtEye(placement,stParams.eyeXY,stEyeZ())*vec4f(local,1.0)).xyz;
 return vec2f(random,mgInstanceFadeOut(fade,placed,vec3f(0.0)));
}`,
)
