#pragma once
#include "medal_plan.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <optional>
#include <string_view>
#include <utility>

// A map medal on the finish card, from the finish on: when the dot leaves, when the new medal hits, what the hit sets
// off, the record's crown (web hud/medal.ts). Everything is worked out from the HUD's clock, so a slow frame can't pull
// the picture and the sounds apart and stopping leaves nothing behind.
namespace native {

// Sounds that are due at a moment on the HUD's clock.
class ResultSounds {
public:
    struct Cue {
        std::string_view id;
        double at = 0;
        float gain = 1;
        float rate = 1;
    };

    // What has to go quiet now, those already playing too.
    enum class Cut : uint8_t { none, medal, all };

    // `id` has to outlive the cue: a literal.
    void add(std::string_view id, double at, float gain = 1, float rate = 1) {
        if (count_ < cues_.size()) cues_[count_++] = {id, at, gain, rate};
    }

    template <class Play>
    void tick(double now, Play &&play) {
        for (size_t i = 0; i < count_;) {
            if (cues_[i].at > now) {
                ++i;
                continue;
            }
            const Cue cue = cues_[i];
            cues_[i] = cues_[--count_];
            play(cue.id, cue.gain, cue.rate);
        }
    }

    void cut_medal() {
        const auto end = std::remove_if(cues_.begin(), cues_.begin() + ptrdiff_t(count_), [](const Cue &cue) {
            return medal_sound(cue.id);
        });
        count_ = size_t(end - cues_.begin());
        cut_ = std::max(cut_, Cut::medal);
    }

    void cut_all() {
        count_ = 0;
        cut_ = Cut::all;
    }

    Cut take_cut() { return std::exchange(cut_, Cut::none); }

    static bool medal_sound(std::string_view id) { return id.starts_with("medal_") && id != "medal_pop"; }

    // A sound of the result: a restart cuts it.
    static bool result_sound(std::string_view id) {
        return medal_sound(id) || id.starts_with("finish") || id == "stamp" || id == "count_tick";
    }

    size_t waiting() const { return count_; }

private:
    std::array<Cue, 32> cues_{};
    size_t count_ = 0;
    Cut cut_ = Cut::none;
};

// What a medal's hit does around it. Lengths are the card's em, times ms.
struct MedalImpact {
    struct Ring {
        float ms = 0;
        float to = 0;
        float delay = 0;
        UiColor color{};
    };

    int shards = 0;
    // Launch speed and half a shard's length, in twice the card's width; how heavy they are.
    float power = 0;
    float size = 0;
    float gravity = 1;
    std::array<UiColor, 6> colors{};
    size_t color_count = 0;
    // The picture comes this much closer for this long, and the card goes down with it.
    float push = 1;
    float push_ms = 0;
    float dip = 0;
    std::array<Ring, 3> rings{};
    size_t ring_count = 0;
    // The light that crosses the time.
    float sweep_ms = 0;
    float glow_ms = 0;
    float rays_ms = 0;
};

// Bronze first.
inline constexpr std::array<MedalImpact, 4> medal_impacts = {{
        {
                .shards = 9,
                .power = .34f,
                .size = .009f,
                .colors = {medal_looks[0].light, medal_looks[0].middle},
                .color_count = 2,
                .push = 1.004f,
                .push_ms = 240,
                .dip = .33f,
        },
        {
                .shards = 16,
                .power = .44f,
                .size = .01f,
                .colors = {medal_looks[1].light, medal_looks[1].middle, UiColor{1, 1, 1, 1}},
                .color_count = 3,
                .push = 1.008f,
                .push_ms = 280,
                .dip = .46f,
                .rings = {MedalImpact::Ring{480, 1.7f, 0, medal_looks[1].middle}},
                .ring_count = 1,
        },
        {
                .shards = 34,
                .power = .62f,
                .size = .012f,
                .colors =
                        {medal_looks[2].light,
                         medal_looks[2].middle,
                         UiColor{1, .965f, .816f, 1},
                         UiColor{1, .604f, .235f, 1}},
                .color_count = 4,
                .push = 1.018f,
                .push_ms = 380,
                .dip = .66f,
                .rings =
                        {MedalImpact::Ring{560, 2.1f, 0, medal_looks[2].middle},
                         MedalImpact::Ring{700, 2.8f, 90, medal_looks[2].light}},
                .ring_count = 2,
                .sweep_ms = 760,
                .glow_ms = 1100,
        },
        {
                .shards = 64,
                .power = .86f,
                .size = .014f,
                .gravity = .8f,
                .colors =
                        {medal_looks[3].light,
                         medal_looks[3].middle,
                         medal_looks[3].dark,
                         UiColor{1, 1, 1, 1},
                         UiColor{1, .608f, .91f, 1},
                         UiColor{.553f, 1, .851f, 1}},
                .color_count = 6,
                .push = 1.035f,
                .push_ms = 520,
                .dip = .92f,
                .rings =
                        {MedalImpact::Ring{460, 2.2f, 0, UiColor{1, 1, 1, 1}},
                         MedalImpact::Ring{720, 3.3f, 70, medal_looks[3].middle},
                         MedalImpact::Ring{900, 4.2f, 150, medal_looks[3].dark}},
                .ring_count = 3,
                .sweep_ms = 980,
                .glow_ms = 1500,
                .rays_ms = 1900,
        },
}};

inline const MedalImpact &medal_impact(Medal medal) {
    return medal_impacts[medal_index(medal)];
}

// How much closer the picture is at the part `share` of a push (web hud/push.ts): quickly there, slowly back.
inline float medal_push(float share, float zoom) {
    constexpr float peak = .18f, quarter_turn = 1.5707963f;
    if (share <= 0 || share >= 1) return 1;
    const float near_peak =
            share < peak ? std::sin(share / peak * quarter_turn) : std::pow(1 - (share - peak) / (1 - peak), 3.f);
    return 1 + (zoom - 1) * near_peak;
}

class MedalMoment {
public:
    static constexpr double never = 1e18;

