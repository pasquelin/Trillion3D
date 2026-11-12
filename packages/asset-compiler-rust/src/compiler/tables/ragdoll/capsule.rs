//! The capsule fitted to a part's vertices, in its bone's frame. Its axis: one its role fixes (a
//! limb along its bone, a trunk part across the body, `write.rs`); else the bone's, toward its
//! child, where the vertices' principal axis — the covariance's eigenvector of largest eigenvalue,
//! as Unreal orients a body (`ComputeCovarianceMatrix`, `ComputeEigenVector`) — lies within
//! `boneSnap` of it; else that principal axis (a head, a hand, a foot). The axis passes through
//! the middle of the vertices' section across it — of their extent along two directions across
//! it, each from the share `1 − axialPercentile` to `axialPercentile` —, never through their mean,
//! which a pad, a cuff or a sleeve on one side draws off the limb. Its radius: the share
//! `radiusPercentile` of the vertices' distances to that axis (99 %: the skin held but a stray
//! vertex in a hundred, as Unreal's box extent holds all of it), never under `minRadius`: a part
//! of vertices in a line or a point still has a body. Its centre along the axis: the middle of the
//! vertices' extent along it, from the share `1 − axialPercentile` to `axialPercentile`. Its
//! length: the half height that the `lengthPercentile` share of the vertices within the radius
//! needs to lie in the capsule — a vertex at distance `ρ` from the axis lies in it up to
//! `√(r² − ρ²)` past the cylinder's end —, so a tapered end or a rounded head ends where the skin
//! ends, a cap never reaching a part beyond the joint. A foot's capsule then rests on its sole
//! (`grounded`): moved along gravity until its lowest point is where the share `solePercentile` of
//! its vertices lies above, so a round section wider than the foot is deep never holds the body
//! above its soles, nor one shallower sinks it under them, however wide the radius.
use super::angles::cos;
use crate::compiler::args::RagdollSettings;
use trillion3d_math::vector::vec3::frame_around;
use trillion3d_math::vector::vecn::{add, dot, length, mean, scale, sub};

/// The sweeps of the Jacobi eigenvalue method, far more than three by three needs.
const SWEEPS: usize = 32;

/// The axis of a capsule with nothing to follow: its bone's own `+y`, which its written turn leaves
/// as it is.
pub(super) const UNTURNED: [f64; 3] = [0.0, 1.0, 0.0];

/// What sets a capsule's axis: a unit axis fixed, or the unit direction toward the bone's child,
/// when it has one, which the axis follows where the vertices lie that way.
#[derive(Clone, Copy, Debug)]
pub(super) enum Lead {
    Fixed([f64; 3]),
    Bone(Option<[f64; 3]>),
}

/// The numbers a fit sorts, held from part to part so a ragdoll's fit allocates them once.
#[derive(Default)]
pub(super) struct Scratch {
    at: Vec<f64>,
    off: Vec<f64>,
    work: Vec<f64>,
}

/// A capsule in a bone's frame: its centre, its axis (unit; the turned y of the contract), its
/// radius and the half length of its cylinder.
#[derive(Clone, Copy, Debug)]
pub(super) struct Capsule {
    pub center: [f64; 3],
    pub axis: [f64; 3],
    pub radius: f64,
    pub half_height: f64,
}

impl Capsule {
    /// Its volume, in cubic metres: its cylinder and its two caps.
    pub(super) fn volume(&self) -> f64 {
        let r = self.radius;
        std::f64::consts::PI * r * r * (2.0 * self.half_height + 4.0 / 3.0 * r)
    }
}

/// The unit eigenvector of the largest eigenvalue of the symmetric `a`, by Jacobi's method; none
/// for a matrix of zeros.
fn principal(mut a: [[f64; 3]; 3]) -> Option<[f64; 3]> {
    let scale_of = a[0][0].abs() + a[1][1].abs() + a[2][2].abs();
    if scale_of <= 0.0 || !scale_of.is_finite() {
        return None;
    }
    let mut v = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    for _ in 0..SWEEPS {
        let off = a[0][1].abs() + a[0][2].abs() + a[1][2].abs();
        if off <= scale_of * 1e-15 {
            break;
        }
        for (p, q) in [(0, 1), (0, 2), (1, 2)] {
            if a[p][q] == 0.0 {
                continue;
            }
            let theta = (a[q][q] - a[p][p]) / (2.0 * a[p][q]);
            let t = theta.signum() / (theta.abs() + (theta * theta + 1.0).sqrt());
            let c = 1.0 / (t * t + 1.0).sqrt();
            let s = t * c;
            for row in a.iter_mut() {
                let (kp, kq) = (row[p], row[q]);
                row[p] = c * kp - s * kq;
                row[q] = s * kp + c * kq;
            }
            let (rp, rq) = (a[p], a[q]);
            a[p] = std::array::from_fn(|k| c * rp[k] - s * rq[k]);
            a[q] = std::array::from_fn(|k| s * rp[k] + c * rq[k]);
            for row in v.iter_mut() {
                let (kp, kq) = (row[p], row[q]);
                row[p] = c * kp - s * kq;
                row[q] = s * kp + c * kq;
            }
        }
    }
    let best = (0..3).max_by(|&i, &j| a[i][i].total_cmp(&a[j][j]))?;
    Some([v[0][best], v[1][best], v[2][best]])
}

