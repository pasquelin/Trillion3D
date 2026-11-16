import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { wordsOf } from '../../gpu/core/wordViews.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import type { RecordLayout } from '../../gpu/core/recordLayout.ts'
import { createRecordTexture, type RecordTexture } from '../../gpu/core/recordTexture.ts'
import { recordTextureWgsl } from '../../gpu/core/recordTextureWgsl.ts'
import { WATER_GROUP } from './waterLayout.ts'

/**
 * THE WATER'S EXCLUSION VOLUMES, as the water's fragments read them: where a volume of the world (`WaterExclusionVolume`) excludes a
 * body, the body's surface is not drawn inside the box. The table is a texture of words in the water's group, read by load, present only
 * in the variant of the water programs compiled for a world that holds a volume (the default programs hold none of it):
 * - a head of `HEAD` words: the count of volumes, then where the body ranks begin;
 * - one record of `VOLUME_WORDS` words a volume: the three rows of the matrix that takes a world point into the box's unit cube (four
 *   floats each, the translation last), the volume's `mode` (0 `allExceptListed`, 1 `onlyListed`), then the first of its body ranks
 *   and how many;
 * - the body ranks, each volume's run after the previous one's.
 * Its words lie four a texel, as the engine lays a record table (`WATER_EXCLUSION_TEXELS`): the head is a texel, a volume's record four
 * — a row of its matrix one load —, so a stage that reads it spends a sampled texture of its sixteen and none of the eight storage
 * buffers WebGPU guarantees a stage, which the blend group's fragment stage holds already (`blendLayoutEntries`).
 * Nothing caps it: the table holds every volume and rank the world has, and grows (`WaterExclusionTable.words`, `sendTable`) to what it holds.
 * A body is the rank of an item of the water pass (its place in the blend's items: the vertex stage knows it, `waterBodyLane.ts`);
 * a volume lists the ranks of every item of the meshes it names (`bodies`). A fragment is cut when its world point lies in the box
 * (faces included) and `excludes` says so: the rank listed for `onlyListed`, not listed for `allExceptListed`.
 */
export const WATER_EXCLUSION_BINDING = 10

/** @internal Read by waterExclusionTable.test.ts. The table's texture as the engine lays a record table (`../../gpu/core/recordLayout.ts`):
 *  a texel of four words a record, 256 a row, 8192 rows a layer. */
export const WATER_EXCLUSION_TEXELS: RecordLayout = {
  label: 'Trillion3D water exclusion volumes',
  format: 'rgba32uint',
  fields: { Texel: 1 },
  rowShift: 8,
  layerShift: 13,
}
const TEXEL_WORDS = 4

/** The table's entry in a layout: the texture of its words, read by load in the fragment stage. */
export const waterExclusionEntry = (): GPUBindGroupLayoutEntry => ({
  binding: WATER_EXCLUSION_BINDING,
  visibility: GPUShaderStage.FRAGMENT,
  texture: { sampleType: 'uint', viewDimension: '2d-array' },
})

/** The layout of a group that holds the table alone (`waterTableGroup`): the passes before the water that draw its surface cut it too
 *  (`frontStage.ts`), at the water group's place. */
export const waterTableLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D water exclusion volumes',
    entries: [waterExclusionEntry()],
  }),
)

const HEAD = 4,
  VOLUME_WORDS = 16

/** The modes as the table carries them. */
const MODE = { allExceptListed: 0, onlyListed: 1 } as const

/** The table's declaration (`waterExclusionsTexel(t, 0)`, texel `t`) and the test `waterExcluded(P, body)`: whether the world point `P`
 *  of the item of rank `body` lies in a volume that excludes it. */
