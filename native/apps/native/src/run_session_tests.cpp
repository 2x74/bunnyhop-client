#include "run_session.hpp"
#include "base64.hpp"
#include "practice_controller.hpp"
#include "practice_segmented.hpp"
#include "ghost_slots.hpp"
#include "replay_player.hpp"
#include "data_location.hpp"
#include "test_bsp.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <fstream>
#include <memory>

namespace {

std::string read(const std::filesystem::path &path) {
    std::ifstream file(path, std::ios::binary);
    assert(file);
    return {std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
}

void invalidation() {
    using Reset = native::RunHeartbeat::Reset;
    for (const auto reset : {Reset::range, Reset::start, Reset::generation}) {
        native::RunHeartbeat heartbeat;
        heartbeat.generation = 12;
        heartbeat.start = 7;
        heartbeat.upto = 400;
        heartbeat.hash = 123;
        heartbeat.paused = true;
        const auto previous_time = heartbeat.time;
        assert(heartbeat.invalidate(reset) == nlohmann::json({{"type", "reset"}}));
        assert(heartbeat.generation == 13);
        assert(heartbeat.start == (reset == Reset::generation ? 7u : 0u));
        assert(heartbeat.upto == (reset == Reset::range ? 0u : 400u));
        assert(heartbeat.hash == 123 && heartbeat.paused && heartbeat.time == previous_time);
        heartbeat.begin(24);
        assert(heartbeat.start == 24 && heartbeat.upto == 24);
        assert(heartbeat.hash == native::RunHeartbeat::initial_hash && !heartbeat.paused);
    }
}

void recording(const std::filesystem::path &root) {
    const auto map = root / "fixture.bsp";
    const auto bytes = native::test::make_bsp();
    std::ofstream(map, std::ios::binary).write(reinterpret_cast<const char *>(bytes.data()), bytes.size());
    const std::unique_ptr<BhContext, decltype(&bh_destroy)> core(bh_create(), bh_destroy);
    std::filesystem::create_directories(root / "models" / "fixture");
    const auto model = native::test::make_box_model();
    std::ofstream(root / "models" / "fixture" / "box.mdl", std::ios::binary)
            .write(reinterpret_cast<const char *>(model.data()), model.size());
    assert(core
           && bh_load_map(
                   core.get(), native::data_location::utf8(map).c_str(), native::data_location::utf8(root).c_str()
           ));
    BhRunOptions options{};
    bh_default_run_options(&options);
    const BhZone zones[] = {
            {0, 0, 0, {-100, -100, -10000}, {100, 100, 1000}}, {1, 0, 0, {150, -100, -10000}, {1000, 100, 1000}}
    };
    assert(bh_run_configure(core.get(), &options, zones, 2));
    assert(bh_reset(core.get()));
    assert(bh_set_position(core.get(), 10, 20, 65, 0));
    native::RunRecorder recorder;
    recorder.begin(core.get(), root, "fixture", "bunnyhop-native/test", "autohop", "player", {}, "");
    assert(recorder.input.active() && !recorder.ended);
    native::RunHeartbeat heartbeat;
    heartbeat.begin(0);
    uint32_t expected_hash = native::RunHeartbeat::initial_hash;
    uint32_t expected_upto = 0;
    BhRunState run{};
    for (unsigned tick = 0; tick < 1000 && run.status != 2; ++tick) {
        BhCmd command{};
        command.forward = 450;
        command.buttons = native::forward;
        command.yaw = 0;
        BhState state{};
        assert(bh_step(core.get(), &command, &state));
        assert(bh_run_state(core.get(), &run));
        if (tick % 13 != 0 && run.status != 2) continue;
        const auto length = uint32_t(run.total_commands);
        assert(bh_record_fold(core.get(), expected_hash, expected_upto, length, &expected_hash));
        expected_upto = length;
        heartbeat.paused = tick > 13;
        const auto event = heartbeat.fold(core.get(), run);
        char hex[9];
        std::snprintf(hex, sizeof(hex), "%08x", expected_hash);
        assert(event.at("hash") == hex && event.at("tick") == length);
        assert(event.at("paused") == heartbeat.paused && heartbeat.upto == length);
        heartbeat.sent(std::chrono::steady_clock::now());
        assert(!heartbeat.paused);
    }
    assert(run.status == 2);
    const auto written = recorder.write(core.get());
    const auto direct = root / "direct.bhr";
    assert(bh_record_write_bhr(core.get(), native::data_location::utf8(direct).c_str()));
    assert(read(native::data_location::from_utf8(recorder.path)) == read(direct));
    // The finish event sends the bytes the recorder wrote, exactly as they are on disk.
    assert(!written.empty() && written == read(direct));
    assert(recorder.finish_event(1, 1.234, "M").at("replayBase64") == "TQ==");
    assert(recorder.finish_event(1, 1.234, "Ma").at("replayBase64") == "TWE=");
    const auto event = recorder.finish_event(1, 1.234, "Man");
    assert(event.at("replayBase64") == "TWFu" && event.at("timeMs") == 1234 && event.at("track") == 1);
    native::GhostSlots ghosts;
    ghosts.toggle(nlohmann::json::object());
    for (unsigned slot = 0; slot < native::GhostSlots::slot_count; ++slot) {
        ghosts.load(core.get(), direct, slot);
        assert(ghosts.slots[slot].enabled && ghosts.slots[slot].handle);
    }
    ghosts.select_primary();
    assert(ghosts.handle == ghosts.slots[0].handle);
    assert(ghosts.control(core.get(), {{"action", "toggle"}, {"slot", 0}, {"enabled", false}}));
    assert(!ghosts.enabled && ghosts.slots[1].enabled);
    ghosts.clear_for_tutorial(core.get());
    assert(!ghosts.handle && !ghosts.enabled && !ghosts.slots[1].handle);
    native::ReplayMetadata metadata;
    assert(metadata.read(direct).at("map") == "fixture");
    native::ReplayPlayer viewer;
    viewer.session = native::ReplaySession::open(core.get(), direct, true);
    viewer.begin(direct);
    assert(viewer.active && !viewer.paused && viewer.speed == 1);
    native::Input camera_controls;
    viewer.action(native::ReplayControls::Action::end, 0, camera_controls);
    assert(viewer.paused && viewer.controls.take() == viewer.session.range.to);
    const auto pose = viewer.session.seek(core.get(), viewer.session.range.to);
    assert(pose.snapshot.player.tick == viewer.session.range.to);
    viewer.action(native::ReplayControls::Action::camera, pose.snapshot.player.tick, camera_controls);
    assert(viewer.camera.mode == "chase");
    assert(viewer.state(pose.snapshot.player.tick, run.seconds, .01).at("paused") == true);
    recorder.pending_capture = {"fixture.bhr", "fixture"};
    recorder.clear(true);
    assert(recorder.ended && recorder.path.empty() && !recorder.pending_capture);
    // Clearing replay/vault state does not alter the recording-input lifetime.
    assert(recorder.input.active());
}

}  // namespace

// A checkpoint load rewinds the recording; the rest of the run is written to a new replay with the load in it.
// Uses the map and floor model written by recording().
void segmented_load(const std::filesystem::path &root) {
    const auto map = root / "fixture.bsp";
    const std::unique_ptr<BhContext, decltype(&bh_destroy)> core(bh_create(), bh_destroy);
    assert(core
           && bh_load_map(
                   core.get(), native::data_location::utf8(map).c_str(), native::data_location::utf8(root).c_str()
           ));
    BhRunOptions options{};
    bh_default_run_options(&options);
    options.rules = 2;
    const BhZone zones[] = {
            {0, 0, 0, {-100, -100, -10000}, {100, 100, 1000}}, {1, 0, 0, {150, -100, -10000}, {1000, 100, 1000}}
    };
    assert(bh_run_configure(core.get(), &options, zones, 2));
    assert(bh_reset(core.get()));
    assert(bh_set_position(core.get(), 10, 20, 65, 0));
    native::RunRecorder recorder;
    recorder.begin(core.get(), root, "segmented", "bunnyhop-native/test", "segmented", "player", {}, "");
    assert(bh_segment_loads(core.get()) == 0);
    BhCmd forward{};
    forward.forward = 450;
    forward.buttons = native::forward;
    const BhCmd idle{};
    BhState state{};
    constexpr unsigned save_tick = 30, abandoned_ticks = 25;
    for (unsigned tick = 0; tick < save_tick; ++tick)
        assert(bh_step(core.get(), &forward, &state));
    const auto checkpoint = bh_practice_save(core.get(), 0, 0);
    assert(checkpoint);
    for (unsigned tick = 0; tick < abandoned_ticks; ++tick)
        assert(bh_step(core.get(), &idle, &state));
    const auto first_path = recorder.path;
    BhCmd view{};
    BhSnapshot snapshot{};
    assert(bh_segment_restore(core.get(), checkpoint, &view, &snapshot));
    assert(snapshot.player.tick == save_tick && bh_segment_loads(core.get()) == 1);
    recorder.resume_segment(core.get());
    assert(recorder.path != first_path && !recorder.ended);
    assert(native::data_location::from_utf8(recorder.path).parent_path() == root / "replays");
    assert(native::data_location::from_utf8(recorder.path).filename().string().starts_with("segmented-"));
    BhRunState run{};
    for (unsigned tick = 0; tick < 1000 && run.status != 2; ++tick) {
        assert(bh_step(core.get(), &forward, &state));
        assert(bh_run_state(core.get(), &run));
    }
    assert(run.status == 2);
    recorder.write(core.get());
    size_t size = 0;
    const char *header = bh_replay_header(core.get(), recorder.path.c_str(), &size);
    assert(header);
    const auto info = nlohmann::json::parse(header, header + size);
    assert(info.at("style") == "segmented" && info.at("segmentLoads") == 1);
    assert(info.at("segmentTicks") == nlohmann::json::array({save_tick}));
    assert(info.at("totalTicks") == run.total_commands);
}

// A Normal practice attempt whose teleport keeps the checkpoint's speed (practice_segmented.hpp): the recording goes
// back along the checkpoint's path as segmented_load's does, and the finish is offered for Segmented with the replay
// written as one. A teleport that clears the speed ends the recording, and nothing is offered. With a gun the finish
// isn't offered either, and its recording still ends at the finish.
void practice_to_segmented(const std::filesystem::path &root, bool keep_speed, bool gun = false) {
    const auto map = root / "fixture.bsp";
    const std::unique_ptr<BhContext, decltype(&bh_destroy)> core(bh_create(), bh_destroy);
    assert(core
           && bh_load_map(
                   core.get(), native::data_location::utf8(map).c_str(), native::data_location::utf8(root).c_str()
           ));
    BhRunOptions options{};
    bh_default_run_options(&options);
    options.rules = 2;
    const BhZone zones[] = {
            {0, 0, 0, {-100, -100, -10000}, {100, 100, 1000}}, {1, 0, 0, {150, -100, -10000}, {1000, 100, 1000}}
    };
    assert(bh_run_configure(core.get(), &options, zones, 2));
    assert(bh_reset(core.get()));
    assert(bh_set_position(core.get(), 10, 20, 65, 0));
    native::RunRecorder recorder;
    recorder.begin(core.get(), root, "practice", "bunnyhop-native/test", "autohop", "player", {}, "");
    native::PracticeController practice;
    practice.mode = true;
    practice.restart();
    BhCmd forward{};
    forward.forward = 450;
    forward.buttons = native::forward;
    const BhCmd idle{};
    BhState state{};
    constexpr unsigned save_tick = 30, abandoned_ticks = 25;
    for (unsigned tick = 0; tick < save_tick; ++tick)
        assert(bh_step(core.get(), &forward, &state));
    practice.save(core.get(), native::Input{}, "autohop", "autohop", 0);
    assert(practice.checkpoints.size() == 1);
    for (unsigned tick = 0; tick < abandoned_ticks; ++tick)
        assert(bh_step(core.get(), &idle, &state));
    const auto follow = native::teleport_follows(practice.checkpoints[0], keep_speed);
    assert(follow == keep_speed);
    const auto restored = practice.restore(core.get(), follow);
    assert(restored.followed == keep_speed);
    if (restored.followed) recorder.resume_segment(core.get());
    practice.restore_velocity(core.get(), keep_speed || restored.followed);
    BhRunState run{};
    for (unsigned tick = 0; tick < 1000 && run.status != 2; ++tick) {
        assert(bh_step(core.get(), &forward, &state));
        assert(bh_run_state(core.get(), &run));
    }
    assert(run.status == 2);
    native::PracticeSegmented offers;
    native::SegmentedReasons reasons;
    reasons.style = "autohop";
    reasons.gun = gun;
    native::SegmentedOffer details;
    details.path = recorder.path;
    details.seconds = run.seconds;
    const auto line = offers.finish(core.get(), reasons, details);
    // Nothing records past the finish.
    assert(!bh_record_cosmetic(core.get(), 1));
    if (gun) {
        assert(!line && !offers.offered());
        return;
    }
    if (!keep_speed) {
        assert(!line && !offers.offered());
        assert(!std::filesystem::exists(native::data_location::from_utf8(recorder.path)));
        return;
    }
    assert(line == native::PracticeSegmented::offer_line);
    // Until it's sent, the offer isn't in the replays folder's list.
    const auto replay = native::data_location::from_utf8(recorder.path);
    assert(!std::filesystem::exists(replay));
    auto offer = offers.take();
    assert(offer && offer->bytes == read(replay) && !offers.offered());
    size_t size = 0;
    const char *header = bh_replay_header(core.get(), recorder.path.c_str(), &size);
    assert(header);
    const auto info = nlohmann::json::parse(header, header + size);
    assert(info.at("style") == "segmented" && info.at("segmentLoads") == 1);
    assert(info.at("segmentTicks") == nlohmann::json::array({save_tick}));
    assert(info.at("totalTicks") == run.total_commands);
    // An offer a later finish replaces before it's sent takes its replay with it.
    details.path = recorder.next_path();
    assert(offers.finish(core.get(), reasons, details) && offers.offered());
    const auto unsent = native::PracticeSegmented::pending_path(details.path);
    assert(std::filesystem::exists(unsent));
    offers.replaced();
    assert(!offers.offered() && !std::filesystem::exists(unsent));
    // One a closed client never sent goes at the next start; the replays stay.
    std::ofstream(unsent, std::ios::binary) << "unsent";
    native::PracticeSegmented::remove_unsent(root / "replays");
    assert(!std::filesystem::exists(unsent) && std::filesystem::exists(replay));
}

// Segmented selected and a bonus played as Normal (client.cpp restart: a bonus track runs autohop): a checkpoint
// saved there has a Normal path. A teleport to it from a clean Segmented attempt on the main track is refused, as on
// the website, so the attempt never becomes a Normal run carrying a load (uploaded, then archived as a counted finish).
void normal_checkpoint_in_segmented(const std::filesystem::path &root) {
    const auto map = root / "fixture.bsp";
    const std::unique_ptr<BhContext, decltype(&bh_destroy)> core(bh_create(), bh_destroy);
    assert(core
           && bh_load_map(
                   core.get(), native::data_location::utf8(map).c_str(), native::data_location::utf8(root).c_str()
           ));
    BhRunOptions options{};
    bh_default_run_options(&options);
    options.rules = 2;
    const BhZone zones[] = {
            {0, 0, 0, {-100, -100, -10000}, {100, 100, 1000}}, {1, 0, 0, {150, -100, -10000}, {1000, 100, 1000}}
    };
    const auto restart = [&](native::RunRecorder &recorder, const char *style) {
        assert(bh_run_configure(core.get(), &options, zones, 2));
        assert(bh_reset(core.get()));
        assert(bh_set_position(core.get(), 10, 20, 65, 0));
        recorder.begin(core.get(), root, "bonus-cp", "bunnyhop-native/test", style, "player", {}, "");
    };
    native::RunRecorder recorder;
    native::PracticeController practice;
    restart(recorder, "autohop");
    practice.restart();
    BhCmd forward{};
    forward.forward = 450;
    forward.buttons = native::forward;
    BhState state{};
    constexpr unsigned save_tick = 30;
    for (unsigned tick = 0; tick < save_tick; ++tick)
        assert(bh_step(core.get(), &forward, &state));
    practice.save(core.get(), native::Input{}, "segmented", "autohop", 1);
    recorder.clear(false);
    restart(recorder, "segmented");
    practice.restart();
    practice.segment_status(bh_segment_loads(core.get()));
    assert(practice.segmented && practice.counts());
    bool refused = false;
    try {
        practice.restore(core.get());
    } catch (const std::runtime_error &error) {
        refused = std::string(error.what()).find("saved in practice") != std::string::npos;
    }
    assert(refused);
    practice.segment_status(bh_segment_loads(core.get()));
    assert(practice.segmented && practice.segment_loads == 0);
    BhRunState run{};
    for (unsigned tick = 0; tick < 1000 && run.status != 2; ++tick) {
        assert(bh_step(core.get(), &forward, &state));
        assert(bh_run_state(core.get(), &run));
    }
    assert(run.status == 2);
    recorder.write(core.get());
    size_t size = 0;
    const char *header = bh_replay_header(core.get(), recorder.path.c_str(), &size);
    assert(header);
    // The finish is the Segmented attempt's own, without a load: no Normal replay with a load in it to upload or keep.
    const auto info = nlohmann::json::parse(header, header + size);
    assert(info.at("style") == "segmented" && info.at("segmentLoads") == 0);
    assert(info.at("totalTicks") == run.total_commands);
}

// Saving past the cap drops the oldest, as on the web: the rest keep their places and the new one is current.
void checkpoint_cap(const std::filesystem::path &root) {
    const auto map = root / "checkpoints.bsp";
    const auto bytes = native::test::make_bsp();
    std::ofstream(map, std::ios::binary).write(reinterpret_cast<const char *>(bytes.data()), bytes.size());
    const std::unique_ptr<BhContext, decltype(&bh_destroy)> core(bh_create(), bh_destroy);
    assert(core && bh_load_map(core.get(), native::data_location::utf8(map).c_str(), nullptr));
    assert(bh_reset(core.get()));
    native::PracticeController practice;
    const native::Input input;
    const BhCmd idle{};
    BhState state{};
    constexpr size_t extra_saves = 2;
    for (size_t save = 0; save < native::max_checkpoints + extra_saves; ++save) {
        assert(bh_step(core.get(), &idle, &state));
        practice.save(core.get(), input, "autohop", "autohop", 0);
    }
    assert(practice.checkpoints.size() == native::max_checkpoints);
    assert(practice.number() == native::max_checkpoints);
    for (const size_t kept : {size_t(0), native::max_checkpoints - 1}) {
        practice.current = kept;
        practice.restore(core.get());
        assert(bh_state(core.get(), &state));
        assert(state.tick == kept + extra_saves + 1);
    }
    practice.clear(core.get());
}

// The fixture's course: idle in the start zone, forward to the finish, back for another go.
struct Course {
    std::unique_ptr<BhContext, decltype(&bh_destroy)> core{bh_create(), bh_destroy};
    BhRunState run{};

