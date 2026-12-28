import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/engine.ts'

/**
 * THE LINEAR BLEND OF A JOINT PALETTE, in WGSL, written once for every storage a palette lies in: the deformation stage's float pool
 * (`../../modules/deformation/deformWgsl.ts`), and the scene trace's table, whose rays move the triangles of a deformed mesh as the stage
 * moves its vertices (`../../lighting/rays/sceneTrace/sceneTraceDeformWgsl.ts`). A palette is `PALETTE_FLOATS` floats a joint, the three
 * rows of its matrix.
 */

/** Where a palette lies: the expression of the float at word `at` of its storage, and the prefix its reads are named with. */
export type PaletteSource = { readonly prefix: string; readonly float: (at: string) => string }

/** `${prefix}Joint(at,j,count)`: joint `j` of the palette at `at` (`count` joints, the last one standing for a larger rank), its three
 *  rows. */
export const paletteJointFn = ({ prefix, float }: PaletteSource) => {
  const row = (k: number) => float(k ? `b+${k}u` : 'b')
  return `fn ${prefix}Joint(at:u32,j:u32,count:u32)->mat3x4f{
 let b=at+min(j,count-1u)*${PALETTE_FLOATS}u;
 return mat3x4f(${row(0)},${row(1)},${row(2)},${row(3)},
  ${row(4)},${row(5)},${row(6)},${row(7)},
  ${row(8)},${row(9)},${row(10)},${row(11)});
}`
}

/**
 * The blend of a palette's joints, a function `name` over its own `params`, then the palette (`at`, `count` joints) and `v`: a point
 * (`w` 1) or a direction (`w` 0) carried by the weighed sum of its joints, renormalised by the weights' total, untouched where they sum
 * to none. `weight` and `joint` are the expressions of influence `k`'s weight and joint, over `params`; `${prefix}Joint` reads a joint
 * (`paletteJointFn`).
 */
export const skinBlendFn = (
  { prefix }: Pick<PaletteSource, 'prefix'>,
  {
    name,
    params,
    influences,
    weight,
    joint,
  }: { name: string; params: string; influences: string; weight: string; joint: string },
) => `fn ${name}(${params},at:u32,count:u32,v:vec4f)->vec3f{
 var result=vec3f(0.0);var total=0.0;
 for(var k=0u;k<${influences};k++){
  let weight=${weight};total+=weight;
  if(weight!=0.0){result+=weight*(v*${prefix}Joint(at,${joint},count));}
 }
 if(total>0.0){return result/total;}return v.xyz;
}`