export const WATER_EXCLUSION_WGSL = wgslBlock(
  'WATER_EXCLUSION_WGSL',
  [
    recordTextureWgsl(WATER_EXCLUSION_TEXELS, {
      name: 'waterExclusions',
      group: WATER_GROUP,
      binding: WATER_EXCLUSION_BINDING,
      access: 'read',
    }),
  ],
  `fn waterExclusionRow(at:u32,p:vec4f)->f32{return dot(bitcast<vec4f>(waterExclusionsTexel(at,0u)),p);}
fn waterExcluded(P:vec3f,body:u32)->bool{
 let head=waterExclusionsTexel(0u,0u);
 let p=vec4f(P,1.0);
 for(var v=0u;v<head.x;v++){
  let at=${HEAD / TEXEL_WORDS}u+v*${VOLUME_WORDS / TEXEL_WORDS}u;
  let local=vec3f(waterExclusionRow(at,p),waterExclusionRow(at+1u,p),waterExclusionRow(at+2u,p));
  if(any(abs(local)>vec3f(0.5))){continue;}
  let run=waterExclusionsTexel(at+3u,0u);
  var listed=false;
  let first=head.y+run.y;
  let last=first+run.z;
  for(var k=first;k<last;k++){
   if(waterExclusionsTexel(k>>2u,0u)[k&3u]==body){listed=true;break;}
  }
  if(listed==(run.x==${MODE.onlyListed}u)){return true;}
 }
 return false;
}
`,
)

/** The words the table starts with: it grows from there to what the world holds. */
const FIRST_WORDS = HEAD + 4 * VOLUME_WORDS

/** The table: its words (those up to `length` are the table, laid in whole texels), sent to the GPU by `sendTable` when `pack` has rewritten them. */
export class WaterExclusionTable {
  private floats = new Float32Array(FIRST_WORDS)
  words: Uint32Array<ArrayBuffer> = wordsOf(this.floats)
  /** The words of `words` the table fills. */
  length = HEAD
  /** How many times `pack` rewrote the words: what a pass that draws from the volumes keeps to know they moved. */
  revision = 0
  private readonly inverse = new Matrix4()
  /** The volumes kept (a flat box is not), their inverses (twelve numbers each: the three rows) and the rank lists of their bodies. */
  private readonly kept: WaterExclusionVolume[] = []
  private inverses = new Float64Array(12 * 4)
  private readonly runs: (readonly number[])[] = []
  /** What the words were packed from, for every volume asked: its world matrix, its mode, its bodies; and the ranks' epoch. */
  private readonly seen: WaterExclusionVolume[] = []
  private poses = new Float64Array(16 * 4)
  private readonly modes: number[] = []
  private readonly listed: Object3D[][] = []
  private epoch = -1

  /** Whether `volumes` are those the words were packed from, with the same poses, modes and bodies, over the same ranks. */
  private unchanged(volumes: ReadonlySet<WaterExclusionVolume>, epoch: number) {
    const { seen, poses, modes, listed } = this
    if (epoch !== this.epoch || volumes.size !== seen.length) return false
    let v = 0
    for (const volume of volumes) {
      resolveCameraWorld(volume)
      if (volume !== seen[v] || MODE[volume.mode] !== modes[v]) return false
      const e = volume.matrixWorld.elements,
        bodies = volume.bodies,
        was = listed[v]
      for (let i = 0; i < 16; i++) if (e[i] !== poses[v * 16 + i]) return false
      if (bodies.length !== was.length) return false
      for (let k = 0; k < was.length; k++) if (bodies[k] !== was[k]) return false
      v++
    }
    return true
  }

  /** Notes what the volume at rank `v` is packed from. */
  private note(v: number, volume: WaterExclusionVolume) {
    this.seen[v] = volume
    this.poses.set(volume.matrixWorld.elements, v * 16)
    this.modes[v] = MODE[volume.mode]
    this.listed[v] = volume.bodies.slice()
  }

