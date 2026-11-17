//! Boxes as a modeller writes them, each face its own four corners carrying the face's normal: one
//! box (`cuboid`), and the window boxes of a code-modelled district's facade (`windows`).

/// A mesh whose corners carry their face's normal: its positions, its normals and its triangles.
pub type Faced = (Vec<f32>, Vec<f32>, Vec<u32>);

/// An axis box of `size` centred on `centre`, its six faces appended to `mesh`: four corners each,
/// every corner carrying its face's normal.
pub fn cuboid(centre: [f32; 3], size: [f32; 3], mesh: &mut Faced) {
    let (positions, normals, indices) = mesh;
    for axis in 0..3 {
        for side in [-1.0f32, 1.0] {
            let (u, v) = ((axis + 1) % 3, (axis + 2) % 3);
            let base = (positions.len() / 3) as u32;
            for (du, dv) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                let mut corner = centre;
                corner[axis] += side * size[axis] / 2.0;
                corner[u] += du * size[u] / 2.0;
                corner[v] += dv * size[v] / 2.0;
                positions.extend(corner);
                let mut normal = [0.0; 3];
                normal[axis] = side;
                normals.extend(normal);
            }
            let quad = if side > 0.0 {
                [0, 1, 2, 0, 2, 3]
            } else {
                [0, 2, 1, 0, 3, 2]
            };
            indices.extend(quad.map(|k| base + k));
        }
    }
}

/// The window boxes of a facade `width` metres across with `floors` storeys, its face the plane
/// `z = 0` facing `+z`, as a code-modelled district lays them (`long-district`): on every floor,
/// one window every three metres, each a box of `size` (across, high, deep) whose centre stands
/// `out` metres proud of the face (`cuboid`) — a frame of 1.55 × 1.95 × 0.06 at 0.03, a pane of
/// 1.3 × 1.7 × 0.03 at 0.07.
pub fn windows(width: f32, floors: usize, (size, out): ([f32; 3], f32)) -> Faced {
    let mut mesh = Faced::default();
    let columns = ((width / 3.0).floor() as usize).max(1);
    for floor in 0..floors {
        for column in 0..columns {
            let u = -width / 2.0 + width / columns as f32 * (column as f32 + 0.5);
            let y = 4.2 + floor as f32 * 3.2 + 1.7;
            cuboid([u, y, out], size, &mut mesh);
        }
    }
    mesh
}
