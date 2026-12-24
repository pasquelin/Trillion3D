import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/** The share of a probe's guided rays drawn evenly over the directions its pixels ask: the defensive half of the mixture, which
 *  holds a ray's weight under `1 / (share · rays)` times the directions asked, however dark the light makes them. */
const GUIDED_EVEN_SHARE = 0.25

/** What a guided ray's word (`SP_HITS`) carries in the fifteen bits above those of its texel: its weight, a half float with no sign and nine
 *  bits of mantissa, in bits 17 to 30 (`spRayWeight`; none, a ray of the texel's own share, weighs one), and whether the texel of its lane is
 *  one its probe's pixels ask (`spRayAsked`): gathered, at zero where no guided ray fell in it, never a hole the filter fills. */
export const SP_RAY_WEIGHT = wgslBlock(
  'SP_RAY_WEIGHT',
  [],
  `fn spRayWeightBits(weight:f32)->u32{return (((pack2x16float(vec2f(weight,0.0))&0x7fffu)+1u)>>1u)<<17u;}
const SP_RAY_ASKED:u32=0x80000000u;
fn spRayAsked(word:u32)->bool{return (word&SP_RAY_ASKED)!=0u;}
fn spRayWeight(word:u32)->f32{
 let bits=(word>>17u)&0x3fffu;
 return select(1.0,unpack2x16float(bits<<1u).x,bits!=0u);
}`,
)

/** The hit code of a texel a guided probe's pixels ask and no ray fell in: gathered, at zero light, with no hit to name. A hit's own code is
 *  above it where rays are placed (`spTexelEnd`). Coded as the furthest hit, such texels opened the extra occlusion of a corner and weighed
 *  their lit neighbours under their empty ones. */
export const SP_ASKED_HIT = wgslBlock('SP_ASKED_HIT', [], 'const SP_ASKED_CODE:f32=1.0;')

/**
 * THE GUIDED RAYS (`viewProbeGuidedRays`): `sp.lit.w` rays a probe in place of one a texel, drawn where the light
 * comes from. A texel's probability is a mixture: three quarters its share of the importance sampling's probabilities (`spRayPdf`: the cosine
 * lobes of the probe's pixels times the light the last image gathered there), one quarter an even share of the texels its pixels ask
 * (`GUIDED_EVEN_SHARE`); a texel no pixel asks, or under the least probability traced, takes none, as the merges of the sorted rays leave it.
 * The rays are drawn in strata (`spGuidedRay`): ray `k` of `K` at `(k + ξ) / K` of the sums of the probabilities (`spGuidedScan`, inclusive,
 * the workgroup's), ξ the tile's blue noise at the rays' turn, so a texel of probability `p` takes `⌊K·p⌋` or `⌈K·p⌉` rays. Each weighs
 * `1 / (K·p)` (`spRayWeightBits`, read by the composite): the light a texel gathers is, on average, the light of its own ray, whatever the
 * probabilities. The first ray of a texel is traced through it at its level; a second and the next through one of its four quarters, a level
 * down — four times the weight for a quarter of the share of the sphere —, the quarters turned by ξ, so each still stands for the whole
 * texel on average. The rays past `K` are cast nowhere (`SP_RAY_NONE`): the lanes of the trace stand idle in whole waves. A texel asked that
 * no ray fell in gathers zero, its share of the estimate, not a hole: the lane of each texel says it is asked (`SP_RAY_ASKED`), and the
 * composite counts it gathered (#1663: counted as holes, the filter took the weighed texels for the whole probe, the light rose by one over
 * the share of texels a ray fell in, and again at each image where the probes reused it). ξ turns with the probes' gather state
 * (`sp.frames.x`), never with the eight directions' turn alone: a heavy ray drawn at the same place every eighth image stood still.
 */