/// The covariance of `points` about `centre`.
fn covariance(points: &[[f64; 3]], centre: [f64; 3]) -> [[f64; 3]; 3] {
    let mut a = [[0.0; 3]; 3];
    for &p in points {
        let d = sub(p, centre);
        for (r, row) in a.iter_mut().enumerate() {
            for (c, cell) in row.iter_mut().enumerate() {
                *cell += d[r] * d[c];
            }
        }
    }
    a
}

/// The value of `values` at share `share` of their order, nearest rank.
fn percentile(values: &mut [f64], share: f64) -> f64 {
    let at = ((values.len() - 1) as f64 * share).round() as usize;
    *values.select_nth_unstable_by(at, f64::total_cmp).1
}

/// `values` copied into `work`, which the percentiles then reorder.
fn copied<'a>(work: &'a mut Vec<f64>, values: &[f64]) -> &'a mut [f64] {
    work.clear();
    work.extend_from_slice(values);
    work
}

/// The capsule fitted to `points` (in the bone's frame), its axis as `lead` sets it, by the
/// settings `s`; none for no point.
pub(super) fn fit(
    points: &[[f64; 3]],
    lead: Lead,
    s: &RagdollSettings,
    scratch: &mut Scratch,
) -> Option<Capsule> {
    if points.is_empty() {
        return None;
    }
    let (share, laws) = (s.radius_percentile, &s.laws);
    let centre = mean(points.iter().copied());
    let principal_axis = || principal(covariance(points, centre));
    let snap = cos(laws.bone_snap.to_radians());
    let mut axis = match lead {
        Lead::Fixed(axis) => axis,
        Lead::Bone(along) => match (along, principal_axis()) {
            (Some(bone), Some(p)) if dot(bone, p).abs() >= snap => bone,
            (_, Some(p)) => p,
            (Some(bone), None) => bone,
            (None, None) => UNTURNED,
        },
    };
    // The axis points from the bone's origin into its vertices.
    if dot(axis, centre) < 0.0 {
        axis = scale(axis, -1.0);
    }
    let Scratch { at, off, work } = scratch;
    // The axis through the middle of the section across it: of the vertices' extent along each of
    // two directions across it, trimmed to the share `axialPercentile` at either end.
    let mut middle_of = |e: [f64; 3]| {
        work.clear();
        work.extend(points.iter().map(|&p| dot(p, e)));
        let low = percentile(work, 1.0 - laws.axial_percentile);
        (low + percentile(work, laws.axial_percentile)) / 2.0
    };
    let (e1, e2) = frame_around(axis);
    let across = add(scale(e1, middle_of(e1)), scale(e2, middle_of(e2)));
    at.clear();
    at.extend(points.iter().map(|&p| dot(p, axis)));
    off.clear();
    off.extend(
        points
            .iter()
            .map(|&p| length(sub(sub(p, scale(axis, dot(p, axis))), across))),
    );
    let radius = percentile(copied(work, off), share).max(laws.min_radius);
    let along = copied(work, at);
    let (low, high) = (
        percentile(along, 1.0 - laws.axial_percentile),
        percentile(along, laws.axial_percentile),
    );
    let middle = (low + high) / 2.0;
    // How far past the cylinder's end each vertex within the radius lies, its cap's reach taken.
    work.clear();
    work.extend(
        (at.iter().zip(off.iter()))
            .filter(|(_, &o)| o <= radius)
            .map(|(&t, &o)| (t - middle).abs() - (radius * radius - o * o).sqrt()),
    );
    let half_height = match work.is_empty() {
        true => 0.0,
        false => percentile(work, laws.length_percentile).max(0.0),
    };
    Some(Capsule {
        center: std::array::from_fn(|e| across[e] + axis[e] * middle),
        axis,
        radius,
        half_height,
    })
}

/// `capsule`, fitted to the `points` it holds, moved along the unit `down` until its lowest point
/// lies where the share `solePercentile` of them lie above, its sole — up when it reached past
/// it, down when it stopped short.
pub(super) fn grounded(
    capsule: Capsule,
    (points, down): (&[[f64; 3]], [f64; 3]),
    s: &RagdollSettings,
    scratch: &mut Scratch,
) -> Capsule {
    let depths = &mut scratch.work;
    depths.clear();
    depths.extend(points.iter().map(|&p| dot(p, down)));
    let sole = percentile(depths, s.laws.sole_percentile);
    let Capsule {
        center,
        axis,
        radius,
        half_height,
    } = capsule;
    let reach = dot(center, down) + radius + half_height * dot(axis, down).abs();
    let shift = sole - reach;
    Capsule {
        center: std::array::from_fn(|e| center[e] + down[e] * shift),
        ..capsule
    }
}

#[cfg(test)]
mod tests;