  /** The three rows of the inverse matrix `e` as volume `v`'s, the list grown to hold them. */
  private keepInverse(v: number, e: ArrayLike<number>) {
    this.inverses = resized(this.inverses, 12 * (v + 1))
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < 4; column++)
        this.inverses[v * 12 + row * 4 + column] = e[column * 4 + row]
  }

  /**
   * Fills `words` from `volumes`: each one's inverse world matrix, mode and the ranks `ranksOf` gives for the meshes in its `bodies` (asked
   * once a body). A volume whose box is flat (a scale of zero) holds nothing and is left out. The words are rewritten only when a volume
   * moved, changed its mode or its bodies, or `epoch` (what the ranks were taken from) is another: the rest of an image allocates nothing
   * once the table has grown to its size. Returns whether it rewrote them.
   */
  pack(
    volumes: ReadonlySet<WaterExclusionVolume>,
    ranksOf: (body: Object3D) => readonly number[],
    epoch: number,
  ) {
    if (this.unchanged(volumes, epoch)) return false
    const { kept, inverse, runs } = this
    kept.length = runs.length = this.seen.length = 0
    if (volumes.size * 16 > this.poses.length) this.poses = new Float64Array(volumes.size * 32)
    let ranks = 0,
      seen = 0
    for (const volume of volumes) {
      resolveCameraWorld(volume)
      this.note(seen++, volume)
      inverse.copy(volume.matrixWorld)
      // A flat box has no inverse (it would be the zero matrix, which holds every point).
      if (inverse.determinant() === 0) continue
      inverse.invert()
      this.keepInverse(kept.length, inverse.elements)
      kept.push(volume)
      for (const body of volume.bodies) {
        const list = ranksOf(body)
        runs.push(list)
        ranks += list.length
      }
    }
    const bodiesAt = HEAD + kept.length * VOLUME_WORDS,
      length = bodiesAt + ranks,
      // The words of the texels the table fills: its last texel's whole, zero past the table.
      filled = ceilDiv(length, TEXEL_WORDS) * TEXEL_WORDS
    if (filled > this.words.length) {
      this.floats = new Float32Array(Math.max(filled, this.words.length * 2))
      this.words = wordsOf(this.floats)
    }
    const { words, floats } = this
    words.fill(0, 0, filled)
    this.length = length
    words[0] = kept.length
    words[1] = bodiesAt
    let bodies = 0,
      run = 0
    for (let v = 0; v < kept.length; v++) {
      const volume = kept[v],
        at = HEAD + v * VOLUME_WORDS
      for (let i = 0; i < 12; i++) floats[at + i] = this.inverses[v * 12 + i]
      words[at + 12] = MODE[volume.mode]
      words[at + 13] = bodies
      for (let k = 0; k < volume.bodies.length; k++)
        for (const rank of runs[run++]) words[bodiesAt + bodies++] = rank
      words[at + 14] = bodies - words[at + 13]
    }
    this.epoch = epoch
    this.revision++
    return true
  }
}

/** What the GPU holds of a table: its record texture, and the words sent to it — zero where none was, as WebGPU makes a texture. */
export type HeldTable = { readonly records: RecordTexture; sent: Uint32Array }

/** A session's table (`blendState.waterTable`, `waterSessionTable`): its words, what the GPU holds of them and the group of the table
 *  alone, made on its texture's view (again when the texture grows). Held for the session whatever the water draws: the front layer and
 *  the object shadows cut the water surfaces they draw by it, the water's shading and depth pass too. */
export interface WaterSessionTable {
  readonly table: WaterExclusionTable
  readonly held: HeldTable
  view?: GPUTextureView
  group?: GPUBindGroup
}

/** The texture of `table`'s words, made on `device` for the texels they fill, nothing sent yet (`sendTable`). It grows on the GPU by copy
 *  (`RecordTexture.hold`). */
export function heldTable(device: GPUDevice, table: WaterExclusionTable): HeldTable {
  const records = createRecordTexture(
    device,
    WATER_EXCLUSION_TEXELS,
    ceilDiv(table.length, TEXEL_WORDS),
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
  )
  return { records, sent: new Uint32Array(records.capacity * TEXEL_WORDS) }
}

/**
 * Sends `table`'s words up to `held`'s texture where they differ from those it holds: the texture grown first where it holds fewer texels
 * than the table fills (what it held copied on the GPU, `RecordTexture.hold`: a new view, which the groups follow), then one run of texels
 * from the first that differs to the last — a volume that moved sends its own texels, the rest of the table nothing. A growth the device
 * refuses sends nothing: the texture keeps the table it held.
 */
export function sendTable(held: HeldTable, table: WaterExclusionTable) {
  const { words, length } = table,
    { records } = held
  if (!records.hold(ceilDiv(length, TEXEL_WORDS))) return
  const sent = (held.sent = resized(held.sent, records.capacity * TEXEL_WORDS))
  let first = 0,
    last = length - 1
  while (first < length && words[first] === sent[first]) first++
  if (first === length) return
  while (words[last] === sent[last]) last--
  const from = Math.floor(first / TEXEL_WORDS),
    end = ceilDiv(last + 1, TEXEL_WORDS)
  sent.set(words.subarray(from * TEXEL_WORDS, end * TEXEL_WORDS), from * TEXEL_WORDS)
  const bytes = words.byteOffset + from * TEXEL_WORDS * 4
  records.writeTexels('Texel', from, end - from, words.buffer, bytes)
}
