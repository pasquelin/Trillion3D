import type { CubeCaptureField } from '../contracts/cubeCaptureOptions.ts'

/** What the cube capture settings mean (`../contracts/cubeCaptureOptions.ts`). */
export const CUBE_CAPTURE_MEANINGS: Readonly<Record<CubeCaptureField, string>> = {
  cubeCaptures:
    'Whether the cube captures of the scene light the surfaces (true, the default): each captures the scene from its place into a cube, read by the rough reflections that neither the screen nor the scene answer, under the sky light. False makes and reads none.',
  cubeCaptureResolution:
    "The side in texels of every capture's cube, 128 by default, from 16 to 1024; the power of two at or below it is taken. A capture is made again when it changes.",
  cubeCaptureSupersample:
    "How many times the cube's side the scene is drawn at for each face before it is reduced (1 by default, from 1 to 8).",
  cubeCaptureNearPlane:
    'The nearest distance, in metres, the scene is drawn from the capture (0.05 by default).',
  cubeCaptureLightPatterns:
    "Whether the lights' functions show in the captures (false, the default).",
  cubeCaptureDiffuse:
    "Whether the four smallest mips of a capture's cube hold its diffuse light and the surfaces take their diffuse light from the captures where they reach, in place of the sky light's (false, the default).",
  cubeCaptureDiffuseReference:
    'With cubeCaptureDiffuse, whether the diffuse light is the exhaustive convolution of the cube (true, the default) or is evaluated from nine harmonics summed from the cube.',
}
