//! Practice in Normal → Segmented (web session.ts practiceRestored, attempt.ts submitSegmentedProblem): a Normal
//! attempt whose practice teleports follow their checkpoints' paths records exactly what a Segmented attempt with
//! the same commands and loads records, apart from the header's style.
use super::*;

const COURSE: [(u32, u32); 3] = [(0, 20), (1000, 10), (2000, 5)];

unsafe fn step(ctx: *mut BhContext, from: u32, count: u32) {
    unsafe {
        for tick in from..from + count {
            let command = BhCmd {
                forward: 450.0,
                yaw: (tick % 360) as f32,
                buttons: 8,
                ..BhCmd::default()
            };
            let look = BhLookSampleV2 {
                base: tick as f64,
                k: 0.022,
                epoch: tick,
                frames: 1,
                ..BhLookSampleV2::default()
            };
            assert_eq!(bh_step_look_v2(ctx, &command, &look, &mut BhState::default()), 1);
        }
    }
}

unsafe fn begin(fixture: &Fixture, style: &CStr) -> *mut BhContext {
    let path = prop_fixture(fixture);
    unsafe {
        let ctx = bh_create();
        assert_eq!(bh_load_map(ctx, path.as_ptr(), fixture.root().as_ptr()), 1);
        let options = BhRunOptions {
            rules: 2,
            ..BhRunOptions::default()
        };
        assert_eq!(bh_run_configure(ctx, &options, timer_zones().as_ptr(), 2), 1);
        assert_eq!(bh_style_set(ctx, style.as_ptr()), 1);
        let begun = bh_record_begin(ctx, ptr::null(), style.as_ptr(), c"test".as_ptr(), 10);
        assert_eq!(begun, 1, "{}", error(ctx));
        ctx
    }
}

unsafe fn error(ctx: *mut BhContext) -> String {
    unsafe { CStr::from_ptr(bh_last_error(ctx)).to_string_lossy().into_owned() }
}

/// Loads `handle`: a Segmented load, or a practice teleport that should follow the path.
unsafe fn load(ctx: *mut BhContext, handle: u32, segmented: bool) -> bool {
    unsafe {
        let mut followed = 0;
        let ok = if segmented {
            bh_segment_restore(ctx, handle, &mut BhCmd::default(), &mut BhSnapshot::default())
        } else {
            bh_practice_restore_v2(ctx, handle, 1, &mut BhCmd::default(), &mut BhSnapshot::default(), &mut followed)
        };
        assert_eq!(ok, 1, "{}", error(ctx));
        segmented || followed == 1
    }
}

unsafe fn run_to_finish(ctx: *mut BhContext) {
    unsafe {
        let command = BhCmd {
            forward: 450.0,
            buttons: 8,
            ..BhCmd::default()
        };
        let mut run = BhRunState::default();
        for _ in 0..1000 {
            assert_eq!(bh_step(ctx, &command, &mut BhState::default()), 1);
            assert_eq!(bh_run_state(ctx, &mut run), 1);
            if run.status == 2 {
                break;
            }
        }
        assert_eq!(run.status, 2, "the course must finish");
        assert_eq!(bh_record_end(ctx), 1);
    }
}

/// The scripted session: two saves, a load back to the first, then to the second (saved before that load, so the
/// final path is the first 30 ticks and one load).
unsafe fn session(ctx: *mut BhContext, segmented: bool, tainted: u32) {
    unsafe {
        step(ctx, COURSE[0].0, COURSE[0].1);
        let a = bh_practice_save_v2(ctx, 19.0, 0.0, tainted);
        assert_ne!(a, 0, "{}", error(ctx));
        step(ctx, COURSE[1].0, COURSE[1].1);
        assert_eq!(bh_record_cosmetic(ctx, 7), 1);
        let b = bh_practice_save_v2(ctx, 9.0, -3.0, tainted);
        assert!(load(ctx, a, segmented));
        step(ctx, COURSE[2].0, COURSE[2].1);
        assert!(load(ctx, b, segmented));
        run_to_finish(ctx);
    }
}

fn completed(ctx: *mut BhContext) -> recording::ReplayData {
    unsafe { (*ctx).map.as_ref().unwrap().completed_record.clone().unwrap() }
}

unsafe fn segmented_state(ctx: *mut BhContext) -> BhPracticeSegmented {
    let mut out = BhPracticeSegmented::default();
    unsafe { assert_eq!(bh_practice_segmented(ctx, &mut out), 1) };
    out
}

