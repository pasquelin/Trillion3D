//! Texture layouts that carry no usable area: a chart collapsed to a line, a chart collapsed to a
//! point, and no texture at all. The DAG owes them the same coarsening as a well-laid atlas.
use super::shapes::{plain_sheet, NX, NY};
use super::uv::mapped_sheet;
use super::*;

/// A band of columns mapped to a single `u`: its triangles have no area in texture space.
fn zero_area_uv_triangles(seed: u64) -> Case {
    let mut rng = seeded(seed);
    let (from, width) = (rng.between(8, 40), rng.between(2, 8));
    mapped_sheet("uv-zero-area-triangles", &mut rng, |x, y| {
        let mapped = if x < from {
            x
        } else if x < from + width {
            from
        } else {
            x - width
        };
        [mapped as f32 / NX as f32, y as f32 / NY as f32]
    })
}

/// Every vertex mapped to the same texel.
fn all_uvs_at_one_point(seed: u64) -> Case {
    let mut rng = seeded(seed);
    let point = [rng.unit(), rng.unit()];
    mapped_sheet("uv-all-at-one-point", &mut rng, |_, _| point)
}

/// No texture coordinates at all.
fn no_uvs(seed: u64) -> Case {
    plain_sheet(seed, "uv-none", NX, NY)
}

pub(super) fn cases() -> Vec<(Generator, Expect)> {
    vec![
        (zero_area_uv_triangles, Expect::ONE_ROOT),
        (all_uvs_at_one_point, Expect::ONE_ROOT),
        (no_uvs, Expect::ONE_ROOT),
    ]
}
