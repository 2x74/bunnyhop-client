#pragma once
// cl_smoothstairs in live play (website main.ts StairCamera): fed every simulation tick after the step, read once per
// frame where the first-person eye is placed, before the ceiling clearance and the landing settle. Render only: it
// reads the core's state and transforms and changes nothing the core, the replay or a room sees.
#include "bunnyhop_native.h"
#include "stair_smooth.hpp"
#include <nlohmann/json.hpp>
#include <span>
#include <vector>

namespace native {
// Every brush entity's and moving prop's Z, in the same order on every read of one map (the website's
// core.brushOrigins(), the part the ride check reads).
class CoreStairBrushes {
public:
    // A new map: its brush model count, read once from the model list.
    void load(BhContext *core) {
        model_count_ = 0;
        props_.clear();
        size_t bytes = 0;
        const char *raw = core ? bh_models_json(core, &bytes) : nullptr;
        if (raw && bytes) model_count_ = nlohmann::json::parse(raw, raw + bytes).size();
        heights_.assign(model_count_ > 0 ? model_count_ - 1 : 0, 0);
        props_.resize(initial_prop_capacity);
    }

    std::span<const double> read(BhContext *core) {
        // Model 0 is the world.
        for (size_t model = 1; model < model_count_; model++) {
            BhTransform transform{};
            heights_[model - 1] = bh_model_transform(core, uint32_t(model), &transform) ? transform.origin[2] : 0;
        }
        size_t count = bh_prop_transforms(core, props_.data(), props_.size());
        while (count == props_.size() && !props_.empty()) {
            props_.resize(props_.size() * 2);
            count = bh_prop_transforms(core, props_.data(), props_.size());
        }
        heights_.resize(model_count_ > 0 ? model_count_ - 1 + count : count);
        for (size_t i = 0; i < count; i++)
            heights_[heights_.size() - count + i] = props_[i].origin[2];
        return heights_;
    }

private:
    static constexpr size_t initial_prop_capacity = 64;
    size_t model_count_ = 0;
    std::vector<double> heights_;
    std::vector<BhPropTransform> props_;
};

template <class Brushes>
class BasicStairCamera {
public:
    void configure(bool enabled) { enabled_ = enabled; }

    // A new map: new brushes, and everything starts over.
    void load(BhContext *core) {
        brushes.load(core);
        ride_.reset();
        reset();
    }

    // Restart, checkpoint load, resync: the next tick starts over.
    void reset() {
        stair_reset(state_);
        have_tick_ = false;
    }

    // After a simulation tick stepped `before` to `after`. `live`: your own play (not the replay viewer, not practice
    // noclip, which start over every tick).
    void tick(BhContext *core, const BhState &before, const BhState &after, bool live, double tick_seconds) {
        // Anything that placed the player between ticks (a load, a takeover, a resync) is a fresh start.
        const bool resynced = have_tick_ && (before.tick != last_tick_ || before.position[2] != last_z_);
        if (!live || resynced) reset();
        if (!live) return;
        StairTick tick;
        tick.z = after.position[2];
        tick.grounded = after.grounded && !after.on_ladder;
        tick.view_z = after.view_offset_z;
        tick.cut = (after.events & teleported_event) != 0;
        const bool walked = !tick.cut && state_.have && state_.grounded && tick.grounded && tick.z != state_.z;
        tick.riding = walked && enabled_ && ride_.update(after.tick, tick.z, brushes.read(core));
        stair_tick(state_, tick, tick_seconds);
        have_tick_ = true;
        last_tick_ = after.tick;
        last_z_ = after.position[2];
    }

    // Once per frame: units to add to the eye's Z. `walking_eye`: your own first-person eye, not flying (practice
    // noclip, Infinite's flight), third person, freecam or spectating.
    double frame(BhContext *core, const BhState &curr, double alpha, bool walking_eye, double tick_seconds) {
        // The ride check's memory of where the brushes were, kept up only while a step could be smoothed: the
        // setting on, your own walking eye, feet on the ground. In the air (every tick of a bhop but one) and with
        // the setting off no transform is read. Coming back, the first walked tick compares against an older
        // memory and at worst smooths that one tick of a lift.
        const bool on_ground = curr.grounded && !curr.on_ladder;
        const bool watching = enabled_ && walking_eye && on_ground;
        if (watching && ride_.needs(curr.tick)) ride_.update(curr.tick, curr.position[2], brushes.read(core));
        return stair_draw(state_, alpha, enabled_ && walking_eye, tick_seconds);
    }

    Brushes brushes;

private:
    // The core's EVENT_TELEPORTED.
    static constexpr uint32_t teleported_event = 1u;
    StairState state_;
    StairRideCheck ride_;
    bool enabled_ = true, have_tick_ = false;
    uint32_t last_tick_ = 0;
    float last_z_ = 0;
};

using StairCamera = BasicStairCamera<CoreStairBrushes>;
}  // namespace native
