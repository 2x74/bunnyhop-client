#pragma once
#include "practice.hpp"
#include "input_binds.hpp"
#include "run_session.hpp"
#include <array>
#include <optional>

namespace native {

struct PracticeController : Practice {
    std::optional<std::string> activate(BhContext *core, const std::string &tool);
    nlohmann::json
    enter(BhContext *core,
          const std::string &tool,
          RunRecorder &recorder,
          RunHeartbeat &heartbeat,
          std::string &score_notice);
    static std::string help(const BindTable &binds);
    void
    save(BhContext *core,
         const Input &input,
         const std::string &selected_style,
         const std::string &active_style,
         uint32_t track,
         bool tainted = false);
    void begin_flight(const BhState &state);
    bool exit_flight(BhContext *core, const Input &input, BhState &current, BhState &previous);
    // A teleport to a checkpoint kept from an earlier visit (no snapshot): the noclip exit at its place, view and
    // speed (Keep speed as usual), which finds free space nearby when a door that was open then is shut now. False
    // when stuck in a wall.
    bool teleport_kept(
            BhContext *core, const std::string &run_style, bool keep_velocity, BhState &current, BhState &previous
    );
    // !s <n> (web stages.ts): the noclip exit at a stage's start, standing still, the view kept. False when stuck.
    bool teleport_to(
            BhContext *core,
            const std::array<float, 3> &position,
            float yaw,
            float pitch,
            BhState &current,
            BhState &previous
    );

    struct Restored {
        BhCmd view;
        // The recording went back to the checkpoint's path, as a Segmented load (bh_practice_restore_v2).
        bool followed;
    };

    // `follow`: a Normal practice teleport may take the recording along the checkpoint's path.
    Restored restore(BhContext *core, bool follow = false) const;
    BhState restore_velocity(BhContext *core, bool keep_velocity);
    nlohmann::json state(const std::string &unavailable, bool third_person, bool keep_velocity) const;

private:
    bool exit_at(
            BhContext *core, const BhNoclipState &place, float yaw, float pitch, BhState &current, BhState &previous
    );
};

}  // namespace native
