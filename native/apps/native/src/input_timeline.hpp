#pragma once
#include "event_stamps.hpp"
#include "input_scheduler.hpp"
#include "input_binds.hpp"
#include "key_routing.hpp"
#include "native_input.hpp"
#include "timed_input.hpp"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <set>
#include <string>
#include <string_view>
#include <vector>

namespace native {

// The frame loop's input side: which tick each mouse report and movement-key edge belongs to.
//
// Timed (the default) queues every report and edge at its SDL event time; each tick takes what was stamped up to its
// boundary (timed_input.hpp). Legacy, kept as a comparator (--legacy-input, setting timedInput=false), shares each
// frame's motion over its ticks by time (Input::take_tick) and gives ticks the keys as last polled.
//
// Per frame, the client calls motion() and key() while pumping SDL events, begin_frame() once it knows whether the
// simulation runs, then take_tick() and held() for each tick.
class InputTimeline {
public:
    // Every key on a keyboard and mouse fits, so a press never grows the order.
    InputTimeline() {
        press_order_.reserve(held_codes_capacity);
        held_scratch_.reserve(held_codes_capacity);
    }

    bool timed() const { return timed_; }

    const TimedInput &queue() const { return queue_; }

    TimedInput &queue() { return queue_; }

    const BindTable &binds() const { return binds_; }

    void set_command_held(uint32_t bits) { command_held_ = bits; }

    uint32_t command_held() const { return command_held_; }

    const EventStamps &stamps() const { return stamps_; }

    // Once, after SDL_Init: which event times this video backend gets right.
    void configure_stamps(std::string_view video_driver) { stamps_.configure(video_driver); }

    // Whether a key event is a repeat as far as the game is concerned (KeyPresses).
    bool key_repeat(size_t scancode, bool down, bool sdl_repeat) { return presses_.repeat(scancode, down, sdl_repeat); }

    std::optional<bool> key_event(size_t scancode, bool down, bool sdl_repeat, bool owns_keyboard) {
        return presses_.route(scancode, down, sdl_repeat, owns_keyboard);
    }

    void keyboard_focus_lost() { presses_.clear(); }

    void rebuild_binds(const nlohmann::json &binds) { binds_.rebuild(binds); }

    // Switching paths hands everything pending to the view first; the keys held now carry over.
    void set_timed(bool on, Input &input, const std::set<std::string> &held_codes) {
        if (on == timed_) {
            return;
        }
        commit_pending(input);
        input.consume_all();
        timed_ = on;
        restart(input, held_codes);
    }

    void begin_pump(Input &input, uint64_t now, const InputScheduler &scheduler, uint64_t tick_ns) {
        stamps_.begin_pump(now);
        queue_.begin_pump(int64_t(scheduler.first_boundary(tick_ns)), int64_t(tick_ns), scheduler.capped, input.pitch);
    }

    // Native clocks are mapped before delivery; only SDL stamps need the video-driver trust policy.
    void motion(Input &input, uint64_t stamp, uint64_t received, double x, double y, bool native_clock = false) {
        if (camera_) {
            camera_->motion(x, y);
            return;
        }
        if (!timed_) {
            input.accumulate(x, y);
            return;
        }
        if (!std::isfinite(x) || !std::isfinite(y)) {
            return;
        }
        const uint64_t event_time = native_clock ? stamp : stamps_.time(EventStamps::kMotion, stamp, received);
        const int64_t at = queue_.stamp(int64_t(event_time), int64_t(received), queue_.motion_tail());
        queue_.add_motion(at, x, input.pitch_degrees(y));
    }

