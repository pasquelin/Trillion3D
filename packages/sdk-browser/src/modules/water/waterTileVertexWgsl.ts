import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { WATER_TILE_PIXELS, WATER_VIEW_VERTEX } from './waterLayout.ts'
import { WATER_MATH_WGSL } from './waterMathWgsl.ts'

/** `waterTileVertex` draws a tile of the water's list (`waterTileWgsl.ts`) as two triangles, the
 *  instance picking it: the list is bound at `group`, `binding` of the module that draws it — the
 *  blend program's water stage (`waterCommonWgsl.ts`) and the water pass's own programs. */
export const waterTileVertexWgsl = (group: number, binding: number) =>
  wgslBlock(
    `waterTileVertexWgsl(${group}, ${binding})`,
    [WATER_MATH_WGSL],
    `@group(${group}) @binding(${binding}) var<storage,read> waterTiles:array<u32>;
fn waterTileCorner(packed:u32,v:u32)->vec4f{
 let tile=vec2u(packed&0xffffu,packed>>16u);
 // The corners of the two triangles: (0,0) (1,0) (0,1), (0,1) (1,0) (1,1).
 let corner=vec2u(select(0u,1u,v==1u||v==2u||v==4u),select(0u,1u,v==2u||v==4u||v==5u));
 let pixel=vec2f((tile+corner)*${WATER_TILE_PIXELS}u);
 let size=vec2f(water.tiles.zw);
 return vec4f(pixel.x/size.x*2.0-1.0,1.0-pixel.y/size.y*2.0,0.0,1.0);
}
@vertex fn waterTileVertex(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->@builtin(position) vec4f{
 // Past a tile's vertices, one triangle over the whole view.
 if(v>=${WATER_VIEW_VERTEX}u){return vec4f(select(-1.0,3.0,v==${WATER_VIEW_VERTEX + 1}u),select(1.0,-3.0,v==${WATER_VIEW_VERTEX + 2}u),0.0,1.0);}
 return waterTileCorner(waterTiles[i],v);
}`,
  )
