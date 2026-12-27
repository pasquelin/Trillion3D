// The HLOD the `world-hlod` law's scenes are compiled with: layers sized to their world, never the
// defaults, whose top loads within 4 096 m, the whole of the law's widest world. Each level's cells
// and range double the last's, from a main grid of 4 m cells loaded within 8 m: the objects
// themselves to 16 m, then two merged levels to 32 m and 64 m, nothing past them but the ground.
// Every actor keeps its sources' materials: no image is baked.
import type { FullCompile } from '../../../scripts/native/native-compiler.ts'

const MERGED = { builder: 'merge', lodSelection: 'lowest', mergeMaterials: false } as const

export const LAW_HLOD = {
  partitionGrid: { cellSize: 4, loadingRange: 8 },
  hlod: {
    layers: [
      { name: 'hlod0', builder: 'instanced', parent: 'hlod1', cellSize: 8, loadingRange: 16 },
      { ...MERGED, name: 'hlod1', parent: 'hlod2', cellSize: 16, loadingRange: 32 },
      { ...MERGED, name: 'hlod2', cellSize: 32, loadingRange: 64 },
    ],
    default: 'hlod0',
  },
} satisfies Partial<FullCompile>
