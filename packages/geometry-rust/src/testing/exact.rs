//! Shapes made by additions, products, quotients and square roots alone — every one of them IEEE
//! exact, where a sine or a cosine is the platform's own — so a Mac and a Linux runner make the
//! same bits, and a fingerprint of what the crate builds from them (`fingerprint`) holds on both.
use super::random::Xorshift;
use super::Mesh;
use trillion3d_math::vector::vec3::cross;
use trillion3d_math::vector::vecn::{scale, sub};

/// The 64-bit FNV-1a hash of `value`'s debug text: every float as the shortest text that reads
/// back to its bits, so two outputs share a fingerprint only when they share every bit.
pub fn fingerprint(value: &impl std::fmt::Debug) -> u64 {
    let text = format!("{value:?}");
    (text.bytes()).fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    })
}

/// `p` made unit, by a square root.
fn unit(p: [f32; 3]) -> [f32; 3] {
    let length = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
    p.map(|x| x / length)
}

/// The cosine and sine of the angle whose half has tangent `t`, read rationally.
fn turn(t: f32) -> (f32, f32) {
    let d = 1.0 + t * t;
    ((1.0 - t * t) / d, 2.0 * t / d)
}

/// The point a full turn's fraction `f` (0 to 1) reaches on the unit circle: four quarters, each
/// read rationally (`turn`), so the circle closes on its first point.
fn circle(f: f32) -> (f32, f32) {
    let quarter = (f * 4.0).floor().min(3.0);
    let t = f * 4.0 - quarter;
    // A half-angle tangent from 0 to 1 sweeps the quarter, unevenly.
    let (c, s) = turn(t);
    match quarter as u32 {
        0 => (c, s),
        1 => (-s, c),
        2 => (-c, -s),
        _ => (s, -c),
    }
}

/// A sphere of radius `radius` made from a cube of `n × n` quads a face, each face its own
/// vertices — a seam of normals and texture coordinates along every cube edge —, pushed in and out
/// by `bump` of its radius along a product of its coordinates: positions, corners, a normal and a
/// texture coordinate a vertex.
pub fn bumpy_sphere(n: usize, radius: f32, bump: f32) -> (Mesh, Vec<f32>, Vec<f32>) {
    let (mut positions, mut indices, mut uvs) = (Vec::new(), Vec::new(), Vec::new());
    let axes = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
    for (face, axis) in (0..6).map(|f| (f, axes[f % 3])) {
        let side = if face < 3 { 1.0 } else { -1.0 };
        let base = (positions.len() / 3) as u32;
        for y in 0..=n {
            for x in 0..=n {
                let (u, v) = (x as f32 / n as f32, y as f32 / n as f32);
                let mut cube = [0.0; 3];
                (cube[axis[0]], cube[axis[1]], cube[axis[2]]) =
                    (side, u * 2.0 - 1.0, v * 2.0 - 1.0);
                let d = unit(cube);
                let wave = d[0] * d[1] * 3.0 + d[1] * d[2] * d[2] * 5.0 - d[0] * d[2] * 4.0;
                positions.extend(d.map(|c| c * radius * (1.0 + bump * wave)));
                uvs.extend([u, v]);
            }
        }
        let w = n + 1;
        let flip = side < 0.0;
        let quads = super::grid_indices(n, n, |x, y| base + (y * w + x) as u32);
        for t in quads.as_chunks::<3>().0 {
            indices.extend(if flip { [t[0], t[2], t[1]] } else { *t });
        }
    }
    let normals = normals_of(&positions, &indices);
    ((positions, indices), normals, uvs)
}

/// A tube of radius `tube` around the (2, 3) torus knot, `segments` rings of `sides` vertices.
pub fn torus_knot(segments: usize, sides: usize, tube: f32) -> Mesh {
    let knot = |f: f32| {
        let (c2, s2) = circle((f * 2.0).fract());
        let (c3, s3) = circle((f * 3.0).fract());
        let r = 2.0 + c3;
        [r * c2, r * s2, -s3]
    };
    let mut positions = Vec::new();
    for i in 0..segments {
        let f = i as f32 / segments as f32;
        let (p, ahead) = (knot(f), knot(f + 0.5 / segments as f32));
        let along = unit(sub(ahead, p));
        let side = unit(cross(along, [0.0, 0.0, 1.0]));
        let up = cross(side, along);
        for j in 0..sides {
            let (c, s) = circle(j as f32 / sides as f32);
            let off = [0, 1, 2].map(|k| (side[k] * c + up[k] * s) * tube);
            positions.extend([0, 1, 2].map(|k| p[k] + off[k]));
        }
    }
    let at = |i: usize, j: usize| ((i % segments) * sides + j % sides) as u32;
    let indices = super::grid_indices(sides, segments, |j, i| at(i, j));
    (positions, indices)
}

/// An open sheet of `n × n` quads, `size` wide, raised by a polynomial of its coordinates.
pub fn wavy_sheet(n: usize, size: f32) -> Mesh {
    let w = n + 1;
    let mut positions = Vec::with_capacity(w * w * 3);
    for y in 0..w {
        for x in 0..w {
            let (u, v) = (x as f32 / n as f32 - 0.5, y as f32 / n as f32 - 0.5);
            let z = (u * u * 3.0 - v * v * 2.0 + u * v * u * 5.0) * size * 0.1;
            positions.extend([u * size, z, v * size]);
        }
    }
    let indices = super::grid_indices(n, n, |x, y| (y * w + x) as u32);
    (positions, indices)
}

/// `count` separate leaves — two triangles each, bent along their middle — strewn by a seeded
/// sequence in a box `spread` wide: what thins or vanishes when simplified.
pub fn leaves(count: usize, spread: f32, seed: u64) -> Mesh {
    let mut random = Xorshift::new(seed);
    let (mut positions, mut indices) = (Vec::new(), Vec::new());
    for leaf in 0..count as u32 {
        let at = [0; 3].map(|_| (random.unit() - 0.5) * spread);
        let [a, b] = [0; 2].map(|_| unit([0; 3].map(|_| random.unit() - 0.5)));
        let size = 0.05 + random.unit() * 0.1;
        let bend = scale(cross(a, b), size * 0.3);
        let corners = [[0.0; 3], scale(a, size), scale(b, size), bend];
        for c in corners {
            positions.extend([0, 1, 2].map(|k| at[k] + c[k]));
        }
        indices.extend([0, 1, 3, 0, 3, 2].map(|k| leaf * 4 + k));
    }
    (positions, indices)
}

/// Per vertex, the unit sum of its triangles' area-weighted normals.
pub fn normals_of(positions: &[f32], indices: &[u32]) -> Vec<f32> {
    let mut normals = vec![0.0_f32; positions.len()];
    let p = |v: u32| [0, 1, 2].map(|k| positions[v as usize * 3 + k]);
    for t in indices.as_chunks::<3>().0 {
        let n = cross(sub(p(t[1]), p(t[0])), sub(p(t[2]), p(t[0])));
        for &v in t {
            for k in 0..3 {
                normals[v as usize * 3 + k] += n[k];
            }
        }
    }
    for n in normals.as_chunks_mut::<3>().0 {
        *n = unit(*n);
    }
    normals
}
