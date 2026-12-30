#pragma once
#include "hud_text.hpp"
#include "ui_motion.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <optional>
#include <string_view>

// Map medals, and what a finish does for yours, as numbers: where the four carrots stand on the finish card's rail, how
// the dot gets there, when each thing happens and what the line says. The website's own plan (web medals.ts and
// hud/medal-plan.ts), kept the same to the millisecond by medal_plan_vectors.json.
namespace native {

enum class Medal : uint8_t { none, bronze, silver, gold, diamond };

inline constexpr std::array medal_ids = {Medal::bronze, Medal::silver, Medal::gold, Medal::diamond};

// Bronze is 0: for tables with an entry for each medal.
constexpr size_t medal_index(Medal medal) {
    return medal == Medal::none ? 0 : size_t(medal) - 1;
}

// As the server and the menu write them.
inline constexpr std::array<const char *, 4> medal_keys = {"bronze", "silver", "gold", "diamond"};

inline Medal medal_named(std::string_view name) {
    for (const auto medal : medal_ids)
        if (name == medal_keys[medal_index(medal)]) return medal;
    return Medal::none;
}

struct MedalLook {
    std::string_view name;
    UiColor light;
    UiColor middle;
    UiColor dark;
};

inline constexpr std::array<MedalLook, 4> medal_looks = {{
        {"Bronze", {.965f, .784f, .588f, 1}, {.788f, .51f, .29f, 1}, {.561f, .325f, .157f, 1}},
        {"Silver", {.957f, .965f, .98f, 1}, {.773f, .8f, .847f, 1}, {.553f, .588f, .651f, 1}},
        {"Gold", {1, .914f, .639f, 1}, {.949f, .714f, .157f, 1}, {.788f, .541f, .11f, 1}},
        {"Diamond", {.839f, .984f, 1, 1}, {.361f, .784f, 1, 1}, {.478f, .302f, 1, 1}},
}};

inline const MedalLook &medal_look(Medal medal) {
    return medal_looks[medal_index(medal)];
}

// A map's times in ms: a run at or under one has that medal. 0: the map has no such medal.
struct MedalTimes {
    std::array<uint32_t, 4> ms{};

    uint32_t at(Medal medal) const { return medal == Medal::none ? 0 : ms[medal_index(medal)]; }

    bool operator==(const MedalTimes &) const = default;
};

// The best medal a time is good for.
inline Medal medal_for(uint32_t ms, const MedalTimes &times) {
    for (size_t i = medal_ids.size(); i-- > 0;)
        if (times.ms[i] && ms <= times.ms[i]) return medal_ids[i];
    return Medal::none;
}

// The next medal up, or none when there is none left.
inline Medal next_medal(Medal medal, const MedalTimes &times) {
    if (medal == Medal::diamond) return Medal::none;
    const auto next = Medal(uint8_t(medal) + 1);
    return times.at(next) ? next : Medal::none;
}

// What a finish did: your medal before the run and after it, this run, your best before it and the record as it was
// known at the finish. Times in ms.
struct MedalResult {
    MedalTimes times;
    Medal before = Medal::none;
    Medal now = Medal::none;
    uint32_t ms = 0;
    std::optional<uint32_t> best;
    std::optional<uint32_t> record;
};

// Everything in ms.
namespace medal_times {
// After the finish: the dot leaves. The time has flown in, its digits have locked and the card is there.
inline constexpr int lead = 700;
// The way to the Diamond and the swell under it, whatever the distance.
inline constexpr int swell = 608;
// The dot stops at the Diamond while the carrot comes down, then rolls out what is left.
inline constexpr int hold = 150;
inline constexpr int roll_out = 260;
// The carrot's fall into the big slot, spring and all, and until it hits: the sound, the shards, the push.
inline constexpr std::array fall = {380, 460, 580, 720};
inline constexpr std::array hit = {76, 92, 116, 144};
// After the hit, or once the dot stands still: the place, the points and the XP may count.
inline constexpr int numbers = 280;
// After the hit a confirmed record's crown leaves, and after that it lands.
inline constexpr int crown = 700;
inline constexpr int crown_lands = 350;
}  // namespace medal_times

namespace medal_curves {
inline constexpr UiCurve slide{.65f, 0, .35f, 1};
// To the Diamond it speeds up and stops dead.
inline constexpr UiCurve rush{.6f, 0, .75f, .75f};
inline constexpr UiCurve roll_out{.16f, 1, .3f, 1};
}  // namespace medal_curves

// The share of the time at which `curve` has gone the share `way` of the way.
inline double when_at(const UiCurve &curve, double way) {
    const auto axis = [](double t, double first, double second) {
        const double rest = 1 - t;
        return 3 * rest * rest * t * first + 3 * rest * t * t * second + t * t * t;
    };
    double low = 0, high = 1;
    constexpr int halvings = 30;
    for (int i = 0; i < halvings; ++i) {
        const double middle = (low + high) / 2;
        (axis(middle, curve.y1, curve.y2) < way ? low : high) = middle;
    }
    return axis((low + high) / 2, curve.x1, curve.x2);
}

// Reads left to right, slow to fast, on a logarithm: 5% faster is the same step anywhere. The carrots keep room for
// their times, so the way between two of them is stretched where two medals are close together.
struct MedalRail {
    struct Mark {
        Medal medal = Medal::none;
        double ms = 0;
        double x = 0;
    };

