//! The error quadrics of the simplifier: the plane quadric of Garland & Heckbert (1997) carried
//! over the vertex attributes as Hoppe (1999) does and minimised in closed form as Hoppe (2000)
//! shows, with a volume constraint, an edge quadric for open and attribute borders, and the
//! optimiser that places a merged point.
//!
//! A triangle's quadric measures, for a position `p` and weighed attribute values `s`, the
//! area-weighted squared distance from `p` to the triangle's plane and from each `sⱼ` to the
//! value the triangle interpolates at `p`:
//!
//! `Q(p, s) = pᵀCp + 2·dnᵀp + d2 + Σⱼ (a·sⱼ² − 2·sⱼ·(gⱼ·p + dⱼ))`
//!
//! with `a` the triangle's area. Every quadric is computed from the triangle as it is now; a
//! merge sums the quadrics of the live triangles around it, each rebased to the merge's first
//! position so that the sums keep their terms small.
//!
//! A quadric is a flat row of doubles: `C` (xx yy zz xy xz yz), `dn` (3), `d2`, `a`, the volume
//! normal `nv` (3, twice the area) and offset `dv`, then the attributes' gradients `g` (3 per
//! attribute) and offsets `d` (1 per attribute).
//!
//! Children: the dense solver (`lup`), the border quadrics (`edges`) and the optimiser that
//! places a merged point (`optimizer`).

pub type V3 = [f64; 3];

use trillion3d_math::scalar::not_at_least;
use trillion3d_math::vector::vec3::{cross, divide};
use trillion3d_math::vector::vecn::{dot, scale, sub};

mod edges;
mod lup;
mod optimizer;
pub use edges::{EdgeQuadric, PositionQuadric};
use lup::{lup_factorize, lup_solve};
pub use optimizer::Optimizer;

pub(super) const C: usize = 0;
pub(super) const DN: usize = 6;
pub(super) const D2: usize = 9;
pub const AREA: usize = 10;
pub(super) const NV: usize = 11;
pub(super) const DV: usize = 14;
/// Doubles of a quadric before its attributes.
pub(super) const HEAD: usize = 15;

/// The doubles of a quadric with `m` attribute floats.
pub fn size(m: usize) -> usize {
    HEAD + 4 * m
}

/// The single-precision `1e-8` a quadric's area and an edge's length are held against.
pub(super) const SMALL: f64 = 1e-8_f32 as f64;

/// A position of the simplifier, as doubles.
pub fn wide(p: [f32; 3]) -> V3 {
    p.map(f64::from)
}

/// `C·p` of a quadric's symmetric `C` (xx yy zz xy xz yz).
pub(super) fn c_times(c: &[f64], p: V3) -> V3 {
    [
        dot(p, [c[0], c[3], c[4]]),
        dot(p, [c[3], c[1], c[5]]),
        dot(p, [c[4], c[5], c[2]]),
    ]
}

