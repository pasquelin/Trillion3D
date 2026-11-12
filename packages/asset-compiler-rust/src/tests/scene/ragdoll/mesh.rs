//! The humanoid's mesh (`build.rs`): tubes of rings of twelve vertices, each weighing on its bone,
//! its first ring shared with the bone above, written as a glTF primitive's accessors.
use super::*;
use trillion3d_math::vector::vec3::cross;

/// One view and one accessor of `bytes` over the binary.
pub(super) fn push(
    gltf: &mut Value,
    bin: &mut Vec<u8>,
    bytes: Vec<u8>,
    (component, kind, count): (u32, &str, usize),
) -> usize {
    let views = gltf["bufferViews"].as_array_mut().expect("views");
    views.push(json!({"buffer":0,"byteOffset":bin.len(),"byteLength":bytes.len()}));
    let view = views.len() - 1;
    bin.extend(bytes);
    let accessors = gltf["accessors"].as_array_mut().expect("accessors");
    accessors.push(json!({"bufferView":view,"componentType":component,"type":kind,"count":count}));
    accessors.len() - 1
}

pub(super) fn floats(values: impl IntoIterator<Item = f64>) -> Vec<u8> {
    values
        .into_iter()
        .flat_map(|v| (v as f32).to_le_bytes())
        .collect()
}

/// The vertices of a tube from `a` to `b` of radii `radii`: rings of twelve, about two
/// centimetres apart, and how many rings.
pub(super) fn tube(a: [f64; 3], b: [f64; 3], radii: [f64; 2]) -> (Vec<[f64; 3]>, usize) {
    let d: [f64; 3] = std::array::from_fn(|e| b[e] - a[e]);
    let length = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    let along = d.map(|e| e / length);
    let u = match along[0].abs() > 0.9 {
        true => [0.0, 1.0, 0.0],
        false => [1.0, 0.0, 0.0],
    };
    let v = cross(along, u);
    let rings = ((length / 0.02).ceil() as usize).max(2) + 1;
    let mut points = Vec::new();
    for ring in 0..rings {
        let t = length * ring as f64 / (rings - 1) as f64;
        for k in 0..12 {
            let angle = std::f64::consts::TAU * k as f64 / 12.0;
            let (c, s) = (radii[0] * angle.cos(), radii[1] * angle.sin());
            points.push(std::array::from_fn(|e| {
                a[e] + along[e] * t + u[e] * c + v[e] * s
            }));
        }
    }
    (points, rings)
}

/// The mesh's vertices — positions, joints, weights — and triangles, filled tube by tube.
#[derive(Default)]
pub(super) struct Mesh {
    positions: Vec<[f64; 3]>,
    joints: Vec<u16>,
    weights: Vec<f64>,
    indices: Vec<u32>,
}

impl Mesh {
    /// A tube weighing on the joint of rank `own`, its first ring shared with `above`'s.
    pub(super) fn tube(
        &mut self,
        (points, rings): (&[[f64; 3]], usize),
        own: usize,
        above: Option<usize>,
    ) {
        let base = self.positions.len() as u32;
        for (k, p) in points.iter().enumerate() {
            self.positions.push(*p);
            self.joints
                .extend([own as u16, above.unwrap_or(0) as u16, 0, 0]);
            let shared = k < 12 && above.is_some();
            self.weights.extend(match shared {
                true => [0.6, 0.4, 0.0, 0.0],
                false => [1.0, 0.0, 0.0, 0.0],
            });
        }
        for ring in 0..rings as u32 - 1 {
            for k in 0..12u32 {
                let (p, q) = (base + ring * 12 + k, base + ring * 12 + (k + 1) % 12);
                self.indices.extend([p, q, p + 12, q, q + 12, p + 12]);
            }
        }
    }

    /// Its primitive's accessors written into `gltf` and `bin`.
    pub(super) fn write(&self, gltf: &mut Value, bin: &mut Vec<u8>) -> Value {
        let count = self.positions.len();
        let flat = self.positions.iter().flatten().copied();
        let position = push(gltf, bin, floats(flat), (5126, "VEC3", count));
        let bound = |pick: fn(f64, f64) -> f64, from: f64| -> Vec<f64> {
            (0..3)
                .map(|e| self.positions.iter().map(|p| p[e]).fold(from, pick))
                .collect()
        };
        gltf["accessors"][position]["min"] = json!(bound(f64::min, f64::INFINITY));
        gltf["accessors"][position]["max"] = json!(bound(f64::max, f64::NEG_INFINITY));
        let bytes = self.joints.iter().flat_map(|j| j.to_le_bytes()).collect();
        let joints = push(gltf, bin, bytes, (5123, "VEC4", count));
        let weights = push(
            gltf,
            bin,
            floats(self.weights.iter().copied()),
            (5126, "VEC4", count),
        );
        let bytes = self.indices.iter().flat_map(|i| i.to_le_bytes()).collect();
        let indices = push(gltf, bin, bytes, (5125, "SCALAR", self.indices.len()));
        json!({"attributes": {"POSITION": position, "JOINTS_0": joints, "WEIGHTS_0": weights},
            "indices": indices})
    }
}
