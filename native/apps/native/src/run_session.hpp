#pragma once
#include "bunnyhop_native.h"
#include "recording_input.hpp"
#include "run_diagnostics.hpp"
#include <nlohmann/json.hpp>
#include <chrono>
#include <filesystem>
#include <optional>
#include <string>
#include <utility>

namespace native {

struct RunHeartbeat {
    static constexpr uint32_t initial_hash = 0x811c9dc5;
    enum class Reset { range, start, generation };

    uint64_t generation = 0;
    uint32_t start = 0, upto = 0, hash = initial_hash;
    bool paused = false;
    std::chrono::steady_clock::time_point time = std::chrono::steady_clock::now();

    nlohmann::json invalidate(Reset reset = Reset::range);
    void restart();
    void begin(uint32_t tick);
    nlohmann::json fold(BhContext *core, const BhRunState &run);
    void sent(std::chrono::steady_clock::time_point now);
};

struct RunRecorder {
    RecordingInput input;
    RunDiagnostics diagnostics;
    bool ended = false;
    std::string path;
    std::optional<std::pair<std::string, std::string>> pending_capture;
    std::filesystem::path replays;
    std::string replay_map;

    void clear(bool recording_ended);
    std::string next_path() const;
    void
    begin(BhContext *core,
          const std::filesystem::path &cache,
          const std::string &map,
          const std::string &build,
          const std::string &style,
          const std::string &player,
          TurnSettings turns,
          const std::string &loadout,
          const std::string &charm = {});
    void resume_segment(BhContext *core);
    // Marks the next command's input in the replay's header, past a finish too: the next run's replay holds those
    // commands. `run` is the timer before the command; without a recording there is nothing to mark.
    void mark_input(BhContext *core, const BhRunState &run, const InputMarks &marks);
    // Writes the finished replay to `path` and returns its bytes. A file that can't be written (a full disk) doesn't
    // cost the run its upload: `saved` says whether there is one.
    std::string write(BhContext *core);
    bool saved = true;

    // A run or a practice attempt finished; its replay is written after this.
    void finish();
    // The recording goes on past the finish, so a run started again without a restart is recorded too, as on the
    // website. Right after the finished replay is written, before the next step.
    void carry_on(BhContext *core);
    // The timer left the finish without a restart, back in a start zone: the next run needs next_attempt().
    bool started_over(const BhRunState &run) const;
    void next_attempt();
    // A run is on after a finish and its recording didn't go on, so it can't be saved or submitted.
    bool unrecorded(const BhRunState &run) const;
    nlohmann::json finish_event(
            uint32_t track,
            double seconds,
            const std::string &bytes,
            const nlohmann::json &play = nlohmann::json::object(),
            const nlohmann::json &mouse = nlohmann::json::object()
    ) const;
    // A finish past the ranked length: saved locally, never uploaded, so it carries no replay bytes.
    static nlohmann::json too_long_finish_event(uint32_t track);

private:
    bool finished_ = false;
    bool mark_failed_ = false;
};

}  // namespace native
