//! Switchable lights through bh_lightmap_update_rects: a texture kept up to date from only the reported rectangles
//! holds the same bytes, and models the same style levels, as recomposing the whole atlas from every entity each
//! frame did. The map is bhop_mist_4, whose logic blinks a light about twice a second, from BH_LIGHT_STYLE_MAP or
//! maps/; bhop_asylum and kz_bhop_indiana blink theirs more often over more faces.
use super::*;
use crate::assets::bh_lightmap_update_rects;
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
        reference_styles.recompose_all(&mut reference, &reference_levels(&(*c).map.as_ref().unwrap().game).0);
        assert!(texture == reference.rgba);
        let (mut updates, mut partial, mut model_only, mut upload_texels, mut upload_calls) = (0, 0, 0, 0, 0);
        let mut seen_values = Vec::<[f32; 64]>::new();
        let mut pending = None;
        for tick in 0..TICKS {
            if tick == RESET_AT {
                assert_eq!(bh_reset(c), 1);
            }
            let mut state = BhState::default();
            assert_eq!(bh_step(c, &BhCmd::default(), &mut state), 1);
            let (mut rects, mut rect_count) = (ptr::null::<u32>(), usize::MAX);
            // A step or reset can intervene between preparation and the draw. Read only the prior update.
            if let Some(prior) = pending.take() {
                assert_eq!(crate::assets::bh_lightmap_last_rects(c, &mut image, &mut rects, &mut rect_count), 1);
                assert!(std::slice::from_raw_parts(image.rgba, image.byte_count) == reference.rgba);
                let list = std::slice::from_raw_parts(rects, rect_count * 4);
                assert!(list == prior);
            }
            let changed = bh_lightmap_update_rects(c, &mut image, &mut rects, &mut rect_count);
            assert!(changed >= 0);
            let map = (*c).map.as_ref().unwrap();
            let (values, levels) = reference_levels(&map.game);
            let recomposed = reference_styles.recompose_all(&mut reference, &values);
            assert_eq!(changed == 1, recomposed, "tick {tick}: update and full recompose disagree");
            if changed == 1 {
                updates += 1;
                let atlas = std::slice::from_raw_parts(image.rgba, image.byte_count);
                let changed_rects =
                    if rect_count == 0 { &[][..] } else { std::slice::from_raw_parts(rects, rect_count * 4) };
                pending = Some(changed_rects.to_vec());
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
fn every_switch_transition_keeps_exact_bytes_and_rectangles() {
    let Some(path) = std::env::var_os("BH_ALL_SWITCH_MAP") else { return };
    let bsp = bunnyhop_core::parse_bsp(&std::fs::read(&path).unwrap()).unwrap();
    let mut normal = StyleAtlas::new(&bsp).unwrap();
    let mut cached = StyleAtlas::new(&bsp).unwrap();
    unsafe {
        let c = bh_create();
        let name = CString::new(path.to_str().unwrap()).unwrap();
        assert_eq!(bh_load_map(c, name.as_ptr(), ptr::null()), 1);
        let map = (*c).map.as_ref().unwrap();
        let loaded = &map.mesh.lightmap;
        let atlas = || Atlas {
            width: loaded.width,
            height: loaded.height,
            hdr: loaded.hdr,
            scale: loaded.scale,
            rgba: loaded.rgba.clone(),
        };
        let mut plain = atlas();
        let mut fast = atlas();
        let mut gpu = loaded.rgba.clone();
        let (initial, levels) = reference_levels(&map.game);
        let mut ids: Vec<usize> = levels.keys().copied().collect();
        ids.sort_unstable();
        assert!(ids.len() <= 6);
        let on = std::array::from_fn(|i| levels.get(&i).map(|v| v[2]));
        let start = std::time::Instant::now();
        let bytes = cached.prepare_switches(&initial, &on, loaded.hdr);
        let took = start.elapsed();
        let (width, height, hdr) = (loaded.width, loaded.height, loaded.hdr);
        eprintln!("{width}x{height} hdr={hdr} styles={ids:?} bytes={bytes} prepare={took:?}");
        assert!(bytes > 0 && bytes <= 16 * 1024 * 1024);
        let values = |state: usize| {
            let mut v = initial;
            for (bit, &style) in ids.iter().enumerate() {
                v[style] = if state & (1 << bit) == 0 { 0. } else { on[style].unwrap() };
            }
            v
        };
        // Compare each state with the original independent per-sample compositor, including every gutter.
        let mut reference = atlas();
        let mut oracle = StyleAtlas::new(&bsp).unwrap();
        let mut check = |v: &[f32; 64]| {
            let changed = normal.apply(&mut plain, v);
            assert_eq!(cached.apply(&mut fast, v), changed);
            assert_eq!(cached.changed_rects(), normal.changed_rects());
            if changed {
                for &rect in cached.changed_rects() {
                    copy_rect(&mut gpu, &fast.rgba, fast.width, rect);
                }
            }
            assert!(fast.rgba == plain.rgba);
            assert!(gpu == plain.rgba);
        };
        let states = 1 << ids.len();
        for state in 0..states {
            let v = values(state);
            assert!(oracle.recompose_all(&mut reference, &v));
            let mut simple = StyleAtlas::new(&bsp).unwrap();
            let mut copy = atlas();
            assert!(simple.apply(&mut copy, &v));
            assert!(copy.rgba == reference.rgba, "uncached reference failed at state {state}");
        }
        for from in 0..states {
            for to in 0..states {
                check(&values(from));
                check(&values(to));
            }
        }
        let mut varied = initial;
        for value in [0.25, 0.5, -1., f32::NAN, f32::INFINITY] {
            varied[ids[0]] = value;
            check(&varied);
            check(&initial);
        }
        varied[0] = 0.77;
        check(&varied);
        check(&initial);
        let mut image = BhImage::default();
        assert_eq!(bh_lightmap(c, &mut image), 1);
        assert_eq!(crate::assets::bh_lightmap_has_switch_cache(c), 1);
        eprintln!("{states} states, {} transitions and fallback passed", states * states);
        bh_destroy(c);
    }
}
