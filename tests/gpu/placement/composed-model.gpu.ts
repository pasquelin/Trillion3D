// #1521: a compiled model the session composes on the GPU — its rows the model's world times each
// mesh's —, moved, scaled or turned while it runs, a bone of it bent, draws the image of a world
// opened with the model already there, within the bounds of the noise its feedback leaves
// (`assertApart`): the same session, never opened again.
import { appendCases } from '../world/appendCases.ts'

appendCases(
  '../placement/composedModelPage.ts',
  'composedModel',
  [
    ['a dense sphere moved, scaled and turned', 'runSphere'],
    ['a skinned tube moved with its knee bent', 'runSkinned'],
    ['a crowd cut in cells moved', 'runCells'],
  ],
  { title: (name) => `${name}: its image is a world opened there's`, moved: null },
)
