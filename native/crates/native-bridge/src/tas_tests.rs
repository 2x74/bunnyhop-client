use super::*;

const MAX: BhTasOptions = BhTasOptions {
    mode: 0,
    ground: 1,
    edge: 1,
};

fn step(ctx: *mut BhContext, i: u32, mode: u32) -> BhCmd {
    let cmd = BhCmd {
        yaw: i as f32 / 3.0,
        forward: 450.0,
        buttons: if i < 30 { 8 } else { 10 },
        ..BhCmd::default()
    };
    unsafe {
        assert_eq!(
            bh_tas_step(
                ctx,
                &cmd,
                ptr::null(),
                &BhTasOptions { mode, ..MAX },
                &mut BhState::default()
            ),
            1
        );
        (*ctx).map().unwrap().last_command
    }
}

#[test]
fn tas_rewinds_world_timer_recording_and_keeps_abandoned_checkpoints() {
    let fixture = Fixture::new();
    let path = prop_fixture(&fixture);
    unsafe {
        let ctx = bh_create();
        assert_eq!(bh_load_map(ctx, path.as_ptr(), fixture.root().as_ptr()), 1);
        assert_eq!(
            bh_run_configure(ctx, &BhRunOptions::default(), timer_zones().as_ptr(), 2),
            1
        );
        assert_eq!(bh_style_set(ctx, c"tas".as_ptr()), 1);
        assert_eq!(
            bh_record_begin(ctx, ptr::null(), c"tas".as_ptr(), c"test".as_ptr(), 10),
            1
        );
        let mut frames = Vec::new();
        let mut saved = 0;
        for i in 0..205 {
            step(ctx, i, 0);
            if i == 150 {
                saved = bh_practice_save(ctx, 19.0, 0.0);
            }
            let m = (*ctx).map().unwrap();
            frames.push((m.game.snapshot_bytes(), m.timer.as_ref().unwrap().json(), m.record_hash));
        }
        assert_ne!(saved, 0);
        let mut view = BhTasView::default();
        for n in [204, 204, 201, 200, 152, 150, 101, 57] {
            assert_eq!(bh_tas_rewind(ctx, n, &mut view), 1);
            assert_eq!((view.prev.tick, view.curr.tick), (n - 1, n));
            let m = (*ctx).map().unwrap();
            let (bytes, timer, hash) = &frames[n as usize - 1];
            assert_eq!(&m.game.snapshot_bytes(), bytes);
            assert_eq!(&m.timer.as_ref().unwrap().json(), timer);
            assert_eq!(&m.record_hash, hash);
            let data = &m.recorder.as_ref().unwrap().data;
            assert_eq!((data.commands.len(), data.looks.len()), (n as usize, n as usize));
            assert!(data.segments.is_empty());
            assert!(data.checkpoints.iter().all(|c| c.tick <= n));
        }
        for i in 57..180 {
            step(ctx, i, 1);
        }
        assert_eq!(
            bh_segment_restore(ctx, saved, &mut BhCmd::default(), &mut BhSnapshot::default()),
            1
        );
        assert_eq!(bh_segment_loads(ctx), 1);
        assert_eq!(bh_tas_rewind(ctx, 125, &mut view), 1);
        assert_eq!(bh_segment_loads(ctx), 0);
        assert_eq!((*ctx).map().unwrap().game.snapshot_bytes(), frames[124].0);
        for i in 125..205 {
            step(ctx, i, 0);
        }
        assert_eq!((*ctx).map().unwrap().record_hash, frames[204].2);
        assert_eq!(bh_tas_rewind(ctx, 0, &mut view), 1);
        assert_eq!((*ctx).map().unwrap().record_hash, run::HASH_SEED);
        // Restarting can change the spawn. An older saved path then has no shared snapshot.
        assert_eq!(bh_reset(ctx), 1);
        assert_eq!(
            bh_record_begin(ctx, ptr::null(), c"tas".as_ptr(), c"test".as_ptr(), 10),
            1
        );
        step(ctx, 0, 0);
        assert_eq!(
            bh_segment_restore(ctx, saved, &mut BhCmd::default(), &mut BhSnapshot::default()),
            1
        );
        let (mut from, mut to) = (0, 0);
        assert_eq!(bh_tas_range(ctx, &mut from, &mut to), 1);
        assert_eq!((from, to), (151, 151));
        bh_destroy(ctx);
    }
}

