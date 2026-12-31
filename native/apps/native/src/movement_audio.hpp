#pragma once
#include "bunnyhop_native.h"
#include "longjump.hpp"
#include <algorithm>
#include <cmath>
#include <string>

namespace native {
// The same thresholds and gains as web/audio/movement.ts, independent of audio devices.
class MovementAudio {
    // A chained hop: the jump goes off with the landing, or within this many seconds of it. The core reports the
    // landing on one tick and the jump on the next at the earliest, and per-frame callers up to a frame later.
    static constexpr double chain_seconds = .025;
    // The jump and the landing of a chained hop, against .8 for a jump from standing and 1 for a landing that stays.
    static constexpr double chain_jump_gain = .7;
    static constexpr double chain_land_gain = .7;
    static constexpr double landed_step_gain = .25;
    // The jump of a hop whose landing came in the same update, with the Old sounds.
    static constexpr double old_landed_jump_gain = .55;

    BhState previous{};
    bool first = true, in_water = false;
    double step_timer = .15, swim_timer = 0, boost_cool = 0;
    // Seconds since the last soft landing, and the footstep under it: held until no chained jump can follow, dropped
    // if one does.
    double since_land = 1;
    std::string held_step;

public:
    bool classic = false, footsteps = true;
    // Whether a chained hop plays lighter (the New sounds). The Old ones play it as they did before 0.1.0: the landing,
    // its footstep and the jump, each at full level.
    bool light = true;

    void reset() {
        first = true;
        step_timer = .15;
        swim_timer = boost_cool = 0;
        since_land = 1;
        held_step.clear();
    }

    template <class Sink>
    void tick(const BhState &p, double dt, double depth, const std::string &surface, Sink play) {
        tick(p, dt, depth, surface, play, [](const std::string &, double) {});
    }

    // `play(id, gain, rate)` starts a sound; `soften(id, to)` turns the `id` that just started down to `to` of its
    // level.
    template <class Sink, class Soften>
    void tick(const BhState &p, double dt, double depth, const std::string &surface, Sink play, Soften soften) {
        const double speed = std::hypot(double(p.velocity[0]), double(p.velocity[1]));
        const bool water = depth > 6, swimming = water && depth > 34;
        const bool landed = p.events & 4, jumped = p.events & 2;
        if (first) {
            first = false;
            previous = p;
            in_water = water;
            return;
        }
        if (p.events & 1) {
            play("teleport", .8, 1.);
            previous = p;
            in_water = water;
            step_timer = .2;
            since_land = 1;
            held_step.clear();
            return;
        }
        boost_cool -= dt;
        // The update right after a landing always counts, however slow the frames are.
        const bool chained = jumped && !landed && since_land + dt <= std::max(chain_seconds, dt * 1.01);
        since_land += dt;
        if (water && !in_water)
            play("water_enter", std::clamp(.35 + std::max(0., -double(previous.velocity[2])) / 800, .35, 1.), 1.);
        else if (!water && in_water && !(depth > 0))
            play("water_exit", .7, 1.);
        in_water = water;
        const auto step = "step_" + std::string(water ? "water" : surface);
        if (landed && !swimming) {
            const auto fall = std::max(0., -double(previous.velocity[2]));
            if (classic)
                play(step, fall > 560 ? 1. : std::clamp(.35 + fall / 900, .35, .8), 1.);
            else if (fall > 560) {
                play("land_hard", std::clamp(.55 + (fall - 560) / 900, .55, 1.), 1.);
                play(step, .5, 1.);
            } else {
                // The landing starts now, whatever comes next: a jump on this update or the next ones turns it down.
                play("land_soft", std::clamp(.22 + fall / 700, .2, .75) * (jumped ? chain_land_gain : 1), 1.);
                if (light) {
                    since_land = 0;
                    held_step = jumped ? std::string() : step;
                } else if (!jumped)
                    play(step, landed_step_gain, 1.);
            }
            step_timer = .28;
        }
        if (jumped && !swimming) {
            if (classic) {
                if (!landed) play("step_" + surface, .3, 1.);
            } else {
                if (chained && light) {
                    soften("land_soft", chain_land_gain);
                    held_step.clear();
                }
                const double chained_gain = light ? chain_jump_gain : old_landed_jump_gain;
                play("jump", landed || (chained && light) ? chained_gain : .8, 1.);
            }
        }
        // No chained jump can come any more: the landing's footstep.
        if (!held_step.empty() && since_land > 0 && since_land + dt > chain_seconds) {
            play(held_step, landed_step_gain, 1.);
            held_step.clear();
        }
        const auto dvz = p.velocity[2] - double(previous.velocity[2]),
                   dh = speed - std::hypot(double(previous.velocity[0]), double(previous.velocity[1]));
        if (!jumped && !landed && boost_cool <= 0 && (dvz > 160 || dh > 180) && !swimming) {
            play("boost", std::clamp(std::max(dvz, dh) / 700, .45, 1.), 1.);
            boost_cool = .4;
        }
        if (footsteps && p.grounded && !jumped && !swimming && speed > 80) {
            step_timer -= dt;
            if (step_timer <= 0) {
                play(step, (speed >= 150 ? .55 : .22) * (p.crouched ? .55 : 1), 1.);
                step_timer = speed >= 200 && !p.crouched ? .3 : .4;
            }
        } else if (footsteps && p.on_ladder && std::abs(p.velocity[2]) > 40) {
            step_timer -= dt;
            if (step_timer <= 0) {
                play("step_metal", .4, .92);
                step_timer = .4;
            }
        } else if (p.grounded && speed <= 80)
            step_timer = std::min(step_timer, .12);
        if (swimming && std::sqrt(speed * speed + double(p.velocity[2]) * p.velocity[2]) > 60) {
            swim_timer -= dt;
            if (swim_timer <= 0) {
                play("swim", .6, 1.);
                swim_timer = .85;
            }
        } else
            swim_timer = std::min(swim_timer, .2);
        previous = p;
    }
};

// Feeds exact canonical tick pairs for live play and replay/export alike. Missing
// telemetry, skipped ticks, seeks, mode changes and external mutations fence history.
class LongjumpAnnouncements {
    LjTracker tracker;
    BhState previous{};
    uint32_t epoch = 0;
    bool first = true;

    static bool same(const BhState &a, const BhState &b) {
        if (a.tick != b.tick || a.grounded != b.grounded || a.crouched != b.crouched || a.on_ladder != b.on_ladder)
            return false;
        for (int i = 0; i < 3; ++i)
            if (a.position[i] != b.position[i] || a.velocity[i] != b.velocity[i]) return false;
        return true;
    }

public:
    void reset() {
        tracker.reset();
        first = true;
    }

    bool
    tick(const BhSnapshot &snapshot,
         const BhJumpObservation *o,
         double dt,
         const std::string &style,
         double threshold) {
        if (!o || snapshot.movement_mode != 0 || !same(snapshot.player, o->post)) {
            reset();
            return false;
        }
        if (!first && (epoch != o->epoch || !same(previous, o->pre))) tracker.reset();
        first = false;
        previous = o->post;
        epoch = o->epoch;
        const auto r = tracker.feed(o->pre, o->post, o->command, o->valid == 1, dt, style);
        return r && r->standing && !r->failed && r->distance >= threshold;
    }
};

}  // namespace native
