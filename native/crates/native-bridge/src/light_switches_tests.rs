//! Switchable lights through bh_lightmap_update_rows: a texture kept up to date from only the changed rows holds the
//! same bytes, and models the same style levels, as recomposing the whole atlas from every entity each frame did.
//! The map is bhop_mist_4, whose logic blinks a light about twice a second, from BH_LIGHT_STYLE_MAP or maps/.
use super::*;
use crate::assets::bh_lightmap_update_rects;
use crate::light_switches::HandedOutAtlas;
use bunnyhop_core::lightmap::{Atlas, LIGHT_STYLE_PATTERNS, StyleAtlas, light_style_pattern};

const TICKS: usize = 3000;
const RESET_AT: usize = 1700;

fn light_style_map() -> Option<PathBuf> {
    let path = std::env::var_os("BH_LIGHT_STYLE_MAP")
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../maps/bhop_mist_4.bsp"));
    if path.is_file() {
        return Some(path);
    }
    eprintln!("SKIP: {} is unavailable (set BH_LIGHT_STYLE_MAP)", path.display());
    None
}

/// The refresh as it was: every entity's class lowercased, each light's state looked up in effect_states().
fn reference_levels(game: &Game) -> ([f32; 64], HashMap<usize, [f32; 3]>) {
    let mut values = [256.0 / 264.0; 64];
    for (i, p) in LIGHT_STYLE_PATTERNS.iter().enumerate() {
        values[i] = light_style_pattern(p);
    }
    values[63] = 0.;
    let enabled = game.effect_states().into_iter().collect::<HashMap<_, _>>();
    let mut levels: HashMap<usize, [f32; 3]> = HashMap::new();
    for (index, e) in game.entities.iter().enumerate() {
        if !matches!(e.classname().to_ascii_lowercase().as_str(), "light" | "light_spot") {
            continue;
        }
        let style = e.int("style");
        if !(32..64).contains(&style) || e.get("targetname").is_none() {
            continue;
        }
        let preset = e.int("defaultstyle");
        let pattern = e.get("pattern").filter(|p| !p.is_empty()).unwrap_or_else(|| {
            LIGHT_STYLE_PATTERNS.get(preset.max(0) as usize).copied().unwrap_or("m")
        });
        let lit = light_style_pattern(pattern);
        let starts_on = e.int("spawnflags") & 1 == 0;
        let on = enabled.get(&index).copied().unwrap_or(starts_on);
        let level = levels.entry(style as usize).or_default();
        level[0] = level[0].max(if on { lit } else { 0. });
        level[1] = level[1].max(if starts_on { lit } else { 0. });
        level[2] = level[2].max(lit);
    }
    for (&style, level) in &levels {
        values[style] = level[0];
    }
    (values, levels)
}

/// What glTexSubImage2D with GL_UNPACK_ROW_LENGTH = width does with one rectangle of the atlas.
fn copy_rect(texture: &mut [u8], atlas: &[u8], width: u32, [x, y, w, h]: [u32; 4]) {
    for row in y..y + h {
        let at = ((row * width + x) * 4) as usize..((row * width + x + w) * 4) as usize;
        texture[at.clone()].copy_from_slice(&atlas[at]);
    }
}