#[test]
fn tas_only_accepts_its_own_live_attempt() {
    let fixture = Fixture::new();
    let path = prop_fixture(&fixture);
    unsafe {
        let ctx = bh_create();
        assert_eq!(bh_load_map(ctx, path.as_ptr(), fixture.root().as_ptr()), 1);
        assert_eq!(
            bh_run_configure(ctx, &BhRunOptions::default(), timer_zones().as_ptr(), 2),
            1
        );
        assert_eq!(bh_style_set(ctx, c"tas".as_ptr()), 1);
        assert_eq!(
            bh_record_begin(ctx, ptr::null(), c"tas".as_ptr(), c"test".as_ptr(), 100),
            1
        );
        step(ctx, 30, 0);
        let checkpoint = bh_practice_save(ctx, 0.0, 0.0);
        assert_ne!(checkpoint, 0);
        let mut offer = BhPracticeSegmented::default();
        assert_eq!(bh_practice_segmented(ctx, &mut offer), 1);
        assert_eq!(offer.ready, 0);
        for style in styles::IDS {
            if style == "tas" || style == "mobile" {
                continue;
            }
            let id = CString::new(style).unwrap();
            assert_eq!(bh_style_set(ctx, id.as_ptr()), 1);
            assert!((*ctx).map().unwrap().tas.is_none());
            if style == "segmented" {
                assert_eq!(bh_record_begin(ctx, ptr::null(), id.as_ptr(), c"test".as_ptr(), 100), 1);
                assert_eq!(
                    bh_segment_restore(ctx, checkpoint, &mut BhCmd::default(), &mut BhSnapshot::default()),
                    0
                );
            }
            let cmd = BhCmd {
                buttons: 2,
                ..BhCmd::default()
            };
            assert_eq!(bh_tas_step(ctx, &cmd, ptr::null(), &MAX, &mut BhState::default()), 0);
            assert_eq!(bh_tas_range(ctx, &mut 0, &mut 0), 0);
            assert_eq!(bh_tas_rewind(ctx, 0, &mut BhTasView::default()), 0);
            assert_eq!((*ctx).map().unwrap().game.tick, 0);
        }
        bh_destroy(ctx);
    }
}

// Website 4f7122aa7, TasRun.command on the verifier WASM. Include the view and buttons in the bytes:
// Keys only delays the view, Edge jump adds the jump at tick 80, and a manual turn must win over Max gain.
#[test]
#[ignore = "requires a downloaded bhop_bfur (BH_NATIVE_MAPS)"]
fn tas_bfur_web_commands() {
    let root = std::path::PathBuf::from(std::env::var_os("BH_NATIVE_MAPS").unwrap())
        .join("af51680e1184520b473062061fa429f1677339cae1cf025fd27903f5da2935b3");
    let path = |file: &str| CString::new(root.join(file).to_str().unwrap()).unwrap();
    let zones = [
        BhZone {
            mins: [4544., 1536., 513.031],
            maxs: [4864., 2048., 640.031],
            ..BhZone::default()
        },
        BhZone {
            kind: 1,
            mins: [11456., 1024., 513.031],
            maxs: [11968., 2560., 640.031],
            ..BhZone::default()
        },
    ];
    let mut bytes = Vec::new();
    unsafe {
        let ctx = bh_create();
        assert_eq!(
            bh_load_map(ctx, path("bhop_bfur.bsp").as_ptr(), path("content").as_ptr()),
            1
        );
        assert_eq!(bh_run_configure(ctx, &BhRunOptions::default(), zones.as_ptr(), 2), 1);
        assert_eq!(bh_style_set(ctx, c"tas".as_ptr()), 1);
        assert_eq!(bh_reset(ctx), 1);
        assert_eq!(bh_set_position(ctx, 4704., 1792., 512.03125, 0.), 1);
        assert_eq!(
            bh_record_begin(ctx, ptr::null(), c"tas".as_ptr(), c"test".as_ptr(), 100),
            1
        );
        for i in 0..3000u32 {
            let mut options = MAX;
            let mut key = BhCmd {
                forward: 450.,
                buttons: 8,
                ..BhCmd::default()
            };
            if i > 130 {
                key.buttons |= 2;
                key.yaw = ((i / 19 * 47 + i * 2) % 360) as f32;
                key.pitch = (i % 77) as f32 - 38.;
                match i % 80 {
                    0..=7 => {
                        key.side = 450.;
                        key.buttons |= 1024;
                    }
                    60..=65 => {
                        key.side = -450.;
                        key.buttons |= 512;
                    }
                    40..=47 => {
                        key.forward = -450.;
                        key.buttons = 16 | 2;
                    }
                    _ => {}
                }
                options = BhTasOptions {
                    mode: i / 300 % 3,
                    ground: i / 150 % 2,
                    edge: 0,
                };
            }
            assert_eq!(
                bh_tas_step(ctx, &key, ptr::null(), &options, &mut BhState::default()),
                1
            );
        }
        let data = &(*ctx).map().unwrap().recorder.as_ref().unwrap().data;
        assert_eq!(data.commands.len(), 3000);
        assert_eq!(data.commands[79].buttons, 8 | 2);
        for c in &data.commands {
            bytes.extend((c.forward as i16).to_le_bytes());
            bytes.extend((c.side as i16).to_le_bytes());
            bytes.extend(c.yaw.to_le_bytes());
            bytes.extend(c.pitch.to_le_bytes());
            bytes.extend(c.buttons.to_le_bytes());
        }
        bh_destroy(ctx);
    }
    assert_eq!(
        recording::sha(&bytes),
        "71712ee0af2bae9c9e8d4ca81162596a8bd3c99adfe34243cbf29ee2c478f277"
    );
}
