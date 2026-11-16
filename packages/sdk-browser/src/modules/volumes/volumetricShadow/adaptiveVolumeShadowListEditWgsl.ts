import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { ADAPTIVE_VOLUME_SHADOW_WGSL } from './adaptiveVolumeShadowWgsl.ts'

/**
 * THE EDIT OF A TEXEL'S LINKED LIST, the ways a sample is added to the run of `maxCount` entries that starts at entry `pixel` of the
 * host's list (a read-write storage array of two-word entries, `adaptiveVolumeShadowList`): appended while there is room, else, by the error of the
 * polyline the samples make, the one whose removal changes it least is replaced; without compression the last entry is overwritten. The
 * host is the shadow map's render and combine passes. `prev` is the last entry added, `next` the entry the next sample takes.
 */
export const ADAPTIVE_VOLUME_SHADOW_LIST_EDIT_WGSL = wgslBlock(
  'ADAPTIVE_VOLUME_SHADOW_LIST_EDIT_WGSL',
  [ADAPTIVE_VOLUME_SHADOW_WGSL],
  `
/** The entry whose removal marks the least geometric error: the area of the triangle it makes with its two neighbours. */
fn adaptiveVolumeShadowLowestErrorIndex(pixel:i32,maxCount:i32)->i32{
 var lowestIndex=0;
 var lowest=1.0e6;
 for(var index=1;index<maxCount-1;index++){
  let entry=adaptiveVolumeShadowList[pixel+index];
  let before=adaptiveVolumeShadowListSample(adaptiveVolumeShadowList[pixel+i32(adaptiveVolumeShadowListPrev(entry))]);
  let here=adaptiveVolumeShadowListSample(entry);
  let after=adaptiveVolumeShadowListSample(adaptiveVolumeShadowList[pixel+i32(adaptiveVolumeShadowListNext(entry))]);
  let error=abs((after.x-before.x)*(after.tau-here.tau)-(after.x-here.x)*(after.tau-before.tau));
  if(error<lowest){lowest=error;lowestIndex=index;}
 }
 return lowestIndex;
}
fn adaptiveVolumeShadowAddSample(s:AdaptiveVolumeShadowSample,pixel:i32,prev:ptr<function,i32>,next:ptr<function,i32>){
 var entry=adaptiveVolumeShadowListSetSample(vec2u(0u),s);
 entry=adaptiveVolumeShadowListSetPrev(entry,u32(*prev));
 entry=adaptiveVolumeShadowListSetNext(entry,u32(*next+1));
 adaptiveVolumeShadowList[pixel+*next]=entry;
 *prev=*next;
 *next=*next+1;
}
/** Takes the entry out of its neighbours' links and puts the sample in its place between the entries named. */
fn adaptiveVolumeShadowReplaceSample(pixel:i32,index:i32,s:AdaptiveVolumeShadowSample,prevLink:i32,nextLink:i32){
 let old=adaptiveVolumeShadowList[pixel+index];
 let before=i32(adaptiveVolumeShadowListPrev(old));
 let after=i32(adaptiveVolumeShadowListNext(old));
 adaptiveVolumeShadowList[pixel+before]=adaptiveVolumeShadowListSetNext(adaptiveVolumeShadowList[pixel+before],u32(after));
 adaptiveVolumeShadowList[pixel+after]=adaptiveVolumeShadowListSetPrev(adaptiveVolumeShadowList[pixel+after],u32(before));
 var entry=adaptiveVolumeShadowListSetSample(old,s);
 entry=adaptiveVolumeShadowListSetPrev(entry,u32(prevLink));
 entry=adaptiveVolumeShadowListSetNext(entry,u32(nextLink));
 adaptiveVolumeShadowList[pixel+index]=entry;
 adaptiveVolumeShadowList[pixel+prevLink]=adaptiveVolumeShadowListSetNext(adaptiveVolumeShadowList[pixel+prevLink],u32(index));
 adaptiveVolumeShadowList[pixel+nextLink]=adaptiveVolumeShadowListSetPrev(adaptiveVolumeShadowList[pixel+nextLink],u32(index));
}
fn adaptiveVolumeShadowAddOrReplaceSample(s:AdaptiveVolumeShadowSample,pixel:i32,maxCount:i32,compress:bool,prev:ptr<function,i32>,next:ptr<function,i32>){
 if(*next<maxCount-1){
  adaptiveVolumeShadowAddSample(s,pixel,prev,next);
  return;
 }
 let last=pixel+maxCount-1;
 if(compress){
  // A fictitious sample at the last entry gives the error of the one before it.
  adaptiveVolumeShadowList[last]=adaptiveVolumeShadowListSetPrev(adaptiveVolumeShadowListSetSample(adaptiveVolumeShadowList[last],s),u32(*prev));
  adaptiveVolumeShadowList[pixel+*prev]=adaptiveVolumeShadowListSetNext(adaptiveVolumeShadowList[pixel+*prev],u32(maxCount-1));
  let lowest=adaptiveVolumeShadowLowestErrorIndex(pixel,maxCount);
  if(lowest>0){
   if(lowest==*prev){
    adaptiveVolumeShadowList[pixel+*prev]=adaptiveVolumeShadowListSetSample(adaptiveVolumeShadowList[pixel+*prev],s);
   }else{
    adaptiveVolumeShadowReplaceSample(pixel,lowest,s,*prev,maxCount-1);
   }
   *prev=lowest;
  }
 }else{
  adaptiveVolumeShadowList[last]=adaptiveVolumeShadowListSetPrev(adaptiveVolumeShadowListSetSample(adaptiveVolumeShadowList[last],s),u32(*prev));
  *prev=maxCount-1;
 }
}`,
)
