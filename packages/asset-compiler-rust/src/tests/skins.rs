//! A skinned mesh whose vertices weigh a joint its skin does not have, built in the test: its
//! compile through the compiler's own entry leaves those weights out of its pages and goes on,
//! telling it once by the file's own names (`SKIN_JOINT_UNKNOWN`; its public id is the command
//! line's to add, `cli/messages.rs`); the voxel stage leaves the same weights out
//! (`voxel/stage/surface.rs`).
use super::*;
use crate::compiler::pages::record::deform::SKIN_JOINT_UNKNOWN;
use crate::tests::scene::motion_tables::push;

/// The two influences of each vertex, joint then weight: joint 7, past the two of the skin, weighs
/// vertex 2 at 0.9 and vertices 3 to 5 alone.
const INFLUENCES: [[(f32, f32); 2]; 6] = [
    [(0.0, 1.0), (0.0, 0.0)],
    [(1.0, 1.0), (0.0, 0.0)],
    [(7.0, 0.9), (1.0, 0.1)],
    [(7.0, 1.0), (0.0, 0.0)],
    [(7.0, 1.0), (0.0, 0.0)],
    [(7.0, 1.0), (0.0, 0.0)],
];
/// A strip of four triangles over the six vertices, two by two along z.
const INDICES: [u32; 12] = [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5];

/// The mesh `Wrist`, drawn by node `Hand` through the skin `Arm` of two joints, `Bone0` and `Bone1`
/// (`INFLUENCES`, `INDICES`): the document, its one buffer named `<tag>.bin`, and that buffer.
pub(crate) fn wrist(tag: &str) -> (Value, Vec<u8>) {
    let mut gltf = json!({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0, 1]}],
        "nodes": [{"name": "Hand", "mesh": 0, "skin": 0}, {"name": "Bone0", "children": [2]},
            {"name": "Bone1"}],
        "materials": [], "images": [], "accessors": [], "bufferViews": []});
    let mut bin = Vec::new();
    let positions = [
        0., 0., 0., 1., 0., 0., 0., 0., 1., 1., 0., 1., 0., 0., 2., 1., 0., 2.,
    ];
    let position = push(&mut gltf, &mut bin, &positions, "VEC3", 6);
    gltf["accessors"][position]["min"] = json!([0.0, 0.0, 0.0]);
    gltf["accessors"][position]["max"] = json!([1.0, 0.0, 2.0]);
    let four = INFLUENCES
        .iter()
        .flat_map(|v| v.iter().copied().chain([(0.0, 0.0); 2]));
    let (joints, weights): (Vec<f32>, Vec<f32>) = four.unzip();
    let joints = push(&mut gltf, &mut bin, &joints, "VEC4", 6);
    let weights = push(&mut gltf, &mut bin, &weights, "VEC4", 6);
    let identity: Vec<f32> = (0..32)
        .map(|k| f32::from(u8::from(k % 16 % 5 == 0)))
        .collect();
    let binds = push(&mut gltf, &mut bin, &identity, "MAT4", 2);
    let offset = bin.len();
    bin.extend(INDICES.iter().flat_map(|i| i.to_le_bytes()));
    let views = gltf["bufferViews"].as_array_mut().expect("views");
    views.push(json!({"buffer": 0, "byteOffset": offset, "byteLength": INDICES.len() * 4}));
    let view = views.len() - 1;
    let accessors = gltf["accessors"].as_array_mut().expect("accessors");
    accessors.push(
        json!({"bufferView": view, "componentType": 5125, "type": "SCALAR",
        "count": INDICES.len()}),
    );
    let indices = accessors.len() - 1;
    let attributes = json!({"POSITION": position, "JOINTS_0": joints, "WEIGHTS_0": weights});
    let primitive = json!({"attributes": attributes, "indices": indices});
    gltf["meshes"] = json!([{"name": "Wrist", "primitives": [primitive]}]);
    gltf["skins"] = json!([{"name": "Arm", "joints": [1, 2], "inverseBindMatrices": binds}]);
    gltf["buffers"] = json!([{"uri": format!("{tag}.bin"), "byteLength": bin.len()}]);
    (gltf, bin)
}

// Behaviour: a compile of `wrist` goes on; its pages weigh no joint past the skin's two, the
// joints it has still weighing; its warning is told once, on the primitive's event, by the mesh's
// and the skin's names in the file, with the skin's joints, the highest joint named past them and
// the four weights that went; and the three vertices left with no weight stay where they lie,
// which its record bounds (`deformation.still`).
#[test]
fn a_weight_on_a_joint_the_skin_does_not_have_is_left_out_of_a_compile_and_told_once() {
    let (gltf, bin) = wrist("wrist");
    let (root, mut options) = gltf_fixture("wrist", &gltf, &bin);
    options.ragdoll = crate::RagdollOptions::read(Some(&json!(false)));
    let told = std::sync::Mutex::new(Vec::new());
    let result = compile(&options, |event| {
        let warnings = event["warnings"].as_array().into_iter().flatten();
        let unknown = warnings.filter(|w| w["code"] == SKIN_JOINT_UNKNOWN);
        told.lock().expect("told").extend(unknown.cloned());
    })
    .expect("the job goes on");
    let told = told.into_inner().expect("told");
    assert_eq!(told.len(), 1, "told once: {told:?}");
    let named = json!({"code": SKIN_JOINT_UNKNOWN, "mesh": "Wrist", "skin": "Arm", "joints": 2,
        "joint": 7, "weights": 4});
    for (key, value) in named.as_object().expect("named") {
        assert_eq!(&told[0][key], value, "{key}");
    }
    let primitive = &result["primitives"][0];
    let mut read = PrimitivePages::new(&options.cache, &result, primitive);
    let mut weighed = 0;
    for page in primitive["pages"].as_array().expect("pages") {
        let decoded = read.decoded(page);
        let joints = decoded.attribute(12).expect("joints");
        let weights = decoded.attribute(13).expect("weights");
        for (joint, weight) in joints.iter().zip(weights) {
            assert!(
                *weight == 0.0 || *joint < 2.0,
                "joint {joint} weighs {weight}"
            );
            weighed += usize::from(*weight != 0.0);
        }
    }
    assert!(weighed > 0, "the joints the skin has weigh");
    let still = primitive["deformation"]["still"].as_array();
    assert_eq!(still.map(Vec::len), Some(6), "{}", primitive["deformation"]);
    fs::remove_dir_all(root).expect("cleanup");
}
