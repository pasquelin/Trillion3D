//! A texture a DDS stores already in the stored family's codec keeps its blocks: the level files
//! and the tail hold the file's own bytes, level by level — level 0 and the levels it stores below
//! it —, never a second encode of their decoded texels (#51).
use super::*;

/// A DX10 DDS of `side` × `side`, `levels` levels, its codec named by `dxgi`, `payload` its blocks.
fn dds(dxgi: u32, side: u32, levels: u32, payload: &[u8]) -> Vec<u8> {
    let mut file = vec![0u8; 148];
    let mut put = |at: usize, value: u32| file[at..at + 4].copy_from_slice(&value.to_le_bytes());
    // DDS_HEADER after the magic: size, flags, height, width, mips, pixel format, caps.
    for (at, value) in [
        (4, 124),
        (8, 0x2_1007),
        (12, side),
        (16, side),
        (28, levels),
    ] {
        put(at, value);
    }
    // DDS_PIXELFORMAT: size, DDPF_FOURCC, then DX10 names the codec; DDSCAPS_TEXTURE.
    put(76, 32);
    put(80, 0x4);
    put(108, 0x1000);
    // DDS_HEADER_DXT10: format, TEXTURE2D, misc, one array slice.
    for (at, value) in [(128, dxgi), (132, 3), (140, 1)] {
        put(at, value);
    }
    file[..4].copy_from_slice(b"DDS ");
    file[84..88].copy_from_slice(b"DX10");
    file.extend_from_slice(payload);
    file
}

/// `count` sixteen-byte blocks of noise, each a valid BC7 mode (the lowest set bit of its first
/// byte) or BC5 pair: what no encoder hands back as they are once decoded.
fn noise(count: usize, seed: u32, bc7: bool) -> Vec<u8> {
    let mut state = seed;
    let mut next = || {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (state >> 24) as u8
    };
    (0..count)
        .flat_map(|_| {
            let mut block: Vec<u8> = (0..16).map(|_| next()).collect();
            if bc7 {
                // Mode 7 has no bit above its own: a shift past the byte leaves none.
                let mode = u32::from(block[0] % 8);
                let above = block[0].checked_shl(mode + 1).unwrap_or(0);
                block[0] = (1u8 << mode) | above;
            }
            block
        })
        .collect()
}

/// The level file `level` of the chain `sha` in the atlas of `kind`, its blocks named `file`.
fn level_file(dir: &Path, sha: &str, kind: AtlasKind, level: u32, file: &str) -> Vec<u8> {
    let native = dir.join("cache").join("native");
    fs::read(native.join(level_path(sha, kind, level, file))).expect("level file")
}

#[test]
fn a_bc7_base_colour_keeps_its_blocks_in_its_level_file() {
    let dir = scratch("texture-preview", "source-blocks-bc7");
    let blocks = noise(32 * 32, 7, true);
    fs::write(dir.join("leaf.dds"), dds(98, 128, 1, &blocks)).expect("write");
    let g = json!({
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}],
        "meshes": [{"primitives": [{"attributes": {}, "material": 0}]}],
        "textures": [{"source": 0}],
        "images": [{"uri": "leaf.dds"}],
    });
    let (previews, _) = stage_scene(&dir, &g);
    assert_eq!(previews[0].baked_levels, 1);
    let written = level_file(&dir, &previews[0].sha256, AtlasKind::Color, 0, "bc7");
    assert_eq!(written, tile_records(&blocks, 128, 128, BLOCK_CELL));
}