/// Writes into `q` the quadric of the triangle `p` with weighed attributes `s` (each `weights[i]`
/// times its float, read in single precision); a triangle under 1e-12 of area writes zeros.
pub fn triangle(q: &mut [f64], p: [V3; 3], s: [&[f32]; 3], weights: &[f32]) {
    let m = weights.len();
    q.fill(0.0);
    let (p01, p02) = (sub(p[1], p[0]), sub(p[2], p[0]));
    let mut n = cross(p02, p01);
    q[NV..NV + 3].copy_from_slice(&n);
    q[DV] = -dot(n, p[0]);
    let length = dot(n, n).sqrt();
    let area = 0.5 * length;
    if not_at_least(area, 1e-12) {
        q[NV..NV + 3].fill(0.0);
        q[DV] = 0.0;
        return;
    }
    n = divide(n, length);
    let mut c = [
        n[0] * n[0],
        n[1] * n[1],
        n[2] * n[2],
        n[0] * n[1],
        n[0] * n[2],
        n[1] * n[2],
    ];
    let dist = -dot(n, p[0]);
    let mut dn = scale(n, dist);
    let mut d2 = dist * dist;
    let mut lu = [p01, p02, n];
    let mut pivot = [0usize; 3];
    let invertible = lup_factorize(&mut lu, &mut pivot, 1e-12);
    for i in 0..m {
        let gi = HEAD + 3 * i;
        let di = HEAD + 3 * m + i;
        if weights[i] == 0.0 {
            continue;
        }
        let finite = |x: f32| if x.is_finite() { x } else { 0.0 };
        let [a0, a1, a2] = [0, 1, 2].map(|k| finite(weights[i] * s[k][i]));
        let mut grad = [0.0; 3];
        if invertible {
            let b = [f64::from(a1 - a0), f64::from(a2 - a0), 0.0];
            grad = lup_solve(&lu, &pivot, &b);
            let residual = [
                b[0] - dot(grad, p01),
                b[1] - dot(grad, p02),
                b[2] - dot(grad, n),
            ];
            let error = lup_solve(&lu, &pivot, &residual);
            grad = [grad[0] + error[0], grad[1] + error[1], grad[2] + error[2]];
        }
        let d = f64::from(a0) - dot(grad, p[0]);
        q[gi..gi + 3].copy_from_slice(&grad);
        q[di] = d;
        c[0] += grad[0] * grad[0];
        c[1] += grad[1] * grad[1];
        c[2] += grad[2] * grad[2];
        c[3] += grad[0] * grad[1];
        c[4] += grad[0] * grad[2];
        c[5] += grad[1] * grad[2];
        dn = [
            dn[0] + d * grad[0],
            dn[1] + d * grad[1],
            dn[2] + d * grad[2],
        ];
        d2 += d * d;
    }
    for (k, v) in c.iter().enumerate() {
        q[C + k] = v * area;
    }
    q[DN..DN + 3].copy_from_slice(&scale(dn, area));
    q[D2] = d2 * area;
    for v in &mut q[HEAD..HEAD + 4 * m] {
        *v *= area;
    }
    q[AREA] = area;
}

/// The weighed value of attribute float `i` of `values`, read in single precision.
#[inline]
fn weighed(weights: &[f32], values: &[f32], i: usize) -> f64 {
    f64::from(weights[i] * values[i])
}

/// A weighed attribute's offset per unit area, of gradient `g`, its quadric about `point`.
#[inline]
fn offset_about(weight: f32, value: f32, (g, point, inv_a): (V3, V3, f64)) -> f64 {
    f64::from(weight * value) - dot(g, point) * inv_a
}

/// Expresses quadric `q` about `point`, whose attributes are `values`: its plane and attribute
/// offsets measured from there. A quadric under 1e-12 of area stays as it is.
pub fn rebase(q: &mut [f64], point: V3, values: &[f32], weights: &[f32]) {
    let a = q[AREA];
    if a < 1e-12 {
        return;
    }
    let m = weights.len();
    let (head, rest) = q[..HEAD + 4 * m].split_at_mut(HEAD);
    let (gradients, offsets) = rest.split_at_mut(3 * m);
    let inv_a = 1.0 / a;
    let nv = [head[NV], head[NV + 1], head[NV + 2]];
    let dist2a = -dot(nv, point);
    let dist_half = 0.25 * dist2a * inv_a;
    let mut dn = scale(nv, dist_half);
    let mut d2 = dist_half * dist2a;
    head[DV] = dist2a;
    let floats = weights.iter().zip(&values[..m]);
    for ((g, offset), (&weight, &value)) in
        (gradients.as_chunks::<3>().0.iter().zip(offsets)).zip(floats)
    {
        if weight == 0.0 {
            continue;
        }
        let qd = offset_about(weight, value, (*g, point, inv_a));
        let d = qd * a;
        *offset = d;
        dn = [dn[0] + qd * g[0], dn[1] + qd * g[1], dn[2] + qd * g[2]];
        d2 += qd * d;
    }
    head[DN..DN + 3].copy_from_slice(&dn);
    head[D2] = d2;
}