    Course(const std::filesystem::path &root, const char *style) {
        const auto map = native::data_location::utf8(root / "fixture.bsp");
        assert(core && bh_load_map(core.get(), map.c_str(), native::data_location::utf8(root).c_str()));
        BhRunOptions options{};
        bh_default_run_options(&options);
        const BhZone zones[] = {
                {0, 0, 0, {-100, -100, -10000}, {100, 100, 1000}}, {1, 0, 0, {150, -100, -10000}, {1000, 100, 1000}}
        };
        assert(bh_run_configure(core.get(), &options, zones, 2));
        assert(bh_style_set(core.get(), style));
        assert(bh_reset(core.get()));
        assert(bh_set_position(core.get(), 10, 20, 65, 0));
    }

    void step(float forward) {
        BhCmd command{};
        command.forward = forward;
        command.buttons = forward > 0 ? native::forward : forward < 0 ? native::back : 0;
        BhState state{};
        assert(bh_step(core.get(), &command, &state));
        assert(bh_run_state(core.get(), &run));
    }

    void go_until(float forward, uint32_t status) {
        for (unsigned tick = 0; tick < 6000; ++tick) {
            step(forward);
            if (run.status == status) return;
        }
        assert(!"the timer never got there");
    }

    nlohmann::json header(const std::string &replay) {
        size_t size = 0;
        const char *text = bh_replay_header(core.get(), replay.c_str(), &size);
        assert(text);
        return nlohmann::json::parse(text, text + size);
    }
};

// Back into the start zone after a finish, without a restart: the next finish is a replay and an event of its own,
// with its own time. Input marked in between is in its header.
void second_run(const std::filesystem::path &root, const char *style) {
    Course course(root, style);
    native::RunRecorder recorder;
    recorder.begin(course.core.get(), root, "second", "bunnyhop-native/test", style, "player", {}, "");
    course.go_until(450, 2);
    assert(!recorder.started_over(course.run));
    recorder.finish();
    const auto first_path = recorder.path;
    const auto first = recorder.write(course.core.get());
    recorder.carry_on(course.core.get());
    const auto first_run = course.run;
    course.step(450);
    // Still standing at the finish: that run is over, and only once.
    assert(recorder.ended && !recorder.started_over(course.run) && !recorder.unrecorded(course.run));
    assert(course.run.recording);
    assert(recorder.input.mark_timed(course.core.get(), true));
    course.go_until(-450, 0);
    assert(recorder.started_over(course.run));
    recorder.next_attempt();
    assert(!recorder.ended && !recorder.started_over(course.run));
    assert(recorder.path != first_path);
    for (unsigned tick = 0; tick < 200; ++tick)
        course.step(0);
    course.go_until(450, 2);
    recorder.finish();
    const auto second = recorder.write(course.core.get());
    assert(second != first && read(native::data_location::from_utf8(first_path)) == first);
    const auto info = course.header(recorder.path);
    assert(info.at("startTick") == course.run.start_tick && info.at("endTick") == course.run.end_tick);
    assert(info.at("totalTicks") == course.run.total_commands && info.at("style") == style);
    assert(info.at("startTick") > first_run.end_tick);
    assert(info.value("timedInput", false));
    assert(!course.header(first_path).value("timedInput", false));
}

// A recording that didn't go on past the finish: the next run is never taken for the first one's replay, and the
// player can be told while it's on.
void second_run_unrecorded(const std::filesystem::path &root) {
    Course course(root, "autohop");
    native::RunRecorder recorder;
    recorder.begin(course.core.get(), root, "unrecorded", "bunnyhop-native/test", "autohop", "player", {}, "");
    course.go_until(450, 2);
    recorder.finish();
    recorder.write(course.core.get());
    course.go_until(-450, 0);
    recorder.carry_on(course.core.get());
    assert(!recorder.started_over(course.run) && recorder.ended);
    course.go_until(450, 1);
    assert(recorder.unrecorded(course.run) && !recorder.started_over(course.run) && recorder.ended);
    course.go_until(450, 2);
    assert(recorder.ended);
}

// A replay file that can't be written (a full disk, a folder that is gone) is only missing here: its bytes still go
// up, and the event names no file to send it again from.
void unsaved_replay_still_uploads(const std::filesystem::path &root) {
    Course course(root, "autohop");
    native::RunRecorder recorder;
    recorder.begin(course.core.get(), root, "unsaved", "bunnyhop-native/test", "autohop", "player", {}, "");
    course.go_until(450, 2);
    recorder.finish();
    const auto path = recorder.path;
    recorder.path = native::data_location::utf8(root / "no-such-folder" / "run.bhr");
    const auto unsaved = recorder.write(course.core.get());
    assert(!recorder.saved && !unsaved.empty());
    const auto event = recorder.finish_event(0, 1.0, unsaved);
    assert(event.at("replayBase64") == native::base64(unsaved));
    assert(event.at("unsaved") == true && !event.contains("replayId"));
    recorder.path = path;
    assert(recorder.write(course.core.get()) == unsaved && recorder.saved);
    assert(recorder.finish_event(0, 1.0, unsaved).contains("replayId"));
}

// Null binds or Release W turned on after a finish: marked while the recording goes on, and nothing to do (never an
// error) once it doesn't.
void input_marks_after_a_finish(const std::filesystem::path &root) {
    Course course(root, "autohop");
    native::RunRecorder recorder;
    recorder.begin(course.core.get(), root, "marks", "bunnyhop-native/test", "autohop", "player", {}, "");
    native::InputMarks marks;
    course.go_until(450, 2);
    recorder.finish();
    recorder.write(course.core.get());
    marks.null_binds = true;
    // The core refuses a mark with no recording open. That closed the game.
    assert(!native::RecordingInput(recorder.input).mark(course.core.get(), marks));
    assert(bh_run_state(course.core.get(), &course.run) && !course.run.recording);
    recorder.mark_input(course.core.get(), course.run, marks);
    recorder.carry_on(course.core.get());
    assert(bh_run_state(course.core.get(), &course.run) && course.run.recording);
    marks.w_release = true;
    recorder.mark_input(course.core.get(), course.run, marks);
    BhRecordOptionsV29 options{};
    assert(bh_record_options_read_v29(course.core.get(), &options));
    assert(options.null_binds && options.w_release && !options.timed_input);
}

int main() {
    invalidation();
    const auto root =
            std::filesystem::temp_directory_path()
            / ("bunnyhop-run-session-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));

    struct Cleanup {
        std::filesystem::path path;

        ~Cleanup() {
            std::error_code error;
            std::filesystem::remove_all(path, error);
        }
    } cleanup{root};

    std::filesystem::create_directories(root / "replays");
    recording(root);
    segmented_load(root);
    practice_to_segmented(root, true);
    practice_to_segmented(root, false);
    practice_to_segmented(root, true, true);
    normal_checkpoint_in_segmented(root);
    checkpoint_cap(root);
    second_run(root, "autohop");
    second_run(root, "segmented");
    second_run_unrecorded(root);
    input_marks_after_a_finish(root);
    unsaved_replay_still_uploads(root);
}
