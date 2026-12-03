//! Whether a surfel is seen from outside the mesh: rays cast over the hemisphere around its normal,
//! the share that escapes its visibility, and a surfel inside geometry — most rays hit, many of them
//! back faces — is dropped. Whether it is dropped takes fewer rays than its visibility, which only
//! the surfels of the try kept need (`build.rs`): the rays go on from where they stopped.
use super::surfels::{Cast, Sample};
use trillion3d_math::vector::vecn::{dot, scale};

/// How far a ray starts off the surface it leaves, centimetres.
const SURFACE_RAY_BIAS: f64 = 0.1;
/// A surfel is inside geometry when more than this share of its rays hit...
const INSIDE_HIT_SHARE: f32 = 0.8;
/// ... and more than this share of them hit a back face.
const INSIDE_BACK_SHARE: f32 = 0.2;
type Vec3 = [f64; 3];

/// Below this, the normal's `z` is too near `-1` for the frame's formula, which divides by `1 + z`.
const FRAME_LIMIT: f32 = -0.999_999_9;

/// The two tangents of the unit `normal`, built without normalising (Frisvad, 2012).
fn frame(normal: [f32; 3]) -> ([f32; 3], [f32; 3]) {
    if normal[2] < FRAME_LIMIT {
        return ([0.0, -1.0, 0.0], [-1.0, 0.0, 0.0]);
    }
    let a = 1.0 / (1.0 + normal[2]);
    let b = -normal[0] * normal[1] * a;
    (
        [1.0 - normal[0] * normal[0] * a, b, -normal[0]],
        [b, 1.0 - normal[1] * normal[1] * a, -normal[1]],
    )
}

/// What a surfel's rays over the hemisphere around its normal met so far: how many were cast, how
/// many hit, how many of those hit a back face and how many left the mesh.
#[derive(Clone, Copy, Default)]
pub(super) struct Rays {
    cast: usize,
    hits: u32,
    backs: u32,
    open: u32,
}

/// Whether these counts over `total` rays put a surfel inside geometry.
fn inside(hits: u32, backs: u32, total: f32) -> bool {
    hits as f32 > INSIDE_HIT_SHARE * total && backs as f32 > INSIDE_BACK_SHARE * total
}

/// Ray `index` of a surfel, which leave the samples `span` one after the other, round and round:
/// its direction, and the line it runs along.
fn ray_line(cast: &Cast<'_>, span: &[Sample], index: usize) -> (Vec3, (Vec3, Vec3)) {
    let (ray, sample) = (&cast.rays[index], &span[index % span.len()]);
    let normal = sample.normal.map(|c| c as f32);
    let (tangent, bitangent) = frame(normal);
    let direction = [0, 1, 2].map(|k| {
        f64::from(
            ray[0] as f32 * tangent[k] + ray[1] as f32 * bitangent[k] + ray[2] as f32 * normal[k],
        )
    });
    let line = (sample.position, scale(direction, cast.volume.reach));
    (direction, line)
}

/// Whether a surfel is valid, outside geometry: its rays cast until the rest cannot change whether
/// it is inside, and what they met for `visibility` to go on from; none for a surfel inside. What a
/// ray meets does not depend on those before it, so the rays may go on later from where they
/// stopped.
pub(super) fn validity(cast: &Cast<'_>, span: &[Sample]) -> Option<Rays> {
    let total = cast.rays.len() as f32;
    let near = SURFACE_RAY_BIAS / cast.volume.reach;
    let mut rays = Rays::default();
    while rays.cast < cast.rays.len() {
        let left = (cast.rays.len() - rays.cast) as u32;
        let (hits, backs) = (rays.hits, rays.backs);
        if inside(hits, backs, total) || !inside(hits + left, backs + left, total) {
            break;
        }
        let (direction, line) = ray_line(cast, span, rays.cast);
        match cast.scene.hit(line, (near, None)) {
            Some(hit) => {
                rays.hits += 1;
                if dot(direction, hit.normal) > 0.0 && !hit.two_sided {
                    rays.backs += 1;
                }
            }
            None => rays.open += 1,
        }
        rays.cast += 1;
    }
    (!inside(rays.hits, rays.backs, total)).then_some(rays)
}

