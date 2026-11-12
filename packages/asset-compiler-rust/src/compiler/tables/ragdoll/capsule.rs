//! The capsule fitted to a part's vertices, in its bone's frame. Its axis: one its role fixes (a
//! limb along its bone, a trunk part across the body, `write.rs`); else the bone's, toward its
//! child, where the vertices' principal axis — the covariance's eigenvector of largest eigenvalue,
//! as Unreal orients a body (`ComputeCovarianceMatrix`, `ComputeEigenVector`) — lies within
//! `SNAP` of it; else that principal axis (a head, a hand, a foot). Its radius:
//! the share `radiusPercentile` of the vertices' distances to the axis, through their mean, so a
//! few stray vertices never swell it. Its centre along the axis: the middle of the vertices'
//! extent along it, from the first to the ninety-ninth percentile. Its length: the half height that
//! the same share of the vertices within the radius needs to lie in the capsule — a vertex at
//! distance `ρ` from the axis lies in it up to `√(r² − ρ²)` past the cylinder's end —, so a tapered
//! end or a rounded head ends where the skin ends.
use trillion3d_math::vector::vecn::{dot, length, mean, scale, sub};

/// How far, in radians' cosine, the vertices' principal axis may lie from the bone toward its child
/// for the capsule to follow the bone: 30°.
const SNAP: f64 = 0.866_025_403_784_438_6;
/// The share of the vertices the capsule's extent along its axis covers at each end.
const AXIAL_SHARE: f64 = 0.99;
/// The smallest radius, in metres: a part of vertices in a line or a point still has a body.
pub(super) const MIN_RADIUS: f64 = 0.005;
/// The sweeps of the Jacobi eigenvalue method, far more than three by three needs.
const SWEEPS: usize = 32;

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

/// The capsule fitted to `points` (in the bone's frame), its axis as `lead` sets it, its radius
/// reaching the share `share` of them; none for no point.
pub(super) fn fit(
    points: &[[f64; 3]],
    lead: Lead,
    share: f64,
    scratch: &mut Scratch,
) -> Option<Capsule> {
    if points.is_empty() {
        return None;
    }
    let centre = mean(points.iter().copied());
    let principal_axis = || principal(covariance(points, centre));
    let mut axis = match lead {
        Lead::Fixed(axis) => axis,
        Lead::Bone(along) => match (along, principal_axis()) {
            (Some(bone), Some(p)) if dot(bone, p).abs() >= SNAP => bone,
            (_, Some(p)) => p,
            (Some(bone), None) => bone,
            (None, None) => [0.0, 1.0, 0.0],
        },
    };
    // The axis points from the bone's origin into its vertices.
    if dot(axis, centre) < 0.0 {
        axis = scale(axis, -1.0);
    }
    let across = sub(centre, scale(axis, dot(centre, axis)));
    let Scratch { at, off, work } = scratch;
    at.clear();
    at.extend(points.iter().map(|&p| dot(p, axis)));
    off.clear();
    off.extend(
        points
            .iter()
            .map(|&p| length(sub(sub(p, scale(axis, dot(p, axis))), across))),
    );
    let radius = percentile(copied(work, off), share).max(MIN_RADIUS);
    let along = copied(work, at);
    let (low, high) = (
        percentile(along, 1.0 - AXIAL_SHARE),
        percentile(along, AXIAL_SHARE),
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
        false => percentile(work, share).max(0.0),
    };
    Some(Capsule {
        center: std::array::from_fn(|e| across[e] + axis[e] * middle),
        axis,
        radius,
        half_height,
    })
}

#[cfg(test)]
mod tests;