    // Slowest first; no Diamond on a map without one.
    std::array<Mark, 4> marks{};
    size_t count = 0;
    double slow = 0;
    double fast = 0;

    // 0 (the slow end) to 1.
    double at(double ms) const {
        if (ms >= slow) return 0;
        Mark before{Medal::none, slow, 0};
        for (size_t i = 0; i <= count; ++i) {
            const Mark next = i < count ? marks[i] : Mark{Medal::none, fast, 1};
            if (ms > next.ms) return before.x + (next.x - before.x) * share(ms, before.ms, next.ms);
            before = next;
        }
        return 1;
    }

    static double share(double ms, double slow, double fast) { return std::log(slow / ms) / std::log(slow / fast); }
};

// `fit`: the times the dot has to stand at; 0 is none.
inline MedalRail medal_rail(const MedalTimes &times, std::array<double, 2> fit) {
    // The least distance between two carrots, and how far they keep from the ends.
    constexpr double room = .17, first_from = .1, last_to = .925;
    MedalRail rail;
    for (const auto medal : medal_ids)
        if (times.at(medal)) rail.marks[rail.count++] = {medal, double(times.at(medal)), 0};
    if (!rail.count) return rail;
    const double bronze = times.at(Medal::bronze);
    const double slowest = std::max(0., std::max(fit[0], fit[1]));
    rail.slow = std::max(bronze * 1.12, std::min(bronze * 2, slowest * 1.05));
    rail.fast = rail.marks[rail.count - 1].ms * .943;
    for (const double ms : fit)
        if (ms > 0) rail.fast = std::min(rail.fast, ms * .985);
    for (size_t i = 0; i < rail.count; ++i) {
        const double least = i ? rail.marks[i - 1].x + room : first_from;
        rail.marks[i].x = std::max(MedalRail::share(rail.marks[i].ms, rail.slow, rail.fast), least);
    }
    double end = last_to;
    for (size_t i = rail.count; i-- > 0;) {
        rail.marks[i].x = std::min(rail.marks[i].x, end);
        end = rail.marks[i].x - room;
    }
    return rail;
}

inline MedalRail medal_rail(const MedalResult &result) {
    return medal_rail(result.times, {double(result.ms), double(result.best.value_or(0))});
}

// fresh: a medal you didn't have. better: a better time, the same medal. slower: neither.
enum class MedalKind : uint8_t { fresh, better, slower };

struct MedalStep {
    double from = 0;
    double to = 0;
    int ms = 0;
    UiCurve curve{};
};

struct MedalPass {
    Medal medal = Medal::none;
    // After the dot leaves, in ms.
    int at = 0;
    // The one that lands.
    bool last = false;
};

struct MedalPlan {
    MedalKind kind = MedalKind::slower;
    MedalRail rail;
    // The dot's way: from your old best (the slow end on a first finish) to this run.
    std::array<MedalStep, 3> steps{};
    size_t step_count = 0;
    std::array<MedalPass, 4> passes{};
    size_t pass_count = 0;
    // After the dot leaves, in ms: the new medal hits its slot, and the place, the points and the XP may come.
    std::optional<int> hit;
    int numbers = 0;
    // The scene goes dark on the way there.
    bool swell = false;
    // Your old best held the record: the crown is on the carrot from the start.
    bool crowned = false;

    int length_ms() const {
        int total = 0;
        for (size_t i = 0; i < step_count; ++i)
            total += steps[i].ms;
        return total;
    }

