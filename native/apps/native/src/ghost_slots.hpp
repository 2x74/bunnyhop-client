#pragma once
#include "bunnyhop_native.h"
#include "ghost_playback.hpp"
#include "render_shaders.hpp"
#include <nlohmann/json.hpp>
#include <array>
#include <filesystem>
#include <string>
#include <memory>

namespace native {

struct GhostRecording {
    std::vector<BhCmd> commands;
    std::vector<BhReplayEvents> events;
};

struct GhostSlot {
    uint32_t handle = 0;
    std::string id;
    bool enabled = false;
    nlohmann::json info;
    std::shared_ptr<const GhostRecording> recording;

    bool loaded() const { return handle || recording; }

    bool command(BhContext *core, uint32_t tick, BhCmd &out) const {
        if (!recording) return bh_ghost_command(core, handle, tick, &out);
        if (tick >= recording->commands.size()) return false;
        out = recording->commands[tick];
        return true;
    }
};

struct GhostSlots {
    static constexpr unsigned slot_count = 4;
    std::array<GhostSlot, slot_count> slots;
    // The source of the ghost each slot holds, set when it loads; the menu finds its PB and WR ghosts by it.
    std::array<native_render::GhostSource, slot_count> sources{};
    // The source each slot's last replay request named. Kept apart from `sources`: watching a replay or a race ghost
    // that fails to load must not relabel the loaded ghost, or the menu loads a second copy of it into another slot.
    std::array<native_render::GhostSource, slot_count> requested_sources{};
    uint32_t handle = 0;
    std::string id;
    bool enabled = false;
    nlohmann::json info;

    void load(BhContext *core, const std::filesystem::path &path, unsigned slot);
    void request_source(const nlohmann::json &message);

    // A replay request waiting for its map: it keeps the source it named for its slot, which a later request for the
    // same slot may change before the map is ready. resume_request puts it back just before the request opens.
    void hold_request(unsigned slot) {
        held_slot_ = slot;
        held_source_ = requested_sources[slot];
    }

    void resume_request() { requested_sources[held_slot_] = held_source_; }

    // The loaded ghosts for the menu, which finds its PB and WR race ghosts here (race-ghosts.ts).
    nlohmann::json report(const std::string &map) const;
    void select_primary();
    void clear_for_tutorial(BhContext *core);
    bool control(BhContext *core, const nlohmann::json &message);
    void toggle(const nlohmann::json &message);
    std::array<native_render::GhostEventCursor, slot_count> cursors;

    // Poses slot `index` for this frame and adds the swings and inspects it played since the last one.
    bool
    present(BhContext *core,
            unsigned index,
            const native_render::GhostPath &path,
            std::optional<double> elapsed,
            native_render::Actor &actor);

private:
    unsigned held_slot_ = 0;
    native_render::GhostSource held_source_{};
};

}  // namespace native
