/**
 * MIRROR REFLECTION (#1598): a glowing blue block over a mirror floor (`reflection.ts` says what the
 * reflections keep, what drops it and what is kept out of the world). A mirror's history is held to
 * the 3 × 3's least and most and, settled, grows to eight times the setting's images: the trail it
 * could keep is the sharpest and the longest.
 */
import { reflectionChart } from './reflection.ts'

export const mirrorReflection = reflectionChart({
  id: 'mirror-reflection',
  title: 'Mirror reflection: a blue block over a mirror',
  shows:
    'A glowing blue block slides and stops over a mirror floor, or the camera slides past a pillar. The block casts no shadow and lights nothing, and the image keeps no memory of its own, so only the reflection can trail.',
  right:
    'Once all stops, the mirror shows the block where it is and nothing where it passed. While it moves, its reflection follows it with no blue streak behind.',
  roughness: 0,
  blur: 0,
})
