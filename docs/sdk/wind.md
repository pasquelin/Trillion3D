# Wind

`world.wind` holds the world's wind, each setting an option of `createWorld` too: the one wind of
the world, for whatever the wind moves to read — a terrain's grass blades bend under it
([Terrain](terrain.md#grass)). The quality levels write none of its settings.

- `windDirection` (`0`, `0` to `360`): degrees on the ground the wind blows toward, from the world's
  +X axis turning toward +Z. `0` blows along +X, `90` along +Z.
- `windSpeed` (`3`, at least `0`): metres per second between gusts. `0` is still air.
- `windGustStrength` (`0.5`, `0` to `1`): how much a gust adds to the speed at its height. `1`
  doubles it, `0` gives no gust.
- `windGustFrequency` (`0.2`, `0` to `10`): gusts a second on average. `0` gives none; a gust under
  way when it is set ends as it began.
- `windScale` (`30`, above `0`): metres across the wind's swirls, the patches of stronger and weaker
  air that drift over the ground.

```js
const world = createWorld('view', { windSpeed: 6, windDirection: 45 })
world.wind = { windGustStrength: 1, windGustFrequency: 0.5 } // strong gusts, one every two seconds
world.wind = { windSpeed: 0 } // still air
world.wind = { windSpeed: null } // back to the default, 3 m/s
```

## Gusts

The gusts are drawn from a fixed seed and advance by the world's seconds, never by the images: a
world gets the same gusts on every run, however its images cut the clock. Each gust waits a
calm drawn at random, then rises, holds and falls over a length drawn between 0.4 and 0.8 of the
mean period, `1 / windGustFrequency`. Its rise and its fall are smooth steps, so the wind never
jumps. Its height is drawn between half and all of `windGustStrength`. A change of frequency acts
from the next image: the gust still to come is drawn again from then, one under way ends as it
began. A step of the clock of more than ten minutes past the last gust skips the gusts between:
the next is drawn from the step's end, and only there may two runs part.

## Swirls

Over the ground the speed varies by up to half above and below its mean, by a smooth value noise
whose cells are `windScale` metres across. The noise drifts along the wind at its speed. A change of
speed or direction moves the swirls on from where they stand.

## Time

The wind advances by the world's clock (`world.clock`), never by the frames: its state at a time is
the same whatever frame rate reached it. A paused world's wind stands still, and a slowed world's
wind slows with it. The state at the image before is kept beside the current one, so what the wind
moves can find where it stood at the image before.

## Costs

The gusts and the drift are a few operations on the CPU per frame, with no allocation. A shader
reads 64 bytes: the state now and the state before.