    // A key or mouse button went down or up. A movement key's change of state is queued for the tick it was made in.
    // Repeats and wheel notches are not edges.
    void
    key(std::set<std::string> &held_codes,
        const std::string &code,
        bool down,
        bool wheel,
        uint64_t stamp,
        uint64_t received) {
        const bool changes = down != held_codes.contains(code);
        if (timed_ && changes && !wheel && !camera_ && binds_.of(code)) {
            const uint64_t event_time = stamps_.time(EventStamps::kKeys, stamp, received);
            const int64_t at = queue_.stamp(int64_t(event_time), int64_t(received), queue_.edge_tail());
            queue_.add_edge(at, code, down);
        }
        if (changes && !wheel) {
            note_press_order(code, down);
        }
        if (down) {
            held_codes.insert(code);
        } else {
            held_codes.erase(code);
        }
    }

    // A wheel notch on a bound button. Timed, it goes into the command of its own stamp (TimedInput::add_pulse);
    // otherwise into the next command.
    void pulse(Input &input, uint32_t bits, uint64_t stamp, uint64_t received) {
        if (!timed_ || camera_) {
            input.pulse |= bits;
            return;
        }
        const uint64_t event_time = stamps_.time(EventStamps::kKeys, stamp, received);
        const int64_t at = queue_.stamp(int64_t(event_time), int64_t(received), queue_.pulse_tail());
        queue_.add_pulse(at, bits);
    }

    // Before the frame's ticks. When nothing will tick, pending input goes to the view now, and what was tapped
    // meanwhile is dropped: a key tapped during a race countdown is not held on the first tick after "go".
    void begin_frame(Input &input, bool simulating, uint64_t wall_ns) {
        if (!simulating) {
            commit_pending(input);
            queue_.drop_presses();
            input.consume_all();
        } else if (!timed_) {
            input.arrived(wall_ns);
        }
    }

    // The input for the tick starting at |sim_ns|; advances |sim_ns| to its end. --frames is deterministic with no
    // wall clock to place events on, so each of its ticks takes everything waiting.
    void take_tick(Input &input, uint64_t &sim_ns, uint64_t tick_ns, bool frames_mode) {
        tick_contributed_ = false;
        if (frames_mode) {
            commit_pending(input);
            queue_.take_taps();
            input.consume_all();
            input.pulse |= queue_.take_pulses(INT64_MAX);
            return;
        }
        const uint64_t start = sim_ns;
        sim_ns += tick_ns;
        if (timed_) {
            const size_t edges = queue_.pending_edges();
            const auto reports =
                    queue_.take(int64_t(sim_ns), [&input](const TimedInput::Report &report) { apply(input, report); });
            const bool folded_edges = queue_.take_folded_edges();
            input.pulse |= queue_.pulse;
            tick_contributed_ = reports != 0 || edges != queue_.pending_edges() || folded_edges || queue_.pulse != 0;
        } else {
            input.take_tick(start, sim_ns);
        }
    }

    bool tick_contributed() const { return tick_contributed_; }

    // The movement buttons a tick holds: its own key state and taps, or (legacy) the keys as last polled.
    uint32_t held(const std::set<std::string> &held_codes) const {
        if (camera_) {
            return 0;
        }
        if (!timed_) {
            return binds_.held(held_codes) | command_held_;
        }
        return binds_.held(queue_.keys) | binds_.held(queue_.taps) | command_held_;
    }

    // ---- free cameras (freecam, spectator free look) ----------------------------------------------------------

    // While a free camera is on, mouse motion turns |camera| and the movement keys only fly it. Neither reaches the
    // counted view, the timed queue or a tick, so every tick sees a player with the mouse still and nothing held.
    void divert(Input *camera) { camera_ = camera; }

    bool diverted() const { return camera_ != nullptr; }

    // A free camera starts or stops. Every held key lets go and stays released until it is pressed again, so a key
    // repeat can't walk the body after the camera comes back, or fly the camera after it leaves. Motion already made
    // goes into the view first: the next command has the view the player saw.
    void release_until_keyup(Input &input, std::set<std::string> &held_codes) {
        commit_pending(input);
        for (const auto &code : held_codes) {
            until_keyup_.insert(code);
        }
        held_codes.clear();
        press_order_.clear();
        input.held = 0;
        input.pulse = 0;
        input.null_presses.clear();
        input.w_release.reset();
        queue_.release_keys();
    }