#[test]
fn switched_lights_leave_the_same_lightmap_bytes() {
    let Some(path) = light_style_map() else { return };
    let bsp = bunnyhop_core::parse_bsp(&std::fs::read(&path).unwrap()).unwrap();
    let mut reference_styles = StyleAtlas::new(&bsp).expect("the map has styled faces");
    unsafe {
        let c = bh_create();
        let name = CString::new(path.to_str().unwrap()).unwrap();
        assert_eq!(bh_load_map(c, name.as_ptr(), ptr::null()), 1);
        let loaded = &(*c).map.as_ref().unwrap().mesh.lightmap;
        let mut reference = Atlas {
            width: loaded.width,
            height: loaded.height,
            rgba: loaded.rgba.clone(),
            hdr: loaded.hdr,
            scale: loaded.scale,
        };
        let mut image = BhImage::default();
        assert_eq!(bh_lightmap(c, &mut image), 1);
        let mut texture = std::slice::from_raw_parts(image.rgba, image.byte_count).to_vec();
        reference_styles.apply(&mut reference, &reference_levels(&(*c).map.as_ref().unwrap().game).0);
        assert!(texture == reference.rgba);
        let (mut updates, mut partial, mut model_only, mut upload_texels, mut upload_calls) = (0, 0, 0, 0, 0);
        let mut seen_values = Vec::<[f32; 64]>::new();
        for tick in 0..TICKS {
            if tick == RESET_AT {
                assert_eq!(bh_reset(c), 1);
            }
            let mut state = BhState::default();
            assert_eq!(bh_step(c, &BhCmd::default(), &mut state), 1);
            let (mut rects, mut rect_count) = (ptr::null::<u32>(), usize::MAX);
            let changed = bh_lightmap_update_rects(c, &mut image, &mut rects, &mut rect_count);
            assert!(changed >= 0);
            let map = (*c).map.as_ref().unwrap();
            let (values, levels) = reference_levels(&map.game);
            let recomposed = reference_styles.apply(&mut reference, &values);
            assert_eq!(changed == 1, recomposed, "tick {tick}: update and full recompose disagree");
            if changed == 1 {
                updates += 1;
                let atlas = std::slice::from_raw_parts(image.rgba, image.byte_count);
                let changed_rects =
                    if rect_count == 0 { &[][..] } else { std::slice::from_raw_parts(rects, rect_count * 4) };
                let mut uploaded_texels = 0;
                for rect in changed_rects.chunks_exact(4) {
                    let [x, y, w, h] = [rect[0], rect[1], rect[2], rect[3]];
                    assert!(w > 0 && h > 0 && x + w <= image.width && y + h <= image.height);
                    copy_rect(&mut texture, atlas, image.width, [x, y, w, h]);
                    uploaded_texels += (w * h) as usize;
                }
                if changed_rects.is_empty() {
                    model_only += 1;
                } else if uploaded_texels < (image.width * image.height) as usize {
                    partial += 1;
                }
                upload_texels += uploaded_texels;
                upload_calls += changed_rects.len() / 4;
                if !seen_values.contains(&values) {
                    seen_values.push(values);
                }
            }
            assert!(texture == reference.rgba, "tick {tick}: texture bytes differ from a full recompose");
            assert!(map.mesh.lightmap.rgba == reference.rgba, "tick {tick}: atlas differs from a full recompose");
            let lighting = map.mesh.lighting.as_ref().unwrap();
            for (&style, level) in &levels {
                assert_eq!(lighting.style_light[style], (level[0] - level[1]).max(0.), "tick {tick} style {style}");
                assert_eq!(lighting.style_full[style], (level[2] - level[1]).max(0.), "tick {tick} style {style}");
            }
        }
        eprintln!(
            "{updates} updates ({partial} partial, {model_only} models only), {} light states; \
             {} KB each of {} KB, {} uploads each",
            seen_values.len(),
            upload_texels * 4 / 1024 / updates.max(1),
            image.byte_count / 1024,
            upload_calls as f64 / updates.max(1) as f64
        );
        assert!(updates >= 10, "the map's light should switch several times in {TICKS} ticks");
        assert!(seen_values.len() >= 2);
        assert!(partial > 0, "a switch should touch only part of the atlas");
        bh_destroy(c);
    }
}

#[test]
fn changed_rects_bring_a_copy_up_to_date() {
    const WIDTH: u32 = 6;
    const HEIGHT: usize = 40;
    let stride = WIDTH as usize * 4;
    let mut atlas: Vec<u8> = (0..stride * HEIGHT).map(|i| i as u8).collect();
    let mut handed_out = HandedOutAtlas::default();
    handed_out.hand_out_changed_rects(&atlas, WIDTH);
    assert_eq!(handed_out.rects, [0, 0, WIDTH, HEIGHT as u32]);
    handed_out.hand_out_changed_rects(&atlas, WIDTH);
    assert!(handed_out.rects.is_empty());
    let mut texture = atlas.clone();
    // (row, texel) pairs changed together, and the rectangles that should come out.
    let changes: [&[(usize, usize)]; 5] = [
        &[(2, 1)],
        &[(6, 0), (11, 5)],
        &[(0, 3), (39, 2)],
        &[(3, 4), (30, 1), (31, 2), (33, 2)],
        &[(20, 5), (25, 5)],
    ];
    let expected: [&[u32]; 5] = [
        &[1, 2, 1, 1],
        &[0, 6, 6, 6],
        &[3, 0, 1, 1, 2, 39, 1, 1],
        &[4, 3, 1, 1, 1, 30, 2, 4],
        &[5, 20, 1, 6],
    ];
    for (texels, rects) in changes.iter().zip(expected) {
        for &(row, texel) in texels.iter() {
            atlas[row * stride + texel * 4 + 1] ^= 0x5a;
        }
        handed_out.hand_out_changed_rects(&atlas, WIDTH);
        assert_eq!(handed_out.rects, rects);
        for rect in handed_out.rects.chunks_exact(4) {
            copy_rect(&mut texture, &atlas, WIDTH, [rect[0], rect[1], rect[2], rect[3]]);
        }
        assert_eq!(texture, atlas);
    }
}
