import { MARKS_RULES, type MarksField } from '../contracts/marksOptions.ts'
import { ruleProperties } from './settingProperties.ts'

/** What each setting of the tyre marks means (`../contracts/marksOptions.ts`). */
const MARKS_MEANINGS: Readonly<Record<MarksField, string>> = {
  marksCapacity:
    "Nodes the tyre marks hold at most, every vehicle's together: past it the oldest are written over, faded out over the last sixteenth of the ring first. A new value clears the marks.",
  marksLifetime: "Seconds of the world's clock a mark's node is drawn for: none past it.",
  marksFadeTime:
    'Seconds before the end of its lifetime over which a node fades out; 0 cuts it off at once.',
  marksRubberColor:
    "Linear reflectance of the rubber a mark leaves, grey: what the ground's base colour is pulled toward.",
  marksRubberRoughness:
    "Roughness of the rubber a mark leaves: what the ground's roughness is pulled toward, its metalness toward 0.",
  marksMaxOpacity:
    'The most a mark covers the ground with: a tyre sliding at its fullest on its rest load, on a ground that keeps all its rubber, lays this much.',
  marksThickness:
    "Metres a surface may stand above or below a strip's plane and still take its mark: a kerb within it is marked, a car's underbody above it is not.",
  marksMaxSurfaceAngle:
    "Radians a surface's normal may turn from the ground's and still take a mark: the tyre's tread and the sides of what stands on the road are left bare.",
  marksSegmentLength: 'Metres a strip goes between two nodes, at most, on a straight line.',
  marksTurnAngle:
    'Radians a strip may turn before it lays a node short of marksSegmentLength: a curve is drawn round.',
}

/** The schema of the tyre marks' settings, by their field. */
export const marksProperties = () => ruleProperties(MARKS_RULES, MARKS_MEANINGS)
