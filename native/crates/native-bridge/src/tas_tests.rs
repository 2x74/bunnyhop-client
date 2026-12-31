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
