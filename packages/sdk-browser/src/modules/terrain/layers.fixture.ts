// The layers the terrain's layer tests paint with (`layers.test.ts` and its sibling): two physical
// materials, five layers among them, the options of a terrain wearing them.
import '../../materials/graph/compilerHeld.fixture.ts'
import { type TerrainLayer } from './layers.ts'

export const grass = { name: 'grass', friction: 0.9 }
const rock = { name: 'rock', friction: 0.6, restitution: 0.1 }
export const layers: TerrainLayer[] = [
  { name: 'grass', physicalMaterial: grass },
  { name: 'rock', physicalMaterial: rock, minimumWeight: 0.5, blend: 'height' as const },
  { name: 'sand' },
  { name: 'snow', blend: 'alpha' as const },
  { name: 'mud' },
]
export const options = { components: [2, 2] as [number, number], grain: 16 as const, layers }
