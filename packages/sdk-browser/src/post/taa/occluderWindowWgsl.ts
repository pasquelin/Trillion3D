import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ndcToPixel } from '../../../../math/src/wgsl/projection.ts'

/** The texels each side of a workgroup's tile its occluders' window adds (`occluderWindowWgsl`):
 *  the bilinear corner past the last texel, and a margin for the parallax between the tile's
 *  surfaces. */
const WINDOW_MARGIN = 2

/** @internal The side of the occluders' window of a workgroup of `tile × tile` texels. Read by name
 *  by `velocityTile.test.ts`. */
export const occluderWindowSide = (tile: number) => tile + 2 * WINDOW_MARGIN

/**
 * THE OCCLUDERS' WINDOW OF A WORKGROUP OF THE NEAREST VELOCITY, in workgroup memory: the square of
 * render texels the workgroup's tile stood at in the last image — its centre texel carried back by
 * its motion (its own where its word says it moves by itself, the camera's alone at its depth
 * else), `occluderWindowSide` a side around it (`placeOccluderWindow`, every lane of the tile's same
 * values, `velocityTileWgsl`, which the program lists beside: one window for the workgroup). A
 * perspective view's occluder word (`scatterOccluder`) that falls in it keeps its greatest in the
 * window (`scatterWord`), one falling past it in the occluders' buffer at once; once every lane
 * scattered, the window's words are given to the buffer, one greatest each (`flushOccluders`, a
 * barrier then a lane-strided pass). A word is the greatest of the words scattered to its texel
 * whatever their order, so the buffer holds the words it held — where the tile's texels moved
 * alike, a buffer's atomic a word of the window, where each texel made four. The orthographic
 * view's two words, the second kept by whichever made the first, stay the buffer's.
 */
export const occluderWindowWgsl = (tile: number) => {
  const side = occluderWindowSide(tile),
    words = side * side
  return wgslBlock(
    `OCCLUDER_WINDOW_${tile}_WGSL`,
    [ndcToPixel],
    `
var<workgroup> occluderWindow:array<atomic<u32>,${words}>;
var<private> windowOrigin:vec2i;
fn placeOccluderWindow(){
 let c=tileOrigin+vec2i(${1 + tile / 2});
 let word=tileWordAt(c).r;
 let screen=screenOfTexel(clampTexel(c));
 let v=select(cameraOnlyMotion(screen,tileDepthAt(c)),decodeVector(word),hasOwnMotion(word));
 windowOrigin=vec2i(floor(ndcToPixel(screen-v,view.render.xy)))-vec2i(${side / 2});
}
fn scatterWord(at:vec2i,index:u32,word:u32){
 let w=at-windowOrigin;
 if(all(w>=vec2i(0))&&all(w<vec2i(${side}))){atomicMax(&occluderWindow[u32(w.y*${side}+w.x)],word);}
 else{atomicMax(&occluders[index],word);}
}
fn flushOccluders(lane:u32){
 workgroupBarrier();
 let size=vec2i(view.render.xy);
 for(var i=lane;i<${words}u;i+=${tile * tile}u){
  let word=atomicLoad(&occluderWindow[i]);
  let at=windowOrigin+vec2i(i32(i%${side}u),i32(i/${side}u));
  if(word!=0u&&all(at>=vec2i(0))&&all(at<size)){atomicMax(&occluders[u32(at.y)*u32(size.x)+u32(at.x)],word);}
 }
}`,
  )
}
