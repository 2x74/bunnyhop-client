#pragma once
#include "hud_earned.hpp"
#include "hud_scoreboard.hpp"
#include <array>
#include <optional>

namespace native {
enum class ResultStamp { pending, finished, personal_best, world_record, rejected };

// What to press now (website hud/result.ts setNext): go again, with who is just ahead when that's known, and the next
// map.
struct ResultNext {
    bool offered = false;
    // The map Enter goes to; emptied once Enter was pressed. Its row stays.
    HudLabel<96> map;
    HudLabel<96> name;
    HudLabel<16> tier;
    NameColor tier_color = {.72f, .69f, .64f, 1};
    HudLabel<96> detail;
    HudLabel<112> behind;
};

// Why a run isn't on the board, in the server's or the run service's own words (ui/run-service.ts), short enough for
// the card and a toast.
inline std::string unranked_line(std::string_view status, const nlohmann::json &message) {
    constexpr unsigned longest_columns = 110;
    auto reason = json_text(message, "message", 400);
    // The first sentence says why; what follows is where the replay is and when it is sent again.
    if (const auto end = reason.find(". "); end != std::string::npos) reason.resize(end);
    while (reason.ends_with('.'))
        reason.pop_back();
    if (status == "rejected") {
        const bool checked = !json_text(message, "id").empty();
        if (reason.empty()) return checked ? "Not accepted: the replay didn't check out." : "Not submitted.";
        reason = (checked ? "Not accepted: " : "Not submitted: ") + reason;
    } else if (reason.empty())
        return status == "kept" ? "Saved on this device." : "Couldn't submit. Saved on this device.";
    auto shown = text_prefix(reason, longest_columns);
    shown += shown.size() < reason.size() ? "…" : ".";
    return json_flag(message, "sendsLater") ? shown + " It uploads by itself later." : shown;
}

class HudResult {
public:
    uint64_t generation = ~uint64_t(0);
    ResultStamp stamp = ResultStamp::finished;
    double started = -100;
    double seconds = 0;
    std::optional<double> delta;
    // The place on the map, the points and the XP of a verified run; then what it earned, a row each.
    unsigned points = 0;
    unsigned xp = 0;
    HudLabel<48> xp_next;
    double verified = -100;
    EarnedRows earned;
    ResultNext next;
    // The submission line under the time, as on the website's result card.
    HudLabel<160> status_line;
    bool status_bad = false;
    // The Daily Challenge's line under a verified run (ui/daily-native.ts): its place, or why it didn't count.
    HudLabel<128> daily_line;
    bool daily_good = false;
    double record_started = -100;
    HudLabel<48> restart_hint;
    HudLabel<16> restart_key;

    // The card goes: everything stops at once, and what had no turn yet is told later (EarnedRows::take_left).
    void reset() {
        started = -100;
        next = {};
        earned.stop();
    }

    // The hint names the restart bind, as on the website. No hint when restart is unbound.
    void restart_bind(std::string_view code) {
        if (code.starts_with("Key"))
            code.remove_prefix(3);
        else if (code.starts_with("Digit"))
            code.remove_prefix(5);
        restart_hint.assign("");
        restart_key.assign(code);
        if (!code.empty()) restart_hint.format("%.*s to go again", int(code.size()), code.data());
    }

    void finish(uint64_t attempt, double time, double now, std::optional<double> pb, bool pending) {
        if (generation == attempt && started > -100) return;
        generation = attempt;
        started = now;
        seconds = time;
        delta = pb ? std::optional<double>((std::round(time * 1000) - std::round(*pb * 1000)) / 1000) : std::nullopt;
        stamp = pending ? ResultStamp::pending : ResultStamp::finished;
        points = xp = 0;
        xp_next.assign("");
        verified = -100;
        next = {};
        earned.stop();
        status_line.assign(pending ? "Submitting…" : "Not submitted.");
        status_bad = false;
        daily_line.assign("");
        record_started = -100;
    }

    // A finish under the leaderboard's minimum length (run_length.hpp): no PB, no upload, the reason on the card.
    void too_short(std::string_view line) {
        stamp = ResultStamp::rejected;
        delta.reset();
        status_line.assign(line);
        status_bad = true;
    }

    // Nothing could be submitted: the replay itself failed. Without this the card would say "Submitting…" for good.
    void failed(std::string_view line) {
        stamp = ResultStamp::rejected;
        status_line.assign(line);
        status_bad = true;
    }

    // Up until the next attempt, as on the website: reset() takes it down.
    bool visible(double now) const { return started > -100 && now >= started; }

