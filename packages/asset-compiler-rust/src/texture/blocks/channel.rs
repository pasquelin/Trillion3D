//! Fitting of one channel of a 4 × 4 block to a segment of its own: what the
//! two-channel writers — BC5, the ASTC luminance-alpha block — do for X and
//! for Y, each on its ladder. The segment is the channel's extremes, the
//! endpoints are re-solved by `fit::solve` for the assigned rungs, in one
//! dimension, then clamped to a byte: no covariance, no axis, since a
//! channel's axis is the channel.
use super::fit::{nearest_rung, solve, Texels};
use trillion3d_math::scalar::remap;

/// Endpoints of `channel` on `ladder`, as bytes, and the rung of every texel on
/// what those bytes decode to. The same rungs solve to the same endpoints, whichever the round: a
/// round that assigns what the last one did ends the rounds.
pub fn fit_channel(texels: &Texels, channel: usize, ladder: &[f32]) -> (u8, u8, [u8; 16]) {
    fit_rounds(texels, channel, ladder, true)
}

/// `fit_channel`, the rounds ended by one that repeats the last only where `repeats_end` says.
fn fit_rounds(
    texels: &Texels,
    channel: usize,
    ladder: &[f32],
    repeats_end: bool,
) -> (u8, u8, [u8; 16]) {
    let values: [f32; 16] = texels.map(|t| t[channel]);
    let (mut e0, mut e1) = (
        values.iter().copied().fold(f32::INFINITY, f32::min),
        values.iter().copied().fold(f32::NEG_INFINITY, f32::max),
    );
    let assign = |e0: f32, e1: f32| -> [u8; 16] {
        if (e1 - e0).abs() < 1e-6 {
            return [0; 16];
        }
        values.map(|v| nearest_rung(ladder, remap(v, e0, e1)))
    };
    let columns = values.map(|v| [v]);
    let mut last = None;
    for _ in 0..3 {
        let rung = assign(e0, e1);
        if repeats_end && last == Some(rung) {
            break;
        }
        last = Some(rung);
        let ([s0], [s1]) = solve(&columns, ladder, &rung, [e0], [e1]);
        (e0, e1) = (s0.clamp(0.0, 255.0), s1.clamp(0.0, 255.0));
    }
    let (b0, b1) = (e0.round() as u8, e1.round() as u8);
    (b0, b1, assign(f32::from(b0), f32::from(b1)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::random::Xorshift;

    // Behaviour: ending the rounds when one assigns what the last did leaves the block as every
    // round gives it: flat blocks, one texel apart, two values, ramps and noise, on both ladders.
    #[test]
    fn a_round_that_repeats_ends_the_rounds_on_the_same_block() {
        let eight: [f32; 8] = std::array::from_fn(|r| r as f32 / 7.0);
        let five: [f32; 5] = std::array::from_fn(|r| r as f32 / 4.0);
        let mut rng = Xorshift::new(0xc4a1);
        for case in 0..200_000 {
            let (low, high) = (rng.below(256) as f32, rng.below(256) as f32);
            let mut texels = [[0.0; 4]; 16];
            for (at, texel) in texels.iter_mut().enumerate() {
                let t = at as f32 / 15.0;
                let noise = rng.below(9) as f32 - 4.0;
                let value = match case % 5 {
                    0 => low,
                    1 => [low, high][usize::from(at == case % 16)],
                    2 => [low, high][rng.below(2)],
                    3 => (low + (high - low) * t + noise).round().clamp(0.0, 255.0),
                    _ => rng.below(256) as f32,
                };
                *texel = [value, 255.0 - value, 0.0, 255.0];
            }
            for channel in [0, 1] {
                assert_eq!(
                    fit_channel(&texels, channel, &eight),
                    fit_rounds(&texels, channel, &eight, false)
                );
                assert_eq!(
                    fit_channel(&texels, channel, &five),
                    fit_rounds(&texels, channel, &five, false)
                );
            }
        }
    }
}
