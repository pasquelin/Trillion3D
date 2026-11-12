import { COLD_HAS_BOX, COLD_MAX, COLD_MIN, COLD_TRIANGLES, COLD_WORDS } from '../layout.ts'
import { INFO_SHIFT_WORD, RECORD_SHIFT_WORD } from '../frameTable.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslBlock, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { bitIsSet, bitWord, ceilDivWgsl } from '../../../../../math/src/wgsl/integer.ts'

/**
 * Cold record of a cluster and page residency, read by word in one buffer.
 *
 * Box and residency in one structure would be read whole by the five frame passes, most of the
 * time to take only a flag. The buffer is an array of words: the residency bit sets first — one
 * word for thirty-two pages, hence one cache line for five hundred —, then the cold records, one
 * per UNIQUE cluster, which the cluster tests read the box and the triangles from. No word per
 * page: a page's placement travels in the entries that carry it (`levelWgsl.ts`).
 *
 * A page reaches its hot and cold records through `recordOf`: its index plus its placement's
 * shift, its frame row's `RECORD_SHIFT_WORD` (`../frameTable.ts`). Ranks are those of `../layout.ts`, sole source of
 * the layout: the oracle rereads them through `../records.fixture.ts`, which keeps it bit-for-bit on the
 * shader. The bases below are the WGSL twins of `../layout.ts`' own (`residentWords` to `coldBase`):
 * they read the counts off the uniforms.
 */
/** Cold words `first` to `first + n - 1` of record `r`, as a vector's components. */
const coldWords = (first: number, n: number) =>
  Array.from({ length: n }, (_, k) => `coldF(r,${first + k}u)`).join(',')

/** The words of the residency bit sets that open the cold table, one for thirty-two pages: the
 *  cut's clusters (`cutView.clusterCount`). A default: a program that reads the table beside
 *  another count of pages declares its own `residentWords`, which replaces it. */
const DAG_RESIDENT_WORDS_WGSL = wgslFn(
  'residentWords',
  [ceilDivWgsl],
  'fn residentWords()->u32{return ceilDiv(cutView.clusterCount,32u);}',
  { weak: true },
)

export const DAG_RECORD_WGSL = wgslBlock(
  'DAG_RECORD_WGSL',
  [ceilDivWgsl, bitWord, bitIsSet, DAG_RESIDENT_WORDS_WGSL],
  `${wgslConsts({ COLD: COLD_WORDS })}
/** Shared record of page \`i\` of primitive \`w\`: a wrapping add, as \`recordOf\` on the host. */
fn recordOf(i:u32,w:u32)->u32{return i+framesWord(w,${RECORD_SHIFT_WORD}u);}
/** The cluster record (\`../info/clusterInfoLayout.ts\`) of page \`i\` of primitive \`w\`: its index plus the
 *  shift of its page array, its frame row's \`INFO_SHIFT_WORD\`. */
fn infoOf(i:u32,w:u32)->u32{return i+framesWord(w,${INFO_SHIFT_WORD}u);}
fn coldBase()->u32{return 2u*residentWords();}
fn coldF(r:u32,k:u32)->f32{return bitcast<f32>(coldAt(coldBase()+r*COLD+k));}
fn boxMin(r:u32)->vec3f{return vec3f(${coldWords(COLD_MIN, 3)});}
fn hasBox(r:u32)->f32{return coldF(r,${COLD_HAS_BOX}u);}
fn boxMax(r:u32)->vec3f{return vec3f(${coldWords(COLD_MAX, 3)});}
/** Cluster triangles, read as a whole word: frame totals accumulate them. */
fn trianglesOf(r:u32)->u32{return coldAt(coldBase()+r*COLD+${COLD_TRIANGLES}u);}
/** The cut rule's two bit sets open the table, one word for thirty-two pages:
 *  \`resident(c)\` then \`resident(childGroup(c))\` (\`../../cut/readiness.ts\`). A bit is a page of a
 *  page array, named by its cluster record \`n\` (\`infoOf\`): every placement of the array reads
 *  the same residency (\`../readiness.ts\`). */
fn isResident(n:u32)->bool{return bitIsSet(coldAt(bitWord(n)),n);}
fn childResident(n:u32)->bool{return bitIsSet(coldAt(residentWords()+bitWord(n)),n);}
/** The bits of the \`count\` cluster records from \`first\` — a leaf's, which follow each other — in
 *  the bit set opening at word \`words\`: whether every one is set (\`all\`), else whether any is.
 *  Whole words are read, masked at both ends: two for a leaf of thirty-two clusters or fewer, one
 *  per cluster never. */
fn bitRange(words:u32,first:u32,count:u32,all:bool)->bool{
 if(count==0u){return all;}
 let last=first+count-1u;
 let w0=bitWord(first);
 let w1=bitWord(last);
 for(var w=w0;w<=w1;w++){
  let lo=select(0u,first&31u,w==w0);
  let hi=select(31u,last&31u,w==w1);
  let mask=(0xffffffffu>>(31u-hi))&(0xffffffffu<<lo);
  let bits=coldAt(words+w)&mask;
  if(all&&bits!=mask){return false;}
  if(!all&&bits!=0u){return true;}
 }
 return all;
}
/** Whether every cluster of a leaf has its finer group resident: none waits for one, the leaf may
 *  be dropped on its floor (\`floorWgsl.ts\`). */
fn leafClosed(first:u32,count:u32)->bool{return bitRange(residentWords(),first,count,true);}
`,
)