    // The menu's messages about what a run earned and where to go next. `shown`: the HUD can be seen.
    void earned_message(std::string_view type, const nlohmann::json &message, double now, bool shown) {
        const bool here = shows(message) && shown;
        const auto generation_of = message.value("generation", ~uint64_t(0));
        const auto beats = message.value("beats", nlohmann::json::array());
        if (type == "runEarned") {
            if (!here) {
                earned.refuse(generation_of, beats);
                return;
            }
            points = message.value("points", 0u);
            xp = message.value("xp", 0u);
            xp_next.assign(json_text(message, "xpNext", 47));
            verified = now;
            earned.begin(generation_of, beats, now, stamp == ResultStamp::world_record);
        } else if (type == "runStanding") {
            const auto merge = message.value("merge", nlohmann::json());
            if (here && earned.going())
                earned.standing(beats, merge);
            else {
                earned.refuse(generation_of, beats);
                if (merge.is_object()) earned.refuse(generation_of, nlohmann::json::array({merge.at("own")}));
            }
        } else if (type == "runNext" && shows(message)) {
            next = {};
            next.offered = true;
            next.map.assign(json_text(message, "map", 95));
            next.name = next.map;
            next.tier.assign(json_text(message, "tier", 15));
            next.tier_color = name_color(json_text(message, "tierColor"), next.tier_color);
            next.detail.assign(json_text(message, "detail", 95));
            next.behind.assign(json_text(message, "behind", 111));
        } else if (type == "runWorn" && shows(message))
            earned.worn(message.value("id", 0u), json_flag(message, "ok") ? "Equipped" : "Couldn't equip it");
    }

    // A key pressed while the card is up that means something on it: the item to put on, or the next map.
    struct Press {
        bool next = false;
        unsigned item = 0;
    };

    std::optional<Press> press(std::string_view code, double now) {
        if (!visible(now)) return std::nullopt;
        if (next.offered && !next.map.empty() && (code == "Enter" || code == "NumpadEnter")) {
            next.map.assign("");
            return Press{true, 0};
        }
        if (auto *item = earned.wearable(code)) {
            item->worn = true;
            item->side.assign("Equipped");
            return Press{false, item->id};
        }
        return std::nullopt;
    }

    // The card takes the answers for the run it shows, also once the next attempt is on.
    bool shows(const nlohmann::json &message) const {
        return message.value("generation", ~uint64_t(0)) == generation && started > -100;
    }

    void service(const nlohmann::json &message, double now) {
        if (!shows(message)) return;
        const auto status = json_text(message, "status");
        if (status == "rejected" || status == "error")
            stamp = ResultStamp::rejected;
        else if (status == "kept")
            stamp = ResultStamp::finished;
        else if (status == "verified") {
            const auto event = json_text(message, "announcer");
            const bool was_record = stamp == ResultStamp::world_record;
            stamp = event == "wr"                                 ? ResultStamp::world_record
                    : (event == "pb" || json_flag(message, "pb")) ? ResultStamp::personal_best
                                                                  : ResultStamp::finished;
            if (stamp == ResultStamp::world_record && !was_record) record_started = now;
        }
        set_status_line(status, message);
        if (status == "verified" && message.contains("daily")) {
            daily_line.assign(json_text(message, "daily", 127));
            daily_good = json_flag(message, "dailyGood");
        }
    }

private:
    // A PB that moved up the board (web hud/rank-change.ts): the old place is above the new one.
    static bool rank_moved_up(const nlohmann::json &message) {
        const auto rank = message.value("rank", 0u);
        return rank > 0 && message.value("prevRank", 0u) > rank;
    }