    bool shown() const { return shown_; }

    const MedalResult &result() const { return result_; }

    const MedalPlan &plan() const { return plan_; }

    // What is in the slot once everything has landed.
    Medal held() const { return result_.now; }

    // Moments on the HUD's clock, `never` for what doesn't happen.
    double leaves() const { return leaves_; }

    double hit() const { return hit_; }

    // When the medal that was already there comes down again, for a record.
    double beats() const { return beats_; }

    double crown_lands() const { return crown_lands_; }

    // The picture was put right at this moment: it is all there and only fades in.
    double settled() const { return settled_; }

    // The crown is there from the start: your old best held the record.
    bool crowned() const { return crowned_; }

    // Reduced motion: the finished picture fades in.
    bool still() const { return still_; }

    // The place, the points and the XP may come from here on.
    double numbers() const { return numbers_; }

    double fade_from() const { return started_; }

    // Where the rail is filled to and where the dot stands, for a settled picture.
    double settled_fill() const { return settled_fill_; }

    std::optional<double> settled_dot() const { return settled_dot_; }

    const MedalLine &line() const { return line_; }

    // What it said before the new medal landed.
    const MedalLine &old_line() const { return old_line_; }

    // The run on the card. The dot leaves `lead` seconds from now.
    void show(const MedalResult &result, double now, double lead, bool still, ResultSounds &sounds) {
        stop();
        shown_ = true;
        result_ = result;
        plan_ = medal_plan(result);
        still_ = still;
        started_ = now;
        const bool fresh = plan_.kind == MedalKind::fresh;
        crowned_ = plan_.crowned && result.now != Medal::none;
        line_ = medal_line(
                result.now, result.ms, result.times, result.record, crowned_ && plan_.kind == MedalKind::slower
        );
        old_line_ = result.best ? medal_line(result.before, *result.best, result.times, result.record, plan_.crowned)
                                : medal_aim_line(result.before, result.times);
        if (still) {
            leaves_ = numbers_ = now;
            if (fresh) hit_ = now;
            if (fresh) sounds.add(sound(result.now), now + still_sound_seconds);
            return;
        }
        leaves_ = now + lead;
        numbers_ = leaves_ + seconds(plan_.numbers);
        if (!fresh) return;
        for (size_t i = 0; i < plan_.pass_count; ++i) {
            const auto &pass = plan_.passes[i];
            if (!pass.last && pass.medal != Medal::diamond)
                sounds.add(pass_sounds[medal_index(pass.medal)], leaves_ + seconds(pass.at));
        }
        hit_ = leaves_ + seconds(*plan_.hit);
        sounds.add(sound(result.now), hit_);
        if (plan_.swell) {
            dark_from_ = leaves_;
            sounds.add("medal_swell", leaves_);
        }
    }