    // Whether to drop this key event: a repeat of a key release_until_keyup let go, until its key-up or a fresh press.
    bool released_until_keyup(const std::string &code, bool down, bool repeat) {
        if (!down || !repeat) {
            until_keyup_.erase(code);
            return false;
        }
        return until_keyup_.contains(code);
    }

    // Motion still pending was made at the old sensitivity, so it goes into the view first.
    void set_sensitivity(Input &input, double sensitivity) {
        if (sensitivity == input.sensitivity) {
            return;
        }
        commit_pending(input);
        input.set_sensitivity(sensitivity);
    }

    void set_mouse_scales(Input &input, double yaw, double pitch) {
        if (yaw == input.m_yaw && pitch == input.m_pitch) return;
        commit_pending(input);
        input.set_mouse_scales(yaw, pitch);
    }

    // The render camera's view: the input plus everything not yet in a tick. The queue keeps it.
    Input preview(const Input &input) const {
        Input view = input;
        view.consume_all();
        queue_.peek([&view](const TimedInput::Report &report) { apply(view, report); });
        return view;
    }

    double pending_counts(const Input &input) const { return input.pending_counts() + queue_.pending_x; }

    // ---- barriers: every client transition uses one; none may leave a released key held -----------------------

    // Capture on or off (menu, focus change, replay controls), chat open or close: nothing held, nothing pending.
    // Action repeat suppression survives capture changes; losing keyboard ownership resets it separately.
    // Held keys are cleared rather than resynced from SDL_GetKeyboardState: a key-up lost while the menu had focus or
    // while SDL restarted its raw-input thread is missing from SDL's state too, so a resync would invent a hold.
    void release(Input &input, std::set<std::string> &held_codes) {
        until_keyup_.clear();
        held_codes.clear();
        press_order_.clear();
        input.clear();
        queue_.reset();
    }

    // A new attempt, seek or the end of spectating: the clock and pending input start again, physical holds carry
    // over.
    void restart(Input &input, const std::set<std::string> &held_codes) {
        // The physical holds carry over, and so does what Release W on jump knows about them, as on the website.
        const WRelease w_release = input.w_release;
        input.clear();
        input.w_release = w_release;
        queue_.reset();
        // In press order, as the website seeds from its held codes: null binds keep the newest of two opposite keys.
        held_scratch_.clear();
        for (const auto &code : press_order_) {
            if (held_codes.contains(code) && binds_.of(code)) {
                held_scratch_.push_back(code);
            }
        }
        queue_.seed_keys(held_scratch_);
    }

    // Settings applied (the binds may have changed): keys and pulses released, pending view motion kept.
    void settings_changed(Input &input, std::set<std::string> &held_codes) {
        input.held = 0;
        input.pulse = 0;
        held_codes.clear();
        press_order_.clear();
        queue_.release_keys();
    }

private:
    static constexpr size_t held_codes_capacity = 256;

    bool timed_ = true;
    bool tick_contributed_ = false;
    uint32_t command_held_ = 0;
    TimedInput queue_;
    BindTable binds_;
    EventStamps stamps_;
    KeyPresses presses_;
    std::vector<std::string> held_scratch_;
    // The held key and button codes in the order they went down (wheel notches aren't holds).
    std::vector<std::string> press_order_;
    std::set<std::string> until_keyup_;
    Input *camera_ = nullptr;

    static void apply(Input &input, const TimedInput::Report &report) {
        input.motion_events += report.reports;
        input.yaw_counts += report.x;
        input.pitch = std::clamp(input.pitch + report.p, report.pitch_min, report.pitch_max);
    }

    void note_press_order(const std::string &code, bool down) {
        const auto held = std::find(press_order_.begin(), press_order_.end(), code);
        if (held != press_order_.end()) {
            press_order_.erase(held);
        }
        if (down) {
            press_order_.push_back(code);
        }
    }

    void commit_pending(Input &input) {
        queue_.flush([&input](const TimedInput::Report &report) { apply(input, report); });
    }
};

}  // namespace native
