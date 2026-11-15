/**
 * ROUGH REFLECTION (#1598): a glowing blue block over brushed metal of roughness 0.3 (`reflection.ts`
 * says what the reflections keep, what drops it and what is kept out of the world). A rough lobe's
 * history is held to the neighbourhood's centre ± its extent, its rays noisy, its image blurred a
 * quarter metre round the block's: the trail it could keep is wide and soft.
 */
import { reflectionChart } from './reflection.ts'

export const roughReflection = reflectionChart({
  id: 'rough-reflection',
  title: 'Rough reflection: a blue block over brushed metal',
  shows:
    'A glowing blue block slides and stops over a rough metal floor that blurs its reflection, or the camera slides past a pillar. The block casts no shadow and lights nothing, and the image keeps no memory of its own, so only the reflection can trail.',
  right:
    'Once all stops, the metal shows the block’s blurred reflection where it is and none where it passed. While it moves, no blue smear is left behind it.',
  roughness: 0.3,
  blur: 0.25,
})