    void set_status_line(std::string_view status, const nlohmann::json &message) {
        status_bad = status == "rejected" || status == "error";
        if (status == "checking")
            status_line.assign("Submitting…");
        else if (status == "uploading")
            status_line.assign(
                    json_flag(message, "held") ? "No connection. This run counts once it uploads." : "Verifying replay…"
            );
        else if (status == "pending")
            status_line.assign("Waiting for verification…");
        else if (status == "verified" && rank_moved_up(message))
            status_line.format("Map rank #%u → #%u", message.value("prevRank", 0u), message.value("rank", 0u));
        else if (status == "verified" && message.value("rank", 0u)) {
            status_line.format("Map rank #%u", message.value("rank", 0u));
            HudLabel<24> of;
            if (message.value("rankOf", 0u)) of.format(" of %u", message.value("rankOf", 0u));
            status_line.append(of.view());
        } else if (status == "verified")
            status_line.assign("Verified");
        else if (status == "rejected" || status == "error" || status == "kept")
            status_line.assign(unranked_line(status, message));
    }
};

// What the menu is told about the card (ui/run-earned.ts).
inline std::string earned_left_script(const EarnedRows::Left &left) {
    std::string ids;
    for (size_t i = 0; i < left.count; ++i)
        ids += (i ? "," : "") + std::to_string(left.ids[i]);
    return "window.bunnyhopNativeMenu?.onEarnedLeft?.({generation:" + std::to_string(left.generation) + ",ids:[" + ids
           + "]})";
}

inline std::string result_press_script(const HudResult::Press &press) {
    return press.next ? "window.bunnyhopNativeMenu?.onResultNext?.()"
                      : "window.bunnyhopNativeMenu?.onResultEquip?.(" + std::to_string(press.item) + ")";
}

// A run that isn't on the card any more would otherwise miss the board without a word.
inline std::optional<std::string> earlier_run_toast(const HudResult &card, const nlohmann::json &message, double now) {
    const auto status = json_text(message, "status");
    if (status != "rejected" && status != "error" && status != "kept") return std::nullopt;
    if (card.shows(message) && card.visible(now)) return std::nullopt;
    return "Earlier run. " + unranked_line(status, message);
}

inline std::string_view result_word(const HudResult &result) {
    if (result.stamp == ResultStamp::rejected) return "";
    if (result.stamp == ResultStamp::world_record) return "World record";
    if (!result.delta) return "First PB";
    if (result.stamp == ResultStamp::personal_best || *result.delta < 0) return "New PB";
    return "";
}

// Confetti from the time when a world record is verified, like the website's burst: an upward cone that slows in
// the air and falls. Positions are closed-form in the burst's age, so drawing never allocates.
template <class Hud>
void draw_record_burst(Hud &hud, float x, float y, float age) {
    constexpr unsigned particle_count = 48;
    constexpr float lifetime_seconds = 1.8f;
    constexpr float gravity_per_second2 = 1150;
    constexpr float drag_per_second = 1.9f;
    constexpr float fade_seconds = .4f;
    constexpr std::array<NameColor, 4> palette = {{
            {1, .71f, .23f, 1},
            {.93f, .9f, .85f, 1},
            {1, .54f, .16f, 1},
            {1, .83f, .37f, 1},
    }};
    if (age < 0 || age >= lifetime_seconds) return;
    const float slowed = (1 - std::exp(-drag_per_second * age)) / drag_per_second;
    for (unsigned i = 0; i < particle_count; ++i) {
        // A fixed spread per particle (golden-angle steps), so every frame agrees.
        const float spread = std::fmod(float(i) * .618034f, 1.f) - .5f;
        const float angle = -1.5708f + spread * 2.8f;
        const float speed = (380 + float(i * 37 % 100) * 5.2f) * .8f;
        const float particle_x = x + std::cos(angle) * speed * slowed;
        const float rise = std::sin(angle) * speed * slowed;
        const float fall = gravity_per_second2 / drag_per_second * (age - slowed);
        NameColor color = palette[i % palette.size()];
        color[3] = std::clamp((lifetime_seconds - age) / fade_seconds, 0.f, 1.f);
        hud.overlay_rect(particle_x, y + rise + fall, 3, 5, color);
    }
}

// Where the end card's pieces go. It flies up from the middle; `below` (HUD units, from a race result above it) keeps
// it under that. The card is wide once it has rows: what the run earned, and what to press now.
struct ResultLayout {
    float y = 0, card_top = 0, card_width = 0, status_height = 0, earned_height = 0, next_height = 0, bottom = 0;

