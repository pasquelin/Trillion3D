// The tables and the roots the contracts' tests read, as the compiler writes them.
import { RUNGS } from './tablePartition.ts'

export const hasCode =
  (code: string, text = '') =>
  (error: unknown) =>
    (error as { code?: string }).code === code && (error as Error).message.includes(text)

/** Tables at the versions this runtime reads, every table empty. */
export const tables = () => ({
  version: 12,
  nodeTableVersion: 7,
  materialTableVersion: 6,
  geometryTableVersion: 1,
  scene: { name: null, nodes: [] },
  nodes: [],
  meshPages: [],
  cameras: [],
  skins: [],
  animations: [],
  materials: [],
  textures: [],
  hlodMaterials: [],
  document: { buffer: 'source.bin', views: [], accessors: [], meshes: [], images: [] },
  partition: null,
  ragdoll: null,
})

/** A slot naming the page whose digest ends in `digest`, boxed by `box`, as the compiler writes it. */
export function slot(digest: string, box: number[]) {
  const bits = new DataView(new ArrayBuffer(8))
  const hex = (value: number) => (bits.setFloat64(0, value), bits.getBigUint64(0).toString(16))
  return `${digest.padStart(64, '0')}00000001${box.map((v) => hex(v).padStart(16, '0')).join('')}`
}
export const EMPTY = '0'.repeat(168)
/** A mesh entry of the root: its rank and total, then its rows at each rung. */
export const mesh = (rank: number, total: number, rows: (rung: number) => number) =>
  [rank, total, ...Array.from({ length: RUNGS }, (_, rung) => rows(rung))]
    .map((value) => value.toString(16).padStart(8, '0'))
    .join('')
/** The first rung's side, 16 m, as the bits of its `f64`. */
export const CUBE = '4030000000000000'
/** The grids, the main one then two HLOD ones: cell sides of 128, 256 and 512 m and loading ranges
 *  of 256, 512 and 1024 m, as the bits of their `f64`s, every priority 0, HLOD levels 0, 0 and 1,
 *  none blocking; over no HLOD 0 cell. */
export const HLOD = {
  grids: [
    '4060000000000000' + '4070000000000000' + '00000000' + '00000000' + '00000000',
    '4070000000000000' + '4080000000000000' + '00000000' + '00000000' + '00000000',
    '4080000000000000' + '4090000000000000' + '00000000' + '00000001' + '00000000',
  ],
  coarser: [null, null, null],
  cells: '00000000',
}
export const cells = (...ranks: number[]) =>
  ranks.map((at) => ({
    ...{ url: `${at}`, parents: [], meshes: [[at, 1]], grid: [0, at, 0] },
    ...{ bounds: [at, 0, 0, at + 1, 1, 1], hlod: [0, [0, 0, 0, 1, 1, 1], 1, 0] },
  }))

/** The box around what the cells hold, as the root writes it: six zeros. */
export const CONTENT = '0'.repeat(96)