export const SP_GUIDED = wgslBlock(
  'SP_GUIDED',
  [SP_RAY_WEIGHT],
  `const SP_GUIDED_EVEN:f32=${GUIDED_EVEN_SHARE};
/** The inclusive sums of the texels' probabilities (\`x\`) and of the texels asked (\`y\`), in the order of the lanes. */
var<workgroup> guidedSums:array<vec2f,SP_RAYS>;
/** The sums \`guidedSums\` of the texels up to the probe's lane \`lane\`, from the probability \`pdf\` the importance gives its texel. */
fn spGuidedScan(lane:u32,pdf:f32){
 let asked=pdf>=max(sp.weights.z,0.0);
 guidedSums[lane]=select(vec2f(0.0),vec2f(pdf,1.0),asked);
 for(var stride=1u;stride<SP_RAYS;stride*=2u){
  workgroupBarrier();
  let before=select(vec2f(0.0),guidedSums[max(lane,stride)-stride],lane>=stride);
  workgroupBarrier();
  guidedSums[lane]+=before;
 }
 workgroupBarrier();
}
/** The share of the draws up to a texel of sums \`sums\`, of the probe's totals \`total\`: the importance's, three quarters, and the even
 *  share of the texels asked, a quarter — all of it where the importance gives no texel any probability. */
fn spGuidedCdf(sums:vec2f,total:vec2f)->f32{
 if(total.x<=0.0){return sums.y/total.y;}
 return (1.0-SP_GUIDED_EVEN)*sums.x/total.x+SP_GUIDED_EVEN*sums.y/total.y;
}
/** The most the strata's offset is: under one. */
const SP_GUIDED_XI_MOST:f32=0.999;
/** Whether a pixel asks the texel \`t\`: the counts are whole numbers, their sums exact. */
fn spGuidedAsked(t:u32)->bool{return guidedSums[t].y>select(0.0,guidedSums[max(t,1u)-1u].y,t>0u);}
/** The ray word of the guided ray \`lane\` (\`spGuidedScan\` done), \`count\` of them, the strata offset by \`xi\`, with the bit that says
 *  whether the texel of the lane is asked (\`SP_RAY_ASKED\`): the composite counts it gathered, at zero where no ray fell in it. */
fn spGuidedRay(lane:u32,count:u32,xi:f32)->u32{
 return spGuidedDraw(lane,count,xi)|select(0u,SP_RAY_ASKED,spGuidedAsked(lane));
}
/** The word of the guided ray \`lane\` alone, what it draws (\`spGuidedRay\`). */
fn spGuidedDraw(lane:u32,count:u32,xi:f32)->u32{
 let total=guidedSums[SP_RAYS-1u];
 if(lane>=count||total.y<=0.0){return SP_RAY_NONE;}
 // The noise's highest number is one, its stratum's end: past the last texel asked, on none.
 let offset=min(xi,SP_GUIDED_XI_MOST);
 let u=(f32(lane)+offset)/f32(count);
 var lo=0u;
 var hi=SP_RAYS-1u;
 while(lo<hi){
  let mid=(lo+hi)/2u;
  if(spGuidedCdf(guidedSums[mid],total)>u){hi=mid;}else{lo=mid+1u;}
 }
 // Two neighbours' sums part by a rounding where the texel is not asked: the ray is its nearest asked texel's before it, else after.
 while(lo>0u&&!spGuidedAsked(lo)){lo--;}
 while(lo<SP_RAYS-1u&&!spGuidedAsked(lo)){lo++;}
 let below=select(vec2f(0.0),guidedSums[max(lo,1u)-1u],lo>0u);
 let before=spGuidedCdf(below,total);
 // At least the even share of a texel, whatever the sums' rounding: a probability of nothing but it gave a ray an endless weight (#1663).
 let p=spGuidedCdf(vec2f(max(guidedSums[lo].x-below.x,0.0),1.0),total);
 let weight=1.0/(f32(count)*p);
 let t=vec2u(lo%SP_TRACE,lo/SP_TRACE);
 // The rays the strata gave the texel before this one: the first of them is \`⌈K·before − ξ⌉\`.
 let first=u32(max(ceil(f32(count)*before-offset),0.0));
 let repeat=lane-min(first,lane);
 if(repeat==0u){return spPackRay(t,SP_IMPORTANCE_LEVELS)|spRayWeightBits(weight);}
 let quarter=(repeat-1u+u32(offset*4.0))&3u;
 return spPackRay(t*2u+vec2u(quarter&1u,quarter>>1u),SP_IMPORTANCE_LEVELS-1u)|spRayWeightBits(4.0*weight);
}`,
)
