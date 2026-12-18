// #1521: a group of meshes the session composes on the GPU under its parent, the parent turned,
// moved or scaled while it runs, draws the image of a world opened with the parent already there,
// within the bounds of the noise its feedback leaves (`assertApart`) — on the same session, never
// opened again.
import { appendCases } from '../world/appendCases.ts'

appendCases(
  '../placement/composedParentPage.ts',
  'composedParent',
  [
    ['turned and moved', 'runTurn'],
    ['scaled, uniformly', 'runScale'],
    ['scaled unevenly and turned', 'runShear'],
    ['moved behind a wall', 'runBehind'],
    ['scaled under a light that casts', 'runShadows'],
    ['moved from far outside the sun’s clipmap into it, no shadow pair dropped', 'runSunFar'],
  ],
  {
    title: (name) => `a rig of composed meshes ${name} draws as a world opened there`,
    moved: 'the rig moved',
  },
)