unsafe fn written(ctx: *mut BhContext, fixture: &Fixture) -> Option<Vec<u8>> {
    let path = CString::new(fixture.0.join("practice-segmented.bhr").to_str().unwrap()).unwrap();
    let mut bytes = ptr::null();
    let mut count = 0;
    unsafe {
        if bh_record_write_segmented_bhr_bytes(ctx, path.as_ptr(), &mut bytes, &mut count) != 1 {
            eprintln!("not written: {}", error(ctx));
            return None;
        }
        Some(std::slice::from_raw_parts(bytes, count).to_vec())
    }
}

#[test]
fn practice_loads_in_normal_record_the_segmented_replay_byte_for_byte() {
    let fixture = Fixture::new();
    unsafe {
        let normal = begin(&fixture, c"autohop");
        session(normal, false, 0);
        let state = segmented_state(normal);
        assert_eq!((state.loads, state.tainted, state.ready), (1, 0, 1));
        let practice = completed(normal);
        let bytes = written(normal, &fixture).expect("a ready attempt writes its Segmented replay");

        let seg = begin(&fixture, c"segmented");
        session(seg, true, 0);
        let mut reference = completed(seg);
        // The only difference: when it was recorded.
        reference.header["recordedAt"] = practice.header["recordedAt"].clone();
        let mut relabelled = practice.clone();
        relabelled.header["style"] = "segmented".into();
        assert_eq!(relabelled.encode_raw().unwrap(), reference.encode_raw().unwrap());
        assert_eq!(practice.header["style"], "autohop");
        assert!(!bytes.is_empty());
        let file = fixture.0.join("practice-segmented.bhr");
        let decoded = replay::Decoded::load(&file).expect("the written replay decodes");
        assert_eq!(decoded.style, "segmented");
        assert_eq!(decoded.segments.len(), 1);
        bh_destroy(normal);
        bh_destroy(seg);
    }
}

#[test]
fn a_tainted_path_a_speed_reset_or_noclip_after_the_last_load_never_goes_to_segmented() {
    let fixture = Fixture::new();
    unsafe {
        // A checkpoint saved in an attempt that can't count taints every recording that follows it.
        let tainted = begin(&fixture, c"autohop");
        session(tainted, false, 1);
        let state = segmented_state(tainted);
        assert_eq!((state.loads, state.tainted, state.ready), (1, 1, 0));
        assert!(written(tainted, &fixture).is_none());
        bh_destroy(tainted);

        // A teleport that doesn't follow (Keep speed off): the recording ends, as before.
        let reset = begin(&fixture, c"autohop");
        step(reset, 0, 20);
        let a = bh_practice_save_v2(reset, 0.0, 0.0, 0);
        step(reset, 1000, 5);
        let mut followed = 7;
        let mut view = BhCmd::default();
        let mut snapshot = BhSnapshot::default();
        assert_eq!(bh_practice_restore_v2(reset, a, 0, &mut view, &mut snapshot, &mut followed), 1);
        assert_eq!(followed, 0);
        run_to_finish(reset);
        assert_eq!(segmented_state(reset).ready, 0);
        bh_destroy(reset);

        // Noclip after the last load: the recording stops there.
        let noclip = begin(&fixture, c"autohop");
        step(noclip, 0, 20);
        let a = bh_practice_save_v2(noclip, 0.0, 0.0, 0);
        step(noclip, 1000, 5);
        assert!(load(noclip, a, false));
        assert_eq!(bh_practice_enter(noclip, 1), 1);
        run_to_finish(noclip);
        assert_eq!(segmented_state(noclip).ready, 0);
        // ...and a checkpoint saved during it has no path to follow.
        let after = bh_practice_save_v2(noclip, 0.0, 0.0, 0);
        assert_ne!(after, 0);
        assert!(!load(noclip, after, false));
        // A load of a path saved before the noclip takes the run back (web: the load drops the noclipped stretch).
        assert!(load(noclip, a, false));
        run_to_finish(noclip);
        assert_eq!(segmented_state(noclip).ready, 1);
        bh_destroy(noclip);
    }
}

#[test]
fn a_clean_run_has_no_loads_and_other_styles_never_follow_paths() {
    let fixture = Fixture::new();
    unsafe {
        let clean = begin(&fixture, c"autohop");
        step(clean, 0, 20);
        assert_ne!(bh_practice_save_v2(clean, 0.0, 0.0, 0), 0);
        run_to_finish(clean);
        let state = segmented_state(clean);
        assert_eq!((state.loads, state.ready), (0, 0));
        bh_destroy(clean);

        let sideways = begin(&fixture, c"sideways");
        step(sideways, 0, 20);
        let a = bh_practice_save_v2(sideways, 0.0, 0.0, 0);
        step(sideways, 1000, 5);
        assert!(!load(sideways, a, false));
        assert!(!(*sideways).map.as_ref().unwrap().path_logging);
        bh_destroy(sideways);
    }
}

