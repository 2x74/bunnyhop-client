#include "run_session.hpp"
#include "base64.hpp"
#include "data_location.hpp"
#include "run_timing.hpp"
#include <cstdio>
#include <iostream>
#include <stdexcept>

namespace native {
namespace {

// BhRunState::status.
constexpr uint32_t run_started = 1;
constexpr uint32_t run_finished = 2;

void require(bool ok, BhContext *core, const char *operation) {
    if (!ok) {
        const char *error = bh_last_error(core);
        throw std::runtime_error(std::string(operation) + ": " + (error && *error ? error : "native core failed"));
    }
}

}  // namespace

nlohmann::json RunHeartbeat::invalidate(Reset reset) {
    ++generation;
    if (reset != Reset::generation) start = 0;
    if (reset == Reset::range) upto = 0;
    return {{"type", "reset"}};
}

void RunHeartbeat::restart() {
    hash = initial_hash;
    paused = false;
}

void RunHeartbeat::begin(uint32_t tick) {
    start = upto = tick;
    restart();
}

nlohmann::json RunHeartbeat::fold(BhContext *core, const BhRunState &run) {
    const auto length = uint32_t(run.total_commands);
    require(bh_record_fold(core, hash, upto, length, &hash), core, "Hashing native heartbeat");
    upto = length;
    char hex[9];
    std::snprintf(hex, sizeof(hex), "%08x", hash);
    return {{"type", "beat"}, {"track", run.track}, {"tick", length - start}, {"hash", hex}, {"paused", paused}};
}

void RunHeartbeat::sent(std::chrono::steady_clock::time_point now) {
    time = now;
    paused = false;
}

void RunRecorder::clear(bool recording_ended) {
    diagnostics.reset();
    ended = recording_ended;
    finished_ = false;
    path.clear();
    pending_capture.reset();
}

std::string RunRecorder::next_path() const {
    const auto stamp =
            std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::system_clock::now().time_since_epoch())
                    .count();
    return data_location::utf8(replays / (replay_map + "-" + std::to_string(stamp) + ".bhr"));
}

void RunRecorder::begin(
        BhContext *core,
        const std::filesystem::path &cache,
        const std::string &map,
        const std::string &build,
        const std::string &style,
        const std::string &player,
        TurnSettings turns,
        const std::string &loadout,
        const std::string &charm
) {
    replays = cache / "replays";
    replay_map = map;
    path = next_path();
    require(bh_record_identity(core, build.c_str()), core, "Setting native release identity");
    require(bh_record_begin(core, "", style.c_str(), player.c_str(), 100), core, "Starting native recording");
    require(input.begin(core, turns), core, "Setting v29 recording input");
    bh_record_loadout(core, loadout.c_str());
    // The charm and its options (the replay's BHLX trailer, written only with one).
    bh_record_loadout_ext(core, charm.c_str());
}

void RunRecorder::resume_segment(BhContext *core) {
    require(input.restore(core), core, "Restoring recording input");
    // A load can follow a finish whose replay is already written; the rewound run gets a file of its own.
    path = next_path();
    BhRunState run{};
    require(bh_run_state(core, &run), core, "Reading restored timer");
    ended = finished_ = run.status == 2;
    pending_capture.reset();
    diagnostics.reset();
}

void RunRecorder::mark_input(BhContext *core, const BhRunState &run, const InputMarks &marks) {
    if (!run.recording || input.mark(core, marks) || mark_failed_) return;
    mark_failed_ = true;
    const char *error = bh_last_error(core);
    std::cerr << "Marking recorded input: " << (error ? error : "native core failed") << '\n';
}

std::string RunRecorder::write(BhContext *core) {
    require(bh_record_end(core), core, "Finishing native recording");
    const uint8_t *bytes = nullptr;
    size_t byte_count = 0;
    saved = bh_record_write_bhr_bytes(core, path.c_str(), &bytes, &byte_count);
    require(saved || byte_count, core, "Writing native replay");
    if (!saved) std::cerr << "Saving native replay: " << bh_last_error(core) << '\n';
    return {reinterpret_cast<const char *>(bytes), byte_count};
}

void RunRecorder::finish() {
    ended = finished_ = true;
}

void RunRecorder::carry_on(BhContext *core) {
    // Refused when nothing was recorded, as in most practice. A run that needed it says so (unrecorded).
    bh_record_resume(core);
}

bool RunRecorder::started_over(const BhRunState &run) const {
    if (!finished_ || run.status == run_finished) return false;
    // Without a path nothing was being recorded: the next finish is only shown.
    return run.recording || path.empty();
}

void RunRecorder::next_attempt() {
    const bool recording = !path.empty();
    clear(false);
    if (recording) path = next_path();
}

bool RunRecorder::unrecorded(const BhRunState &run) const {
    return finished_ && run.status == run_started && !run.recording && !path.empty();
}

nlohmann::json RunRecorder::finish_event(
        uint32_t track,
        double seconds,
        const std::string &bytes,
        const nlohmann::json &play,
        const nlohmann::json &mouse
) const {
    nlohmann::json event{
            {"type", "finish"},
            {"track", track},
            {"timeMs", score_ms(seconds)},
            {"timingPolicy", timing_policy},
            {"diagnostics", diagnostics.serialize(play)},
            {"mouse", mouse},
            {"replayBase64", base64(bytes)}
    };
    // The archive's name for the replay: where a failed upload is sent again from (pending_uploads.hpp).
    if (saved)
        event["replayId"] = data_location::utf8(data_location::from_utf8(path).filename());
    else
        event["unsaved"] = true;
    return event;
}

nlohmann::json RunRecorder::too_long_finish_event(uint32_t track) {
    return {{"type", "finish"}, {"track", track}, {"tooLong", true}};
}

}  // namespace native