/// Adds quadric `q`, expressed about `point` whose attributes are `values`, to the sum `into`.
pub fn add_about(into: &mut [f64], q: &[f64], point: V3, values: &[f32], weights: &[f32]) {
    let qa = q[AREA];
    if qa < 1e-12 {
        return;
    }
    let m = weights.len();
    let (head, rest) = into[..HEAD + 4 * m].split_at_mut(HEAD);
    let (sum_gradients, sum_offsets) = rest.split_at_mut(3 * m);
    for k in 0..6 {
        head[C + k] += q[C + k];
    }
    let inv_a = 1.0 / qa;
    let nv = [q[NV], q[NV + 1], q[NV + 2]];
    let dist2a = -dot(nv, point);
    let dist_half = 0.25 * dist2a * inv_a;
    let mut dn = [head[DN], head[DN + 1], head[DN + 2]];
    let mut d2 = head[D2];
    for k in 0..3 {
        dn[k] += dist_half * nv[k];
        head[NV + k] += nv[k];
    }
    d2 += dist_half * dist2a;
    head[DV] += dist2a;
    let gradients = q[HEAD..HEAD + 3 * m].as_chunks::<3>().0;
    let floats = weights.iter().zip(&values[..m]);
    for (((g, sum), offset), (&weight, &value)) in
        (gradients.iter().zip(sum_gradients.as_chunks_mut::<3>().0))
            .zip(sum_offsets)
            .zip(floats)
    {
        if weight == 0.0 {
            continue;
        }
        let qd = offset_about(weight, value, (*g, point, inv_a));
        let qda = qd * qa;
        for k in 0..3 {
            sum[k] += g[k];
            dn[k] += qd * g[k];
        }
        *offset += qda;
        d2 += qd * qda;
    }
    head[DN..DN + 3].copy_from_slice(&dn);
    head[D2] = d2;
    head[AREA] += qa;
}

/// `pᵀCp + 2·dnᵀp + d2`: the quadric's error at `p` before its attributes.
fn geometric(q: &[f64], p: V3) -> f64 {
    dot(p, c_times(&q[C..C + 6], p)) + 2.0 * dot(p, [q[DN], q[DN + 1], q[DN + 2]]) + q[D2]
}

/// `pᵀg + d` of attribute `i` of `m`: the quadric's gradient row of it at `p`, plus its offset.
fn gradient_term(q: &[f64], p: V3, m: usize, i: usize) -> f64 {
    let gi = HEAD + 3 * i;
    dot(p, [q[gi], q[gi + 1], q[gi + 2]]) + q[HEAD + 3 * m + i]
}

/// `Q(p, s)` with `s` the weighed `values`; a negative or non-finite result reads 0.
pub fn evaluate(q: &[f64], p: V3, values: &[f32], weights: &[f32]) -> f32 {
    let m = weights.len();
    let a = q[AREA];
    let mut total = geometric(q, p);
    for i in 0..m {
        let pgd = gradient_term(q, p, m, i);
        let s = weighed(weights, values, i);
        total += s * (a * s - 2.0 * pgd);
    }
    clean(total)
}

/// `Q(p, s)` with each weighed attribute at its best value at `p`, handed to `best` by its float.
#[inline]
fn solved(q: &[f64], p: V3, weights: &[f32], mut best: impl FnMut(usize, f64)) -> f32 {
    let m = weights.len();
    let a = q[AREA];
    let mut total = geometric(q, p);
    for (i, &weight) in weights.iter().enumerate() {
        if weight == 0.0 {
            continue;
        }
        let pgd = gradient_term(q, p, m, i);
        let s = pgd / a;
        best(i, s);
        total -= pgd * s;
    }
    clean(total)
}

/// `Q(p, s)` with every weighed attribute at its best value at `p`, written into `values`
/// unweighed; the floats of zero weight are left as they are.
pub fn solve_and_evaluate(q: &[f64], p: V3, values: &mut [f32], weights: &[f32]) -> f32 {
    solved(q, p, weights, |i, s| {
        values[i] = (s / f64::from(weights[i])) as f32;
    })
}

/// [`solve_and_evaluate`]'s error alone: weighing a pair leaves the values to the collapse.
pub fn solved_error(q: &[f64], p: V3, weights: &[f32]) -> f32 {
    solved(q, p, weights, |_, _| ())
}

pub(super) fn clean(q: f64) -> f32 {
    if q < 0.0 || !q.is_finite() {
        0.0
    } else {
        q as f32
    }
}