#[test]
fn a_restart_keeps_only_the_ticks_a_checkpoint_still_needs() {
    let fixture = Fixture::new();
    unsafe {
        let ctx = begin(&fixture, c"autohop");
        step(ctx, 0, 30);
        let held = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        step(ctx, 1000, 40);
        let ticks = |ctx: *mut BhContext| (*ctx).map.as_ref().unwrap().segments.logged();
        // A Normal attempt's ticks go into the log only at a save.
        assert_eq!(ticks(ctx), 30);
        let options = BhRunOptions {
            rules: 2,
            ..BhRunOptions::default()
        };
        let restart = |ctx: *mut BhContext| {
            assert_eq!(bh_record_end(ctx), 1);
            assert_eq!(bh_reset(ctx), 1);
            assert_eq!(bh_run_configure(ctx, &options, timer_zones().as_ptr(), 2), 1);
            assert_eq!(bh_record_begin(ctx, ptr::null(), c"autohop".as_ptr(), c"test".as_ptr(), 10), 1);
        };
        restart(ctx);
        // The checkpoint's 30 ticks stay.
        assert_eq!(ticks(ctx), 30);
        step(ctx, 2000, 10);
        assert!(load(ctx, held, false));
        assert_eq!(bh_practice_free(ctx, held), 1);
        restart(ctx);
        assert_eq!(ticks(ctx), 0);
        bh_destroy(ctx);
    }
}

#[test]
fn a_normal_checkpoint_never_continues_a_segmented_attempt() {
    let fixture = Fixture::new();
    unsafe {
        // Segmented selected, a bonus runs as Normal: a checkpoint saved there has a Normal path.
        let ctx = begin(&fixture, c"autohop");
        step(ctx, 0, 20);
        let bonus = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        assert_ne!(bonus, 0);
        assert!((*ctx).map.as_ref().unwrap().checkpoints[bonus as usize - 1].as_ref().unwrap().segment.is_some());
        // A clean Segmented attempt on the main track.
        assert_eq!(bh_record_end(ctx), 1);
        assert_eq!(bh_reset(ctx), 1);
        let options = BhRunOptions {
            rules: 2,
            ..BhRunOptions::default()
        };
        assert_eq!(bh_run_configure(ctx, &options, timer_zones().as_ptr(), 2), 1);
        assert_eq!(bh_style_set(ctx, c"segmented".as_ptr()), 1);
        assert_eq!(bh_record_begin(ctx, ptr::null(), c"segmented".as_ptr(), c"test".as_ptr(), 10), 1);
        step(ctx, 0, 5);
        assert_eq!(bh_segment_loads(ctx), 0);
        let before = (*ctx).map.as_ref().unwrap().game.snapshot_bytes();
        let restored = bh_segment_restore(ctx, bonus, &mut BhCmd::default(), &mut BhSnapshot::default());
        assert_eq!(restored, 0);
        assert!(error(ctx).contains("saved in practice"), "{}", error(ctx));
        // Nothing changed: still the same clean Segmented attempt, without a load.
        let m = (*ctx).map.as_ref().unwrap();
        assert_eq!(m.game.snapshot_bytes(), before);
        assert_eq!(m.filter.id, "segmented");
        assert_eq!(m.recorder.as_ref().unwrap().data.commands.len(), 5);
        assert_eq!(bh_segment_loads(ctx), 0);
        bh_destroy(ctx);
    }
}

unsafe fn restart(ctx: *mut BhContext, style: &CStr) {
    let options = BhRunOptions {
        rules: 2,
        ..BhRunOptions::default()
    };
    unsafe {
        assert_eq!(bh_record_end(ctx), 1);
        assert_eq!(bh_reset(ctx), 1);
        assert_eq!(bh_run_configure(ctx, &options, timer_zones().as_ptr(), 2), 1);
        assert_eq!(bh_style_set(ctx, style.as_ptr()), 1);
        assert_eq!(bh_record_begin(ctx, ptr::null(), style.as_ptr(), c"test".as_ptr(), 10), 1);
    }
}

fn history(ctx: *mut BhContext) -> &'static mut segments::History {
    unsafe { &mut (*ctx).map.as_mut().unwrap().segments }
}