// Behaviour: a DDS that stores its whole chain keeps every level of whole blocks as the file holds
// them: the level files of a level wider than a tile — its records cut with their gutters — and
// every level of the tail, end to end; the levels under a block's side are not whole blocks.
#[test]
fn a_bc7_chain_keeps_every_whole_level_across_its_tiles_and_its_tail() {
    let dir = scratch("texture-preview", "source-blocks-bc7-chain");
    let side = 512u32;
    let levels: Vec<Vec<u8>> = (0..10u32)
        .map(|level| {
            let blocks = (side >> level).max(1).div_ceil(4);
            noise((blocks * blocks) as usize, 37 + level, true)
        })
        .collect();
    fs::write(dir.join("leaf.dds"), dds(98, side, 10, &levels.concat())).expect("write");
    let g = json!({
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}],
        "meshes": [{"primitives": [{"attributes": {}, "material": 0}]}],
        "textures": [{"source": 0}],
        "images": [{"uri": "leaf.dds"}],
    });
    let (previews, _) = stage_scene(&dir, &g);
    let preview = &previews[0];
    // 512, 256 and 128 in level files, 64 down to 1 in the tail.
    assert_eq!(preview.baked_levels, 3);
    for (level, blocks) in levels.iter().enumerate().take(3) {
        let texels = side >> level;
        let written = level_file(&dir, &preview.sha256, AtlasKind::Color, level as u32, "bc7");
        assert_eq!(
            written,
            tile_records(blocks, texels, texels, BLOCK_CELL),
            "level {level}"
        );
    }
    // 64 × 64 down to 4 × 4: the tail's whole levels, the file's own blocks end to end.
    let whole = levels[3..8].concat();
    assert_eq!(preview.blocks[0].len(), whole.len() + 2 * 16);
    assert_eq!(&preview.blocks[0][..whole.len()], &whole[..]);
}

#[test]
fn a_bc5_normal_map_keeps_its_stored_levels_down_to_the_tail() {
    let dir = scratch("texture-preview", "source-blocks-bc5");
    let (level0, level1) = (noise(32 * 32, 11, false), noise(16 * 16, 13, false));
    let file = dds(83, 128, 2, &[level0.clone(), level1.clone()].concat());
    fs::write(dir.join("bump.dds"), file).expect("write");
    let g = json!({
        "materials": [{"normalTexture": {"index": 0}}],
        "meshes": [{"primitives": [{"attributes": {}, "material": 0}]}],
        "textures": [{"source": 0}],
        "images": [{"uri": "bump.dds"}],
    });
    let (previews, _) = stage_scene(&dir, &g);
    let preview = &previews[0];
    assert_eq!(preview.layouts[0], Some(Layout::TwoChannel));
    let written = level_file(&dir, &preview.sha256, AtlasKind::Data, 0, "bc5");
    assert_eq!(written, tile_records(&level0, 128, 128, BLOCK_CELL));
    // Level 1, 64 × 64, is the tail's first: the file's own blocks lead it.
    assert_eq!(&preview.blocks[0][..level1.len()], &level1[..]);
}

#[test]
fn a_bc4_texture_set_to_alpha_keeps_its_blocks_in_its_level_file() {
    let dir = scratch("texture-preview", "source-blocks-bc4");
    // 32 × 32 blocks of eight bytes: two to each sixteen bytes of noise.
    let blocks = noise(32 * 32 / 2, 17, false);
    fs::write(dir.join("mask.dds"), dds(80, 128, 1, &blocks)).expect("write");
    let g = json!({
        "materials": [{"occlusionTexture": {"index": 0}}],
        "meshes": [{"primitives": [{"attributes": {}, "material": 0}]}],
        "textures": [{"source": 0, "extras": {"compression": "alpha"}}],
        "images": [{"uri": "mask.dds"}],
    });
    let (previews, _) = stage_scene(&dir, &g);
    assert_eq!(previews[0].layouts[0], Some(Layout::OneChannel));
    let written = level_file(&dir, &previews[0].sha256, AtlasKind::Data, 0, "bc4");
    assert_eq!(written, tile_records(&blocks, 128, 128, ONE_CHANNEL_CELL));
}