    // Where the dot is, `ms` after it left.
    double dot(double ms) const {
        for (size_t i = 0; i < step_count; ++i) {
            const auto &step = steps[i];
            if (ms < step.ms) return step.from + (step.to - step.from) * step.curve.at(float(ms / step.ms));
            ms -= step.ms;
        }
        return step_count ? steps[step_count - 1].to : 0;
    }
};

namespace medal_detail {
inline void plan_calm(MedalPlan &plan, double from, double to) {
    const double longest = plan.kind == MedalKind::better ? 900 : 620;
    const int ms = int(std::lround(std::min(longest, 380 + 900 * std::abs(to - from))));
    plan.steps[plan.step_count++] = {from, to, ms, medal_curves::slide};
    plan.numbers = ms;
}

inline void plan_landing(MedalPlan &plan, const MedalResult &result, double from, double to) {
    std::array<MedalRail::Mark, 4> won{};
    size_t won_count = 0;
    for (size_t i = 0; i < plan.rail.count; ++i) {
        const auto &mark = plan.rail.marks[i];
        if (mark.medal > result.before && mark.medal <= result.now) won[won_count++] = mark;
    }
    const double goal = won_count ? won[won_count - 1].x : to;
    plan.swell = result.now == Medal::diamond;
    const int slide =
            plan.swell ? medal_times::swell : int(std::lround(std::min(1050., 520 + 900 * std::abs(to - from))));
    const UiCurve curve = plan.swell ? medal_curves::rush : medal_curves::slide;
    const double stop = plan.swell ? std::max(from, goal) : to;
    // A medal kept from before its time was set again can stand to the left of the dot: it is passed as the dot leaves.
    const auto when = [&](double x) {
        if (stop - from < 1e-6) return 0;
        return int(std::lround(slide * when_at(curve, std::clamp((x - from) / (stop - from), 0., 1.))));
    };
    for (size_t i = 0; i < won_count; ++i)
        plan.passes[plan.pass_count++] = {won[i].medal, when(won[i].x), won[i].medal == result.now};
    int lands = slide;
    if (plan.pass_count && plan.swell)
        plan.passes[plan.pass_count - 1].at = slide;
    else if (plan.pass_count)
        lands = plan.passes[plan.pass_count - 1].at;
    plan.steps[plan.step_count++] = {from, stop, slide, curve};
    if (plan.swell) {
        plan.steps[plan.step_count++] = {stop, stop, medal_times::hold, medal_curves::slide};
        plan.steps[plan.step_count++] = {stop, to, medal_times::roll_out, medal_curves::roll_out};
    }
    plan.hit = lands + medal_times::hit[medal_index(result.now)];
    plan.numbers = *plan.hit + medal_times::numbers;
}
}  // namespace medal_detail

inline MedalPlan medal_plan(const MedalResult &result) {
    MedalPlan plan;
    plan.rail = medal_rail(result);
    const double from = result.best ? plan.rail.at(*result.best) : 0;
    const double to = plan.rail.at(result.ms);
    plan.kind = result.now > result.before                 ? MedalKind::fresh
                : !result.best || result.ms < *result.best ? MedalKind::better
                                                           : MedalKind::slower;
    plan.crowned = result.best && result.record && *result.best <= *result.record;
    if (plan.kind == MedalKind::fresh)
        medal_detail::plan_landing(plan, result, from, to);
    else
        medal_detail::plan_calm(plan, from, to);
    return plan;
}

// "14.100", "1:24.330": a time without its empty minutes; also what is left ("1.283").
inline void format_short_time(HudLabel<24> &label, int64_t ms) {
    ms = std::max<int64_t>(0, ms);
    const auto minutes = unsigned(ms / 60'000), seconds = unsigned(ms % 60'000 / 1000), rest = unsigned(ms % 1000);
    if (minutes >= 60)
        label.format("%u:%02u:%02u.%03u", minutes / 60, minutes % 60, seconds, rest);
    else if (minutes)
        label.format("%u:%02u.%03u", minutes, seconds, rest);
    else
        label.format("%u.%03u", seconds, rest);
}

// The line under the medal's name, in pieces: `at` is set in bold, `left` counts down with the dot.
struct MedalLine {
    HudLabel<40> before;
    HudLabel<24> at;
    HudLabel<8> after;
    HudLabel<24> left;
    HudLabel<16> end;
};

namespace medal_detail {
inline void name_next(MedalLine &line, Medal next, const MedalTimes &times) {
    const auto name = medal_look(next).name;
    line.before.format("%.*s at ", int(name.size()), name.data());
    format_short_time(line.at, times.at(next));
}
}  // namespace medal_detail

// The next one up, when there is no time of yours to say how far it is.
inline MedalLine medal_aim_line(Medal medal, const MedalTimes &times) {
    MedalLine line;
    if (const auto next = next_medal(medal, times); next != Medal::none) medal_detail::name_next(line, next, times);
    return line;
}

// What to go for next, for a run in `ms` with the medal `medal`. `held`: your best is the record, and this run isn't
// better.
inline MedalLine
medal_line(Medal medal, uint32_t ms, const MedalTimes &times, std::optional<uint32_t> record, bool held = false) {
    MedalLine line;
    if (const auto next = next_medal(medal, times); next != Medal::none) {
        medal_detail::name_next(line, next, times);
        line.after.assign(", ");
        format_short_time(line.left, int64_t(ms) - times.at(next));
        line.end.assign(" to go");
        return line;
    }
    if (!record) {
        line.before.assign("The highest medal on this map");
        return line;
    }
    line.before.assign(held ? "Your record is " : "Record ");
    format_short_time(line.at, *record);
    if (held) return line;
    line.after.assign(", ");
    format_short_time(line.left, std::abs(int64_t(ms) - int64_t(*record)));
    line.end.assign(ms < *record ? " faster" : " to go");
    return line;
}

}  // namespace native