/// The share of the rays over the hemisphere around a surfel's normal that leave the mesh, the
/// rays `validity` left going on to the last: past the verdict a ray only has to say whether it
/// leaves, and the first triangle met tells.
pub(super) fn visibility(cast: &Cast<'_>, span: &[Sample], rays: Rays) -> f32 {
    let near = SURFACE_RAY_BIAS / cast.volume.reach;
    let left = (rays.cast..cast.rays.len())
        .filter(|&index| !cast.scene.met(ray_line(cast, span, index).1, near))
        .count();
    (rays.open + left as u32) as f32 / cast.rays.len() as f32
}

#[cfg(test)]
mod tests {
    use super::super::surfels::{column, order, span};
    use super::super::volume::Volume;
    use super::*;
    use crate::distance_field::{hemisphere, Scene};

    /// Every ray to the last, as the verdict and the share were taken before a surfel's rays could
    /// stop: its share open and whether it is valid.
    fn all_rays(cast: &Cast<'_>, span: &[Sample]) -> (f32, bool) {
        let near = SURFACE_RAY_BIAS / cast.volume.reach;
        let (mut hits, mut backs, mut open) = (0u32, 0u32, 0u32);
        for index in 0..cast.rays.len() {
            let (direction, line) = ray_line(cast, span, index);
            match cast.scene.hit(line, (near, None)) {
                Some(hit) => {
                    hits += 1;
                    if dot(direction, hit.normal) > 0.0 && !hit.two_sided {
                        backs += 1;
                    }
                }
                None => open += 1,
            }
        }
        let total = cast.rays.len() as f32;
        (open as f32 / total, !inside(hits, backs, total))
    }

    /// The twelve triangles of a box about the origin, half side `half`, wound outwards.
    fn cube(half: f32) -> Vec<f32> {
        let corner = |i: usize| [0, 1, 2].map(|k| if i >> k & 1 == 1 { half } else { -half });
        (crate::distance_field::BOX_FACES.iter())
            .flat_map(|&[a, b, c, d]| [a, b, c, a, c, d])
            .flat_map(corner)
            .collect()
    }

    // Behaviour: a surfel's rays stopped once its verdict is settled, then gone on with, give
    // its verdict and its share of open rays to the bit, on surfels of a closed shell seen from
    // outside and inside and of a shell in a shell, one- and two-sided, and on a run of one sample.
    #[test]
    fn rays_stopped_and_gone_on_with_are_all_the_rays() {
        let rays = hemisphere(32);
        let (mut valid, mut dropped) = (0, 0);
        for (soup, two_sided) in [
            (cube(0.5), false),
            ([cube(0.5), cube(0.25)].concat(), false),
            ([cube(0.5), cube(0.25), cube(0.1)].concat(), true),
        ] {
            let count = soup.len() / 9;
            let kept: Vec<usize> = (0..count).collect();
            let scene = Scene::of_triangles(&soup, vec![two_sided; count], &kept, two_sided)
                .expect("triangles");
            let volume = Volume::of((scene.low, scene.high), 8);
            let cast = Cast {
                scene: &scene,
                volume: &volume,
                rays: &rays,
                normal_threshold: 0.25,
            };
            for basis in &volume.bases {
                for (x, y) in
                    (0..basis.size[0]).flat_map(|x| (0..basis.size[1]).map(move |y| (x, y)))
                {
                    let mut samples = column(&cast, basis, (x, y));
                    samples.sort_by(order);
                    for cell in samples.chunk_by(|a, b| a.cell_z == b.cell_z) {
                        for from in 0..cell.len() {
                            let run = &cell[from..from + span(&cell[from..])];
                            let (open, whole_valid) = all_rays(&cast, run);
                            let settled = validity(&cast, run);
                            assert_eq!(settled.is_some(), whole_valid);
                            match settled {
                                Some(left) => {
                                    assert_eq!(
                                        visibility(&cast, run, left).to_bits(),
                                        open.to_bits()
                                    );
                                    valid += 1;
                                }
                                None => dropped += 1,
                            }
                        }
                    }
                }
            }
        }
        assert!(valid > 100 && dropped > 100, "{valid}, {dropped}");
    }
}
