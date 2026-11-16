/**
 * COLOUR BOUNCE OF SUNLIT PANELS (#1598), a chart of the colour bounce (`bounceChart.ts`): a red
 * and a green panel in the sun, 1.5 m before a white wall whose front faces away from it, the red
 * still, the green sliding to and fro along the wall, the eye at the end of the gap
 * (`panelSituation`). Its ghost proof walks it
 * (`tests/gpu/ghost/colour-bounce-sunlit-panel.gpu.ts`).
 *
 * The tint each receiver should show, by the hand estimate (`bounceChart.ts`): the sun of 3 at 55°
 * behind the wall, a panel's face toward the wall takes 1.6 and fills ~33 % of the wall's view
 * across the 1.5 m gap. Opposite the red panel 0.69 × 1.6 × 0.33 ≈ 0.36 over ~0.7 of the wall's own
 * sky and ground light, +50 % red; opposite the green one ≈ 0.28, +40 % green; each fading to none
 * within a metre past the panel's end.
 */
import { bounceChart } from './bounceChart.ts'
import { panelSituation } from './bounceSituations.ts'
import { PANEL_WALK } from './bounceWalks.ts'

export const colourBounceSunlitPanel = bounceChart({
  id: 'colour-bounce-sunlit-panel',
  title: 'Colour bounce: panels in the sun before a white wall',
  shows:
    'In the sun, a red panel stands still and a green one slides to and fro before a white wall whose face is in shade. Indirect light off takes the tints away.',
  right:
    'The wall turns red opposite the red panel, steady. Opposite the green one it turns green, following it as a rough shape of it, never coming and going, and no green stays where it was.',
  owed: 'the lead of #1598: the tint of the white wall opposite each panel against the engine’s reference render',
  situation: panelSituation,
  walk: PANEL_WALK,
})
