//! A run started again without a restart (web session.ts keeps its recorder running past a finish): the recording
//! carries on after the finished replay is written, and the next finish is a replay of its own.
use super::*;

const FORWARD: f32 = 400.0;

struct Attempt {
    ctx: *mut BhContext,
    _fixture: Fixture,
}
impl Attempt {
    fn new(style: &CStr) -> Self {
        let fixture = Fixture::new();
        let path = prop_fixture(&fixture);
        unsafe {
            let ctx = bh_create();
            assert_eq!(bh_load_map(ctx, path.as_ptr(), fixture.root().as_ptr()), 1);
            let mut options = BhRunOptions::default();
            bh_default_run_options(&mut options);
            assert_eq!(bh_run_configure(ctx, &options, timer_zones().as_ptr(), 2), 1);
            assert_eq!(bh_style_set(ctx, style.as_ptr()), 1);
            let begun = bh_record_begin(ctx, ptr::null(), style.as_ptr(), c"test".as_ptr(), 100);
            assert_eq!(begun, 1);
            Self { ctx, _fixture: fixture }
        }
    }
    fn map(&mut self) -> &mut Map {
        unsafe { (*self.ctx).map.as_mut().unwrap() }
    }
    fn run(&self) -> BhRunState {
        let mut run = BhRunState::default();
        unsafe { assert_eq!(bh_run_state(self.ctx, &mut run), 1) };
        run
    }
    fn step(&self, forward: f32) {
        let command = BhCmd {
            forward,
            buttons: if forward > 0.0 { 8 } else if forward < 0.0 { 16 } else { 0 },
            ..BhCmd::default()
        };
        unsafe { assert_eq!(bh_step(self.ctx, &command, &mut BhState::default()), 1) };
    }
    fn go_until(&self, forward: f32, status: u32) {
        for _ in 0..6000 {
            self.step(forward);
            if self.run().status == status {
                return;
            }
        }
        panic!("the timer never reached status {status}");
    }
    fn end(&self) {
        unsafe { assert_eq!(bh_record_end(self.ctx), 1) };
    }
    fn resume(&self) -> bool {
        unsafe { bh_record_resume(self.ctx) == 1 }
    }
    fn completed(&mut self) -> recording::ReplayData {
        let mut data = self.map().completed_record.clone().expect("a finished recording");
        data.header["recordedAt"] = 0.into();
        data
    }
    /// Back into the start zone, standing, and through the course again.
    fn go_again(&self) {
        self.go_until(-FORWARD, 0);
        for _ in 0..200 {
            self.step(0.0);
        }
        self.go_until(FORWARD, 2);
    }
}
impl Drop for Attempt {
    fn drop(&mut self) {
        unsafe { bh_destroy(self.ctx) };
    }
}

#[test]
fn a_second_run_without_a_restart_has_a_replay_of_its_own() {
    let mut attempt = Attempt::new(c"autohop");
    attempt.go_until(FORWARD, 2);
    attempt.end();
    let first = attempt.completed();
    assert!(attempt.resume());
    assert_eq!(attempt.run().recording, 1);
    attempt.go_again();
    let run = attempt.run();
    attempt.end();
    let second = attempt.completed();
    assert!(second.start_tick > first.end_tick);
    assert_eq!((second.start_tick, second.end_tick), (run.start_tick, run.end_tick));
    assert_eq!(second.commands.len() as u32, run.end_tick);
    assert_eq!(run.total_commands, u64::from(run.end_tick));
    assert_eq!(run.recording_valid, 1);

    // The same replay as a recording that never stopped at the first finish, but for that finish's own state check,
    // which the website writes too.
    let mut unbroken = Attempt::new(c"autohop");
    unbroken.go_until(FORWARD, 2);
    unbroken.go_again();
    unbroken.end();
    let mut expected = unbroken.completed();
    let finish = first.checkpoints.last().unwrap().clone();
    let at = expected.checkpoints.partition_point(|cp| cp.tick < finish.tick);
    if expected.checkpoints[at].tick != finish.tick {
        expected.checkpoints.insert(at, finish);
    }
    assert_eq!(second.encode_raw().unwrap(), expected.encode_raw().unwrap());
}

#[test]
fn input_marks_go_on_after_a_finish() {
    let mut attempt = Attempt::new(c"autohop");
    let mut marks = BhRecordOptionsV29 {
        yaw_speed: 300.0,
        ..BhRecordOptionsV29::default()
    };
    unsafe { assert_eq!(bh_record_options_v29(attempt.ctx, &marks), 1) };
    attempt.go_until(FORWARD, 2);
    attempt.end();
    // Nothing records between the end and the resume.
    marks.null_binds = 1;
    unsafe { assert_eq!(bh_record_options_v29(attempt.ctx, &marks), 0) };
    assert!(attempt.resume());
    marks.timed_input = 1;
    unsafe { assert_eq!(bh_record_options_v29(attempt.ctx, &marks), 1) };
    attempt.go_again();
    attempt.end();
    let options = attempt.completed().options;
    assert_eq!((options.timed_input, options.null_binds, options.yaw_speed), (1, 1, 300.0));
}

#[test]
fn only_the_tick_of_the_finish_can_resume() {
    let mut attempt = Attempt::new(c"autohop");
    // Still recording: nothing to do.
    assert!(attempt.resume());
    attempt.go_until(FORWARD, 2);
    attempt.end();
    let finished = attempt.completed().encode_raw().unwrap();
    attempt.step(0.0);
    assert!(!attempt.resume(), "a tick is missing from this recording");
    assert_eq!(attempt.completed().encode_raw().unwrap(), finished);

    let practised = Attempt::new(c"autohop");
    practised.go_until(FORWARD, 2);
    practised.end();
    unsafe { assert_eq!(bh_practice_enter(practised.ctx, 0), 1) };
    assert!(!practised.resume());

    let unfinished = Attempt::new(c"autohop");
    unfinished.step(FORWARD);
    unfinished.end();
    assert!(!unfinished.resume());
}

#[test]
fn a_segmented_recording_goes_on_by_itself() {
    let mut attempt = Attempt::new(c"segmented");
    attempt.go_until(FORWARD, 2);
    attempt.end();
    assert!(attempt.resume());
    attempt.go_again();
    let run = attempt.run();
    attempt.end();
    assert_eq!(attempt.completed().end_tick, run.end_tick);
}
