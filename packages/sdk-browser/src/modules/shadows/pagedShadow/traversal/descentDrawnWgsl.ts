import {
  MOBILITY_DEFORMS,
  MOBILITY_MOVING,
  MOBILITY_OFFSET_INVALIDATES,
} from '../../../../lighting/shadows/mobilityBits.ts'

/** Whether the running entry's view of the shadow views' descent (`traversalWgsl.ts`) draws any of
 *  the clusters under a node's box, as the cull asks it of each cluster
 *  (`../render/renderCullWgsl.ts`): in the layer the placement draws into, a page of the layer to
 *  draw under the box, over a receiver of the cover where the layer asks it. In a set with the
 *  prefiltered distant shadow (`prefiltered`) the marks a caster asks of a page are read by
 *  `pagedShadowCasterMarkMask`, else they are its layer's (`markMask`). The text opens on a line of its own:
 *  it follows the view's (`descentViewText`). */
export const descentDrawnText = (prefiltered: boolean) => /* wgsl */ `
/** Whether the running entry's view of map \`h\` (\`pd\`) draws none of the clusters of placement \`w\`
 *  under the node box \`box\`, in the layer the placement draws into (\`pagedShadowCasterLayer\`, the cull's
 *  rule, decided for the placement as the reference decides it for an instance): a placement cached
 *  still whose surfaces wear an offset that may invalidate has its clusters that evaluate it in the
 *  dynamic layer too. A cell of the tree (no placement) draws something. */
fn pagedShadowDescentNotDrawn(w:u32,h:PagedShadowHandle,pd:PagedShadowProjectionData,box:PagedShadowDescentBox)->bool{
 if(w>=pagedShadowRootCount()){return false;}
 let roots=pagedShadowRootWords(w);
 let layer=pagedShadowCasterLayer((roots.word&${MOBILITY_MOVING | MOBILITY_DEFORMS}u)!=0u,roots.viewBits,pd);
 if(pagedShadowDescentDraws(h,pd,box,layer,pagedShadowCasterUsesCover(layer,pd))){return false;}
 if(!layer.staticLayer||(roots.word&${MOBILITY_OFFSET_INVALIDATES}u)==0u){return true;}
 let offsets=pagedShadowCasterLayer(true,roots.viewBits,pd);
 return !pagedShadowDescentDraws(h,pd,box,offsets,pagedShadowCasterUsesCover(offsets,pd));
}
/** Whether a caster under the node box \`box\` could be drawn into map \`h\`'s (\`pd\`) mip of the running
 *  entry in layer \`layer\`, as the cull asks a caster's: the dynamic layer within the map's dynamic
 *  depth range, and a page of the layer to draw under the box (its fine pages taken too), over a
 *  receiver of the cover where \`cover\` asks it (\`pagedShadowRenderCullViews\`'s \`useCover\`). */
fn pagedShadowDescentDraws(h:PagedShadowHandle,pd:PagedShadowProjectionData,box:PagedShadowDescentBox,layer:PagedShadowCasterLayer,cover:bool)->bool{
 let mip=descentMip();
 return pagedShadowDescentDrawsAt(h,pd,box,pagedShadowMipPixels(box.cull,mip),mip,layer,cover);
}
/** \`pagedShadowDescentDraws\` on the pixels \`pixels\` the box covers of mip \`mip\` (\`pagedShadowMipPixels\`), which a
 *  cell asks of each layer its class holds. */
fn pagedShadowDescentDrawsAt(h:PagedShadowHandle,pd:PagedShadowProjectionData,box:PagedShadowDescentBox,pixels:vec4i,mip:u32,layer:PagedShadowCasterLayer,cover:bool)->bool{
 if(!pagedShadowCasterInDepthRange(layer,box.cull,pd)){return false;}
 return pagedShadowTouchesMappedPixels(h,mip,pagedShadowClipToStaleRect(pixels,h,mip,layer.staticLayer,layer.transitioned),${prefiltered ? 'pagedShadowCasterMarkMask(layer,box.cull,pd)' : 'layer.markMask'},false,cover);
}`
