// Practice in Normal → the Segmented board (practice_segmented.hpp), the host's part: the website's reasons in its
// order, when a teleport follows a path, which practice attempts record, and the run service's event. The bridge's
// part (the recording itself, byte for byte against a Segmented one) is the native-bridge crate's
// practice_segmented_tests.rs and tools/segmented-proof.ts --practice; run_session_tests.cpp runs a whole attempt.
#include "practice_segmented.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <fstream>
#include <iostream>

namespace {
using native::SegmentedReasons;

SegmentedReasons counts() {
    SegmentedReasons reasons;
    reasons.style = "autohop";
    reasons.recording = {2, 0, 1};
    return reasons;
}

std::string problem(const SegmentedReasons &reasons) {
    const auto found = native::segmented_problem(reasons);
    return found ? std::string(*found) : "";
}

void reasons_in_the_websites_order() {
    assert(problem(counts()).empty());
    auto r = counts();
    r.style = "sideways";
    assert(problem(r) == "only Normal runs can go to Segmented");
    // A Segmented attempt submits as itself; it never needs the offer.
    r.style = "segmented";
    assert(problem(r) == "only Normal runs can go to Segmented");
    r = counts();
    r.tutorial = true;
    r.third_person = true;
    assert(problem(r) == "not on this course");
    r = counts();
    r.third_person = true;
    r.gun = true;
    assert(problem(r) == "third person");
    r = counts();
    r.gun = true;
    assert(problem(r) == "a gun was used");
    r = counts();
    r.local_input = true;
    assert(problem(r) == "this run's input can't be submitted");
    r = counts();
    r.spawn = true;
    r.slowed = true;
    assert(problem(r) == "the start point doesn't count");
    r = counts();
    r.slowed = true;
    assert(problem(r) == "timescale was used");
    r = counts();
    r.recording = {2, 1, 0};
    assert(problem(r) == "a checkpoint on this run came from an attempt that doesn't count");
    r = counts();
    r.too_long = true;
    assert(problem(r) == "too long for the leaderboard");
    r = counts();
    r.recording = {0, 0, 0};
    assert(problem(r) == "no checkpoint was loaded");
    // Loads, but noclip or a teleport that didn't follow after the last one.
    r = counts();
    r.recording = {1, 0, 0};
    assert(problem(r) == "the replay doesn't play back to the finish");
}

void teleports_follow_only_with_the_checkpoints_speed() {
    native::Practice::Checkpoint moving{1, "autohop", "autohop", 0};
    moving.velocity = {280, 0, 0};
    native::Practice::Checkpoint still{2, "autohop", "autohop", 0};
    assert(native::teleport_follows(moving, true));
    assert(!native::teleport_follows(moving, false));
    assert(native::teleport_follows(still, false));
    moving.velocity = {0, 0, -0.5};
    assert(!native::teleport_follows(moving, false));
}

void a_teleport_follows_only_on_this_maps_own_recording() {
    native::Practice::Checkpoint still{1, "autohop", "autohop", 0};
    const native::TeleportFollow playing{false, false, "bhop_eazy", "bhop_eazy"};
    assert(native::teleport_may_follow(playing, still, false));
    auto place = playing;
    place.spectating = true;
    assert(!native::teleport_may_follow(place, still, true));
    place = playing;
    place.segmented = true;
    assert(!native::teleport_may_follow(place, still, true));
    place = playing;
    place.recording_map = "bhop_other";
    assert(!native::teleport_may_follow(place, still, true));
    place.recording_map = place.map = "";
    assert(!native::teleport_may_follow(place, still, true));
}

void practice_mode_alone_records_in_normal() {
    native::Practice practice;
    practice.mode = true;
    practice.restart();
    assert(practice.active && native::practice_records(practice, "autohop"));
    assert(!native::practice_records(practice, "sideways"));
    assert(!native::practice_records(practice, "segmented"));
    assert(native::practice_records(practice, "tas"));
    native::Practice tas;
    tas.segment_status(0, true);
    assert(tas.segmented && tas.segment_label.empty());
    tas.segment_status(1, true);
    assert(tas.segment_label.view() == "TAS · 1 load");
    practice.tool = "spawn";
    assert(!native::practice_records(practice, "autohop"));
    // Third person or a tool without practice mode: nothing to follow from.
    native::Practice camera;
    camera.active = true;
    camera.tool = "camera";
    assert(!native::practice_records(camera, "autohop"));
}

void the_attempts_reasons_start_over_on_restart() {
    native::Practice practice;
    practice.spawn_used = practice.camera_used = practice.gun_used = practice.slowed = true;
    practice.restart();
    assert(!practice.spawn_used && !practice.camera_used && !practice.gun_used && !practice.slowed);
}

void a_finish_that_cant_count_is_not_offered() {
    native::PracticeSegmented offers;
    auto reasons = counts();
    reasons.third_person = true;
    // (run_session_tests.cpp ends a real recording at such a finish.)
    assert(!offers.finish(nullptr, reasons, {}));
    assert(!offers.offered());
    assert(!offers.take());
}

void the_run_service_event() {
    native::SegmentedOffer offer;
    offer.generation = 7;
    offer.map = "bhop_eazy";
    offer.path = "/cache/replays/bhop_eazy-123.bhr";
    offer.bytes = std::string("BHR\0x", 5);
    offer.track = 1;
    offer.seconds = 12.3456;
    offer.mouse = {{"sensitivity", 2.0}};
    const auto event = native::PracticeSegmented::event(offer, "bunnyhop-native/test", "bunnyhop-web/abc");
    assert(event.at("type") == "segmentedFinish");
    assert(event.at("style") == "segmented");
    assert(event.at("generation") == 7 && event.at("map") == "bhop_eazy" && event.at("track") == 1);
    assert(event.at("build") == "bunnyhop-native/test" && event.at("wasm") == "bunnyhop-web/abc");
    assert(event.at("timeMs") == native::score_ms(12.3456));
    assert(event.at("replayId") == "bhop_eazy-123.bhr");
    assert(event.at("replayBase64") == native::base64(offer.bytes));
    assert(event.at("mouse").at("sensitivity") == 2.0);
}

}  // namespace

int main() {
    reasons_in_the_websites_order();
    teleports_follow_only_with_the_checkpoints_speed();
    a_teleport_follows_only_on_this_maps_own_recording();
    practice_mode_alone_records_in_normal();
    the_attempts_reasons_start_over_on_restart();
    a_finish_that_cant_count_is_not_offered();
    the_run_service_event();
    std::cout << "practice segmented: ok\n";
    return 0;
}
