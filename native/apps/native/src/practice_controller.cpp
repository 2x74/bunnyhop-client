#include "practice_controller.hpp"
#include <stdexcept>

namespace native {
namespace {

void require(bool ok, BhContext *core, const char *operation) {
    if (!ok) {
        const char *error = bh_last_error(core);
        throw std::runtime_error(std::string(operation) + ": " + (error && *error ? error : "native core failed"));
    }
}

std::string binding_label(const BindTable &binds, const char *action) {
    const auto &keys = binds.codes(action);
    if (keys.empty()) {
        const std::string_view name(action);
        return name == "cpSave" ? "!save" : name == "cpTeleport" ? "!tele" : "!nc";
    }
    std::string key = keys[0];
    if (key == "Backquote") return "`";
    if (key.starts_with("Key") || key.starts_with("Digit")) return key.substr(key.starts_with("Key") ? 3 : 5);
    if (key.starts_with("Numpad")) return "Num " + key.substr(6);
    if (key.starts_with("Mouse")) return "M" + key.substr(5);
    return key;
}

}  // namespace

std::optional<std::string> PracticeController::activate(BhContext *core, const std::string &used_tool) {
    if (active) return std::nullopt;
    BhRunState timing{};
    bh_run_state(core, &timing);
    active = true;
    segment_status(-1);
    tool = used_tool;
    return timing.status == 1 ? "This run is practice now. Press R to restart for a real run."
                              : "Practice until you restart. Press R for a real run.";
}

nlohmann::json PracticeController::enter(
        BhContext *core,
        const std::string &used_tool,
        RunRecorder &recorder,
        RunHeartbeat &heartbeat,
        std::string &score_notice
) {
    // Noclip and a kept checkpoint's teleport stop the timer: the run only starts again from a start zone.
    require(bh_practice_enter(core, used_tool == "noclip" || used_tool == "kept"), core, "Entering practice");
    recorder.input.stop();
    recorder.clear(false);
    score_notice.clear();
    return heartbeat.invalidate();
}

std::string PracticeController::help(const BindTable &binds) {
    return "Practice: no scores. " + binding_label(binds, "noclip") + ": noclip | " + binding_label(binds, "cpSave")
           + ": save checkpoint | " + binding_label(binds, "cpTeleport") + ": teleport.";
}

void PracticeController::save(
        BhContext *core,
        const Input &input,
        const std::string &selected_style,
        const std::string &active_style,
        uint32_t track,
        bool tainted
) {
    const auto save_checkpoint = [&] {
        return bh_practice_save_v2(core, float(input.yaw()), float(input.pitch), tainted ? 1 : 0);
    };
    auto handle = save_checkpoint();
    // The bridge keeps max_checkpoints within its byte budget. Past either, drop the oldest and retry, as the web
    // checkpoint store does: the new checkpoint always stays.
    while (!handle && !checkpoints.empty() && std::string(bh_last_error(core)).find("Segmented") == std::string::npos) {
        if (!checkpoints.front().kept()) bh_practice_free(core, checkpoints.front().handle);
        checkpoints.erase(checkpoints.begin());
        handle = save_checkpoint();
    }
    require(handle != 0, core, "Saving checkpoint");
    BhState at{};
    require(bh_state(core, &at), core, "Reading checkpoint");
    Checkpoint saved{handle, selected_style, active_style, track};
    for (int k = 0; k < 3; k++) {
        saved.position[size_t(k)] = at.position[k];
        saved.velocity[size_t(k)] = at.velocity[k];
    }
    saved.yaw = input.yaw();
    saved.pitch = input.pitch;
    retain(std::move(saved), core);
}

void PracticeController::begin_flight(const BhState &state) {
    for (int k = 0; k < 3; k++) {
        flight.position[k] = state.position[k];
        flight.velocity[k] = state.velocity[k];
    }
}

bool PracticeController::exit_flight(BhContext *core, const Input &input, BhState &current_state, BhState &previous) {
    BhSnapshot snapshot{};
    const auto result = bh_practice_noclip_exit(core, &flight, float(input.yaw()), float(input.pitch), &snapshot);
    noclip = false;
    current_state = previous = snapshot.player;
    return result;
}

bool PracticeController::teleport_kept(
        BhContext *core, const std::string &run_style, bool keep_velocity, BhState &current_state, BhState &previous
) {
    const auto &cp = checkpoints[current];
    // Another track's style: the core takes that style's settings, as a snapshot would carry them.
    if (cp.style != run_style) require(bh_style_set(core, cp.style.c_str()), core, "Applying checkpoint style");
    BhNoclipState place{};
    for (size_t k = 0; k < 3; k++) {
        place.position[k] = cp.position[k];
        place.velocity[k] = keep_velocity ? cp.velocity[k] : 0;
    }
    return exit_at(core, place, float(cp.yaw), float(cp.pitch), current_state, previous);
}

bool PracticeController::teleport_to(
        BhContext *core,
        const std::array<float, 3> &position,
        float yaw,
        float pitch,
        BhState &current_state,
        BhState &previous
) {
    BhNoclipState place{};
    for (size_t k = 0; k < 3; k++)
        place.position[k] = position[k];
    return exit_at(core, place, yaw, pitch, current_state, previous);
}

bool PracticeController::exit_at(
        BhContext *core, const BhNoclipState &place, float yaw, float pitch, BhState &current_state, BhState &previous
) {
    BhSnapshot snapshot{};
    const auto result = bh_practice_noclip_exit(core, &place, yaw, pitch, &snapshot);
    noclip = false;
    current_state = previous = snapshot.player;
    return result != 0;
}

PracticeController::Restored PracticeController::restore(BhContext *core, bool follow) const {
    BhSnapshot snapshot{};
    BhCmd view{};
    uint32_t followed = 0;
    const auto handle = checkpoints[current].handle;
    if (!handle) throw std::runtime_error("Restoring checkpoint: a kept checkpoint has no snapshot");
    const auto restored = segmented ? bh_segment_restore(core, handle, &view, &snapshot)
                                    : bh_practice_restore_v2(core, handle, follow ? 1 : 0, &view, &snapshot, &followed);
    require(restored, core, "Restoring checkpoint");
    return {view, followed != 0};
}

BhState PracticeController::restore_velocity(BhContext *core, bool keep_velocity) {
    if (!segmented && !keep_velocity) require(bh_set_velocity(core, 0, 0, 0), core, "Clearing checkpoint speed");
    BhState state{};
    require(bh_state(core, &state), core, "Reading checkpoint");
    return state;
}

nlohmann::json PracticeController::state(const std::string &unavailable, bool third_person, bool keep_velocity) const {
    return {{"available", unavailable.empty()},
            {"unavailable", unavailable.empty() ? nlohmann::json(nullptr) : nlohmann::json(unavailable)},
            {"mode", mode},
            {"active", active},
            {"thirdPerson", third_person},
            {"tool", tool.empty() ? nlohmann::json(nullptr) : nlohmann::json(tool)},
            {"noclip", noclip || infinite_flight.on()},
            {"menuOpen", menu_open},
            {"count", checkpoints.size()},
            {"current", number()},
            {"keepVelocity", keep_velocity},
            {"timescale", timescale.value()}};
}

}  // namespace native