#[test]
fn an_ordinary_normal_attempt_logs_nothing_and_a_save_pays_for_its_ticks() {
    let fixture = Fixture::new();
    unsafe {
        let ctx = begin(&fixture, c"autohop");
        step(ctx, 0, 30);
        assert_eq!(bh_record_cosmetic(ctx, 4), 1);
        step(ctx, 1000, 30);
        assert_eq!(history(ctx).logged(), 0);
        // A save copies the attempt's ticks into the log and counts them; one more at the same tick adds none.
        let first = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        let second = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        assert_eq!(history(ctx).logged(), 60);
        let m = (*ctx).map.as_ref().unwrap();
        let bytes = |handle: u32| m.checkpoints[handle as usize - 1].as_ref().unwrap().bytes;
        assert_eq!(bytes(first) - bytes(second), 60 * segments::TICK_BYTES);
        bh_destroy(ctx);
    }
}

#[test]
fn a_normal_attempt_past_the_log_limit_never_fills_or_clears_it() {
    let fixture = Fixture::new();
    unsafe {
        let ctx = begin(&fixture, c"segmented");
        step(ctx, 0, 20);
        let segmented = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        assert_ne!(segmented, 0);
        assert_eq!(history(ctx).logged(), 20);
        history(ctx).limit = Some(50);
        // A Normal attempt longer than the log can still take: its save keeps no path, and the log stays usable.
        restart(ctx, c"autohop");
        step(ctx, 0, 40);
        let normal = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        assert_ne!(normal, 0, "{}", error(ctx));
        assert!((*ctx).map.as_ref().unwrap().checkpoints[normal as usize - 1].as_ref().unwrap().segment.is_none());
        assert!(!history(ctx).is_full());
        assert_eq!(history(ctx).logged(), 20);
        restart(ctx, c"segmented");
        step(ctx, 0, 3);
        assert_eq!(history(ctx).logged(), 23);
        assert!(load(ctx, segmented, true));
        assert_eq!(bh_segment_loads(ctx), 1);
        bh_destroy(ctx);
    }
}

fn cosmetic(ctx: *mut BhContext) -> Vec<(u32, u8)> {
    let m = unsafe { (*ctx).map.as_ref().unwrap() };
    let data = &m.recorder.as_ref().unwrap().data;
    data.cosmetic.iter().map(|event| (event.tick, event.kind)).collect()
}

#[test]
fn events_before_the_first_tick_follow_the_websites_log() {
    let fixture = Fixture::new();
    unsafe {
        // An attempt nobody saved a checkpoint in: a restart forgets its events (web SegmentLog.clear).
        let ctx = begin(&fixture, c"autohop");
        assert_eq!(bh_record_cosmetic(ctx, 1), 1);
        step(ctx, 0, 10);
        restart(ctx, c"sideways");
        assert_eq!(bh_record_cosmetic(ctx, 2), 1);
        restart(ctx, c"autohop");
        assert_eq!(bh_record_cosmetic(ctx, 3), 1);
        step(ctx, 0, 20);
        let held = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        step(ctx, 1000, 5);
        assert!(load(ctx, held, false));
        assert_eq!(cosmetic(ctx), [(0, 3)]);
        // While a checkpoint holds a path, every attempt's events before its first tick stay, in any style, and a
        // load shows them at tick 0, as the website does.
        restart(ctx, c"sideways");
        assert_eq!(bh_record_cosmetic(ctx, 4), 1);
        restart(ctx, c"autohop");
        assert_eq!(bh_record_cosmetic(ctx, 5), 1);
        step(ctx, 0, 3);
        assert!(load(ctx, held, false));
        assert_eq!(cosmetic(ctx), [(0, 3), (0, 4), (0, 5)]);
        bh_destroy(ctx);
    }
}

#[test]
fn a_teleport_that_fails_to_follow_changes_neither_the_path_nor_followed() {
    let fixture = Fixture::new();
    unsafe {
        let ctx = begin(&fixture, c"autohop");
        step(ctx, 0, 20);
        let first = bh_practice_save_v2(ctx, 0.0, 0.0, 0);
        step(ctx, 1000, 5);
        assert_ne!(bh_practice_save_v2(ctx, 0.0, 0.0, 0), 0);
        assert_eq!(history(ctx).path_ticks(), 25);
        // Ending the recording now fails (its file can't be written).
        let file = fixture.0.join("read-only.json");
        std::fs::write(&file, b"").unwrap();
        let read_only = std::fs::File::open(&file).unwrap();
        (*ctx).map.as_mut().unwrap().recorder.as_mut().unwrap().writer = Some(std::io::BufWriter::new(read_only));
        let mut followed = 7;
        let restored =
            bh_practice_restore_v2(ctx, first, 1, &mut BhCmd::default(), &mut BhSnapshot::default(), &mut followed);
        assert_eq!(restored, 0);
        assert_eq!(followed, 0);
        assert_eq!(history(ctx).path_ticks(), 25);
        bh_destroy(ctx);
    }
}