    // The record is confirmed: the crown comes down on the medal, which comes down again itself unless it only just
    // did. Returns when the crown leaves: the record's tune goes with it.
    double record(double now, ResultSounds &sounds) {
        if (!shown_) return now;
        constexpr double fresh_seconds = 1.5;
        const Medal medal = held();
        const double numbers_after_hit = seconds(medal_times::numbers), swell = seconds(medal_times::swell);
        const double numbers_in = std::max(0., numbers_ - now);
        double leaves = std::max(numbers_in - numbers_after_hit, 0.) + now;
        if (medal != Medal::none && (hit_ == never || now - hit_ > fresh_seconds)) {
            const double touches = seconds(medal_times::hit[medal_index(medal)]);
            hit_ = now + (still_ ? 0 : numbers_in + swell + touches);
            numbers_ = still_ ? now : hit_ + numbers_after_hit;
            sounds.add(sound(medal), hit_);
            if (!still_) {
                beats_ = hit_;
                dark_from_ = hit_ - touches - swell;
                sounds.add("medal_swell", *dark_from_);
            }
        }
        if (hit_ != never) leaves = std::max(leaves, hit_ + seconds(medal_times::crown));
        if (still_) leaves = now;
        crown_lands_ = still_ ? now : leaves + seconds(medal_times::crown_lands);
        crowned_ = false;
        sounds.add("medal_crown", still_ ? now + still_sound_seconds : crown_lands_);
        return leaves;
    }

    // The verdict's own reading, usually the same. Where it differs the server is right, and it's put right quietly.
    void verdict(const MedalTimes &times, Medal before, Medal now_held, double now, ResultSounds &sounds) {
        if (!shown_ || (now_held == result_.now && times == result_.times)) return;
        sounds.cut_medal();
        result_.times = times;
        result_.before = before;
        result_.now = now_held;
        settle(now, false);
    }

    // The run was refused: back to what you had before it.
    void refuse(double now, ResultSounds &sounds) {
        if (!shown_ || settled_ != never) return;
        if (hit_ != never && now < hit_) sounds.cut_medal();
        result_.now = result_.before;
        settle(now, true);
    }

    void stop() { *this = {}; }

    // How far the scene is darkened, 0 to 1.
    float dark(double now) const {
        constexpr float clears_ms = 420;
        if (!dark_from_ || now <= *dark_from_ || hit_ == never) return 0;
        const float since_hit = float(now - hit_) * 1000;
        if (since_hit >= clears_ms) return 0;
        constexpr UiCurve ease_out{0, 0, .58f, 1}, ease_in{.42f, 0, 1, 1};
        if (since_hit > 0) return 1 - ease_out.at(since_hit / clears_ms);
        return ease_in.at(float(now - *dark_from_) * 1000 / float(medal_times::swell));
    }

    // The picture's zoom at this moment, 1 for none.
    float push(double now) const {
        if (hit_ == never || still_ || held() == Medal::none) return 1;
        const auto &hit = medal_impact(held());
        return medal_push(float(now - hit_) * 1000 / hit.push_ms, hit.push);
    }

private:
    static constexpr double still_sound_seconds = .12;
    static constexpr std::array<std::string_view, 4> hit_sounds = {
            "medal_bronze", "medal_silver", "medal_gold", "medal_diamond"
    };
    static constexpr std::array<std::string_view, 4> pass_sounds = {
            "medal_pass_bronze", "medal_pass_silver", "medal_pass_gold", ""
    };

    bool shown_ = false;
    MedalResult result_;
    MedalPlan plan_;
    MedalLine line_;
    MedalLine old_line_;
    double started_ = 0;
    double leaves_ = never;
    double hit_ = never;
    double beats_ = never;
    double numbers_ = 0;
    double crown_lands_ = never;
    double settled_ = never;
    double settled_fill_ = 0;
    std::optional<double> settled_dot_;
    std::optional<double> dark_from_;
    bool crowned_ = false;
    bool still_ = false;

    static constexpr double seconds(double ms) { return ms / 1000; }

    static std::string_view sound(Medal medal) { return hit_sounds[medal_index(medal)]; }

    // The finished picture for what `result_` says now: no hit, no slide.
    void settle(double now, bool refused) {
        const MedalResult result = result_;
        const bool still = still_;
        stop();
        shown_ = true;
        still_ = still;
        result_ = result;
        settled_ = started_ = leaves_ = now;
        plan_ = medal_plan(result);
        plan_.rail = medal_rail(result);
        crowned_ = result.best && result.record && *result.best <= *result.record && result.now != Medal::none;
        const std::optional<uint32_t> time = refused ? result.best : std::optional(result.ms);
        if (time) {
            settled_dot_ = plan_.rail.at(*time);
            settled_fill_ = plan_.rail.at(refused || !result.best ? *time : std::min(*time, *result.best));
        }
        line_ = time ? medal_line(result.now, *time, result.times, result.record, crowned_ && refused)
                     : medal_aim_line(result.now, result.times);
    }
};

}  // namespace native