    float card_height() const { return status_height + earned_height + next_height; }
};

inline constexpr float result_narrow_width = 330;
inline constexpr float result_wide_width = 560;
inline constexpr float result_next_row_height = 48;
inline constexpr float result_daily_height = 18;
inline constexpr float result_hint_delay_seconds = 2;

// Why a run didn't count can be longer than the card is wide: it goes on a second line.
inline std::pair<std::string_view, std::string_view> status_break(std::string_view text, float card_width) {
    constexpr float column = 13 * .6f;
    const auto columns = size_t(std::max(20.f, (card_width - earned_look::pad * 2) / column));
    if (text.size() <= columns) return {text, {}};
    const auto space = text.rfind(' ', columns);
    if (space == std::string_view::npos || !space) return {text, {}};
    return {text.substr(0, space), text.substr(space + 1)};
}

inline ResultLayout result_layout(const HudGeometry &geometry, const HudResult &result, double now, float below = 0) {
    const float age = float(now - result.started);
    const float flight = std::clamp(age / .45f, 0.f, 1.f);
    const float start = geometry.height * .44f, end = std::max(geometry.height * .21f, below > 0 ? below + 20 : 0.f);
    const bool wide = result.next.offered || result.earned.size() || result.xp || result.points;
    ResultLayout layout;
    layout.y = start - (start - end) * (1 - std::pow(1 - flight, 3));
    layout.card_top = layout.y + 106;
    layout.card_width = wide ? std::min(result_wide_width, geometry.width - 24) : result_narrow_width;
    const bool two_lines = wide && !status_break(result.status_line.view(), layout.card_width).second.empty();
    layout.status_height = two_lines ? 52 : wide ? 36 : 32;
    layout.earned_height = earned_height(result.earned, now);
    layout.next_height = result.next.offered ? result_next_row_height * (result.next.detail.empty() ? 1.f : 2.f) : 0;
    layout.bottom = layout.card_top + layout.card_height() + (result.daily_line.empty() ? 0 : 10 + 13 * 1.3f);
    if (!result.next.offered && age >= result_hint_delay_seconds && !result.restart_hint.empty())
        layout.bottom += result.daily_line.empty() ? 10 + 13 * 1.3f : result_daily_height;
    return layout;
}

// A run that earned a lot, on a large HUD scale, would run off the screen: the whole result is drawn smaller then, by
// what all its rows need, so nothing moves as they land. The HUD scale (percent) to draw it at.
inline float result_percent(const HudGeometry &geometry, const HudResult &result, float below) {
    constexpr float margin = 12, time_and_status = 106 + 36 + 28;
    float needed = time_and_status + (result.next.offered ? result_next_row_height * 2 : 0);
    for (size_t i = 0; i < result.earned.size(); ++i)
        needed += earned_row_height(result.earned[i]);
    const float top = std::max(geometry.height * .21f, below > 0 ? below + 20 : 0.f);
    const float fit = std::clamp((geometry.height - top - margin) / needed, .5f, 1.f);
    const float full_height = geometry.height * geometry.scale;
    return geometry.scale * fit / std::max(hud_smallest_unit_px, full_height / hud_reference_height_units) * 100;
}

inline HudGeometry result_geometry(const HudGeometry &geometry, const HudResult &result, float below) {
    return HudGeometry(
            int(std::lround(geometry.width * geometry.scale)),
            int(std::lround(geometry.height * geometry.scale)),
            result_percent(geometry, result, below)
    );
}

// The end card's bottom edge while it's up, 0 otherwise.
inline float result_bottom(const HudGeometry &geometry, const HudResult &result, double now, float below = 0) {
    if (!result.visible(now)) return 0;
    const auto fitted = result_geometry(geometry, result, below);
    const float fit = fitted.scale / geometry.scale;
    return result_layout(fitted, result, now, below / fit).bottom * fit;
}

template <class Hud>
void draw_result(Hud &hud, int width, int height, float percent, const HudResult &result, double now, float below = 0) {
    if (!result.visible(now)) return;
    constexpr NameColor cream = {.94f, .91f, .87f, 1};
    constexpr NameColor faded_cream = {.5f, .47f, .43f, 1};
    constexpr NameColor slower_white = {1, 1, 1, .86f};
    constexpr NameColor record_gold = {1, .83f, .37f, 1};
    constexpr NameColor gain_green = {.3f, 1, .53f, 1};
    constexpr NameColor behind_red = {1, .43f, .43f, .72f};
    constexpr NameColor quiet_white = {1, 1, 1, .6f};
    constexpr NameColor card_fill = {.055f, .055f, .07f, .62f};
    // Rows of words need a darker card than one line does (website --result-bg).
    constexpr NameColor wide_fill = {.043f, .043f, .055f, .86f};
    constexpr float hint_fade_seconds = .4f;
    const HudGeometry full(width, height, percent);
    percent = result_percent(full, result, below);
    const HudGeometry geometry(width, height, percent);
    const float age = float(now - result.started);
    const float x = geometry.width / 2;
    const auto layout = result_layout(geometry, result, now, below * full.scale / geometry.scale);
    float y = layout.y;
    const bool slower = result.delta && *result.delta > 0 && result.stamp != ResultStamp::personal_best;
    const NameColor time_color = result.stamp == ResultStamp::world_record ? record_gold
                                 : result.stamp == ResultStamp::rejected   ? faded_cream
                                 : slower                                  ? slower_white
                                                                           : cream;
    const bool wide = layout.card_width > result_narrow_width;
    hud.overlay_begin(width, height, percent);
    // Confetti and the card go down first so the words always sit on top of them.
    draw_record_burst(hud, x, y + 22, float(now - result.record_started));
    const float card_top = layout.card_top, left = x - layout.card_width / 2;
    hud.overlay_rect(left, card_top, layout.card_width, layout.card_height(), wide ? wide_fill : card_fill);
    HudLabel<48> line;
    // Roll only during the first 300 ms, then hold the exact server/core time.
    format_hud_time(line, age < .3f ? result.seconds * std::min(1.f, age / .3f) : result.seconds);
    hud.overlay_text(x, y, line.view(), 38, time_color, true);
    y += 52;
    const auto word = result_word(result);
    if (!word.empty()) {
        hud.overlay_text(x, y, word, 17, result.stamp == ResultStamp::world_record ? record_gold : cream, true);
        y += 25;
    }
    if (result.delta) {
        line.format("%+.3f", *result.delta);
        hud.overlay_text(x, y, line.view(), 15, *result.delta < 0 ? gain_green : behind_red, true);
    }
    const NameColor status_color = result.status_bad                ? behind_red
                                   : wide && result.verified > -100 ? cream
                                                                    : quiet_white;
    if (!wide)
        hud.overlay_text(x, card_top + 8, result.status_line.view(), 13, status_color, true);
    else {
        // The place, the points and the XP on one line; both numbers count up.
        constexpr float gap = 18;
        const float since = float(now - result.verified);
        float at = left + earned_look::pad;
        const float top = card_top + 10;
        const auto [first, second] = status_break(result.status_line.view(), layout.card_width);
        hud.overlay_text(at, top, first, 13, status_color);
        if (!second.empty()) hud.overlay_text(at, top + 16, second, 13, status_color);
        at += hud.overlay_text_width(result.status_line.view(), 13) + gap;
        if (result.points) {
            line.format("+%u pts", unsigned(std::lround(result.points * ease_out((since - .2f) / .7f))));
            hud.overlay_text(at, top, line.view(), 13, earned_look::amber);
            at += hud.overlay_text_width(line.view(), 13) + gap;
        }
        if (result.xp && since >= .42f) {
            line.format("+%u XP", unsigned(std::lround(result.xp * ease_out((since - .42f) / .6f))));
            hud.overlay_text(at, top, line.view(), 13, cream);
            at += hud.overlay_text_width(line.view(), 13) + gap;
            const float fade = std::clamp((since - 1.1f) / .3f, 0.f, 1.f);
            if (fade > 0 && !result.xp_next.empty())
                hud.overlay_text(at, top, result.xp_next.view(), 13, faded(earned_look::cream_2, fade));
        }
        draw_earned(hud, result.earned, left, card_top + layout.status_height, layout.card_width, now);
    }
    if (result.next.offered) {
        float row = card_top + layout.status_height + layout.earned_height;
        const float words = left + earned_look::pad + earned_look::mark_width;
        const auto draw_row = [&](std::string_view key, std::string_view name, std::string_view detail) {
            hud.overlay_rect(left, row, layout.card_width, 1, earned_look::line);
            draw_key(hud, left + earned_look::pad, row + 13, key);
            hud.overlay_text(words, row + (detail.empty() ? 15 : 7), name, 15, earned_look::cream);
            if (!detail.empty()) hud.overlay_text(words, row + 27, detail, 13, earned_look::cream_2);
        };
        if (!result.restart_key.empty()) draw_row(result.restart_key.view(), "Go again", result.next.behind.view());
        if (!result.next.detail.empty()) {
            row += result_next_row_height;
            draw_row("Enter", result.next.name.view(), result.next.detail.view());
            hud.overlay_text(
                    words + hud.overlay_text_width(result.next.name.view(), 15) + 10,
                    row + 8,
                    result.next.tier.view(),
                    13,
                    result.next.tier_color
            );
        }
    }
    float below_card = card_top + layout.card_height() + 10;
    if (!result.daily_line.empty()) {
        hud.overlay_text(x, below_card, result.daily_line.view(), 13, result.daily_good ? gain_green : cream, true);
        below_card += result_daily_height;
    }
    const float hint_alpha = std::clamp((age - result_hint_delay_seconds) / hint_fade_seconds, 0.f, 1.f);
    if (!result.next.offered && hint_alpha > 0 && !result.restart_hint.empty()) {
        // Readable on bright skies (the website's v0.0.41 contrast fix: 90% white over the HUD's text shadow).
        const NameColor hint_color = {1, 1, 1, .9f * hint_alpha};
        hud.overlay_text(x, below_card, result.restart_hint.view(), 13, hint_color, true);
    }
    hud.overlay_end(width, height);
}
}  // namespace native