// Behaviour: a chain that keeps its file's blocks lives under the key every family of the chain
// shares — its ASTC level files are those of any encode of the same source, never written twice —,
// its stored family's level file the file's own blocks. Cold, it reads back every level the file
// stores; warm, its tail's alone, none below.
#[test]
fn kept_blocks_share_the_chain_key() {
    use crate::texture::blocks::quality::read_backs;
    let dir = scratch("texture-preview", "source-blocks-key");
    let (level0, level1) = (noise(32 * 32, 19, true), noise(16 * 16, 21, true));
    let file = dds(98, 128, 2, &[level0.clone(), level1].concat());
    fs::write(dir.join("leaf.dds"), &file).expect("write");
    let g = json!({
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}],
        "meshes": [{"primitives": [{"attributes": {}, "material": 0}]}],
        "textures": [{"source": 0}],
        "images": [{"uri": "leaf.dds"}],
    });
    let sheet = crate::texture::gate::GateSheet {
        layout: Layout::Rgba,
        channels: [true, true, true, false],
        cutoffs: Vec::new(),
    };
    let key = sheet.key(&crate::hash(&file));
    // One thread: the cook's read-backs are counted where it runs.
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(1)
        .build()
        .expect("pool");
    let stage = || {
        pool.install(|| {
            let before = read_backs();
            let staged = stage_scene_in(&dir, &g, vec![BlockFormat::Bc7, BlockFormat::Astc]);
            (staged.0, read_backs() - before)
        })
    };
    let (previews, cold) = stage();
    assert_eq!(previews[0].sha256, key);
    assert_eq!(cold, 2, "cold, both stored levels read back");
    let written = level_file(&dir, &key, AtlasKind::Color, 0, "bc7");
    assert_eq!(written, tile_records(&level0, 128, 128, BLOCK_CELL));
    let (again, warm) = stage();
    assert_eq!(warm, 1, "warm, the tail's level alone");
    assert_eq!(
        (&again[0].sha256, &again[0].blocks),
        (&key, &previews[0].blocks)
    );
}

// Behaviour: a level file that does not write leaves no verdict — the verdict is written once the
// files it vouches for are —: the next cook finds none and cooks the chain anew.
#[test]
fn a_level_write_that_fails_leaves_no_verdict() {
    use crate::texture::bake::write::fail_level;
    use crate::texture::gate::{cook_chain, Cooked, GateSheet};
    let dir = scratch("texture-preview", "source-blocks-verdict");
    let o = options(&dir);
    let source = rgba_from(256, 256, |x, y| [x as u8, y as u8, 7, 255]);
    let levels = crate::texture::reduce::chain(&source, &[], AtlasKind::Color);
    let sheet = GateSheet {
        layout: Layout::Rgba,
        channels: [true, true, true, false],
        cutoffs: Vec::new(),
    };
    let chain = ("chain", AtlasKind::Color);
    fail_level(Some(1));
    let (_, cooked) = cook_chain(
        &o,
        chain,
        BlockFormat::Bc7,
        &sheet,
        (&levels[..], None),
        (256, 256),
        true,
    );
    fail_level(None);
    assert!(matches!(cooked, Cooked::Failed(_)), "the write failed");
    let native = dir.join("cache").join("native");
    let level0 = native.join(level_path("chain", AtlasKind::Color, 0, "bc7"));
    assert!(level0.is_file(), "level 0 written before level 1 failed");
    let verdicts: Vec<_> = fs::read_dir(level0.parent().expect("folder"))
        .expect("folder")
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| name.ends_with(".gate.json"))
        .collect();
    assert!(verdicts.is_empty(), "no verdict: {verdicts:?}");
}

// Behaviour: a warm chain checks the file's blocks from its first carried level on: the levels
// below are its files', vouched for by its verdict, and none of them is read back again.
#[test]
fn kept_blocks_are_checked_from_the_level_asked_only() {
    use crate::plugins::image::{BlockCodec, SourceBlocks};
    use crate::texture::blocks::quality::read_backs;
    let levels = vec![noise(4, 29, true), noise(1, 31, true)];
    let decode = |level: &[u8], side| {
        crate::texture::blocks::decode::decode_level(
            level,
            side,
            side,
            BlockFormat::Bc7,
            Layout::Rgba,
        )
        .expect("decodable")
    };
    let own = [decode(&levels[0], 8), decode(&levels[1], 4)];
    let own: Vec<&[u8]> = own.iter().map(Vec::as_slice).collect();
    let blocks = SourceBlocks {
        codec: BlockCodec::Bc7,
        levels: levels.clone(),
    };
    let stored = crate::texture::bake::kept::StoredBlocks::new(Some(&blocks));
    let before = read_backs();
    let warm = stored.kept(Layout::Rgba, &own, (8, 8), 1);
    assert_eq!(warm, vec![None, Some(&levels[1][..])]);
    assert_eq!(read_backs() - before, 1, "level 0 is not read back");
    let before = read_backs();
    let cold = stored.kept(Layout::Rgba, &own, (8, 8), 0);
    assert_eq!(cold, vec![Some(&levels[0][..]), Some(&levels[1][..])]);
    assert_eq!(read_backs() - before, 2, "both levels read back");
}
