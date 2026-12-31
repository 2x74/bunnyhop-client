#pragma once
#include "avatar_key.hpp"
#include "hud_geometry.hpp"
#include "hud_text.hpp"
#include "map_tiers.hpp"
#include "name_tags.hpp"
#include "room_styles.hpp"
#include <algorithm>
#include <array>
#include <limits>
#include <optional>
#include <string>
#include <vector>

namespace native {
inline size_t hud_message_limit(std::string_view type, size_t fallback) {
    constexpr size_t scoreboard_max_bytes = 128 * 1024;
    // One finished picture (ui_avatars.hpp): 16 KiB of pixels in base64.
    constexpr size_t avatar_max_bytes = 24 * 1024;
    if (type == "avatarPicture") return avatar_max_bytes;
    return (type == "roomScoreboard" || type == "scoreboard") ? scoreboard_max_bytes : fallback;
}

inline constexpr size_t avatar_name_max_bytes = 32;

// How fast a TAS player goes back in time at most (web tas/tools.ts REWIND_TO).
inline constexpr double fastest_rewind = 8;

// A timer `since` seconds after it read `seconds`, running at `speed` (web net/slow-clock.ts remoteTime). A TAS
// player's timer stops in a menu and nothing says so: without a new report it goes on for half a second at most.
inline double running_seconds(double seconds, double since, double speed, bool tas) {
    constexpr double tas_timer_seconds = .5;
    since = std::max(0., since);
    if (tas) since = std::min(since, tas_timer_seconds);
    return std::max(0., seconds + since * speed);
}

struct ScoreRow {
    unsigned slot = 256;
    bool you = false;
    bool host = false;
    std::string name;
    std::string rank;
    std::string country;
    std::string style;
    std::string status;
    // The player's picture as the menu page names it (ui_avatars.hpp), 0 while there is none.
    uint64_t avatar = 0;
    NameColor rank_color = {.75f, .75f, .77f, 1};
    NameAppearance look;
    std::optional<double> pb;
    std::optional<unsigned> ping;
    unsigned timer = 0;
    unsigned track = 0;
    double seconds = 0;
    double sampled_at = 0;
    // How fast their timer runs since then: a slowed player's shows game time (RoomState::remote_speed).
    double speed = 1;
    bool spectator = false;
    // No input for the room's idle limit: it neither votes nor delays RTV (rooms/room.ts syncAfk).
    bool afk = false;
    bool host_running = false;
    double running_at_ms = 0;

    // Their time at `now` (steady seconds) or `epoch_ms`, the clock the row was read with.
    double seconds_at(double now, double epoch_ms) const {
        if (!host_running && timer != 2) return seconds;
        const double since = host_running ? (epoch_ms - running_at_ms) / 1000 : now - sampled_at;
        return running_seconds(seconds, since, speed, style == "tas");
    }
};

struct ScoreHead {
    std::string room;
    std::string map;
    std::string time_left;
    std::string next_map;
    int tier = 0;
    unsigned max = 0;
    double ends_at_ms = 0;
    // You are spectating: the footer lists the spectator's keys instead.
    bool spectating = false;
    // The chat bind's first key for the footer hint ("Y"); empty while chat has no key.
    std::string chat_key;
};

inline void format_hud_time(HudLabel<48> &label, double seconds) {
    if (!std::isfinite(seconds) || seconds < 0) {
        label.assign("--");
        return;
    }
    seconds = std::min(seconds, 999999.);
    const auto milliseconds = uint64_t(std::floor(seconds * 1000 + .5));
    label.assign("");
    label.append_number(milliseconds / 60000, 2);
    label.append(":");
    label.append_number(milliseconds / 1000 % 60, 2);
    label.append(".");
    label.append_number(milliseconds % 1000, 3);
}

// Reads whole digits only: floating-point std::from_chars is missing from older macOS deployment targets.
inline std::optional<unsigned> parse_hud_digits(std::string_view text) {
    unsigned value = 0;
    const auto end = text.data() + text.size();
    const auto parsed = std::from_chars(text.data(), end, value);
    if (text.empty() || parsed.ec != std::errc() || parsed.ptr != end) return std::nullopt;
    return value;
}

// "M:SS.mmm" (any number of minutes, up to nine fraction digits) as seconds.
inline std::optional<double> parse_hud_time(std::string_view text) {
    constexpr size_t max_fraction_digits = 9;
    const auto colon = text.find(':');
    if (colon == std::string_view::npos) return std::nullopt;
    const auto clock = text.substr(colon + 1);
    const auto dot = clock.find('.');
    const auto minutes = parse_hud_digits(text.substr(0, colon));
    const auto whole_seconds = parse_hud_digits(clock.substr(0, dot));
    if (!minutes || !whole_seconds || *whole_seconds >= 60) return std::nullopt;
    double seconds = *whole_seconds;
    if (dot != std::string_view::npos) {
        const auto fraction_text = clock.substr(dot + 1);
        const auto fraction = parse_hud_digits(fraction_text);
        if (!fraction || fraction_text.size() > max_fraction_digits) return std::nullopt;
        seconds += *fraction / std::pow(10., double(fraction_text.size()));
    }
    return double(*minutes) * 60 + seconds;
}

class HudScoreboard {
public:
    ScoreHead head;
    // The roster is about 340 KiB. Both the live board and contract()'s replacement must stay off the stack.
    std::vector<ScoreRow> rows = std::vector<ScoreRow>(256);
    size_t count = 0;
    // Another number whenever the rows changed, so what draws them knows when to look again.
    uint64_t revision = 0;

    void clear() {
        head = {};
        count = 0;
        ++revision;
    }

    // A TAS player's timer as their newest report has it: it stops and runs back with them, so the row follows every
    // report instead of waiting for the page's next board.
    void follow_timer(unsigned slot, double seconds, double rate, double now) {
        const auto end = rows.begin() + ptrdiff_t(count);
        const auto row = std::find_if(rows.begin(), end, [&](const ScoreRow &each) { return each.slot == slot; });
        if (row == end) return;
        row->host_running = false;
        row->timer = 2;
        row->seconds = seconds;
        row->sampled_at = now;
        row->speed = rate;
    }

    void add(const nlohmann::json &player, const nlohmann::json &meta, unsigned self, double now) {
        if (count == rows.size()) return;
        auto &row = rows[count++];
        row = {};
        row.slot = json_value(player, "slot", 256u);
        row.you = row.slot == self;
        row.name = json_text(player, "name");
        row.style = json_text(player, "style");
        row.look = name_appearance(player);
        if (player.contains("look") || player.contains("marks"))
            row.look = host_name_appearance(
                    json_value(player, "look", nlohmann::json()),
                    json_value(player, "marks", nlohmann::json()),
                    row.look
            );
        row.country = flag_code(json_text(player, "country", flag_code_max_bytes));
        row.host = json_flag(player, "host");
        const auto rank = player.find("rank");
        if (rank != player.end() && rank->is_object()) {
            row.rank = json_text(*rank, "name", 32);
            row.rank_color = name_color(json_text(*rank, "color"));
        }
        const auto spec = player.find("spec");
        row.spectator = spec != player.end() && !spec->is_null();
        row.afk = json_flag(player, "afk");
        if (meta.is_object()) {
            if (meta.contains("style") && meta["style"].is_number_unsigned()) {
                if (const auto *style = wire_style_at(meta["style"].get<unsigned>())) row.style = style->id;
            }
            row.track = json_value(meta, "track", 0u);
            row.timer = json_value(meta, "timer", 0u);
            row.seconds = json_value(meta, "timerTicks", 0.) * .01;
            if (row.timer == 3 && meta.contains("timeMs") && meta["timeMs"].is_number_integer())
                row.seconds = meta["timeMs"].get<double>() / 1000;
            const auto ping = meta.find("ping");
            if (ping != meta.end() && ping->is_number_unsigned()) row.ping = ping->get<unsigned>();
        }
        row.sampled_at = now;
        const auto pb = player.find("pb");
        if (pb != player.end()) {
            const nlohmann::json *value = &*pb;
            if (pb->is_object()) {
                const auto found = pb->find(row.style);
                value = found == pb->end() ? nullptr : &*found;
            }
            if (value && value->is_number()) {
                const double seconds = value->get<double>();
                if (std::isfinite(seconds) && seconds > 0) row.pb = seconds;
            }
        }
        row.status = json_text(player, "status", 128);
    }

    // Fastest first, then the fun styles' times, which are no faster than a run played live (web net/score-order.ts),
    // then nobody's time, spectators last. Equal times keep the order the rows came in.
    void sort() {
        const auto group = [](const ScoreRow &row) {
            return !row.pb ? 2 : fun_style(row.style) ? 1 : 0;
        };
        std::stable_sort(rows.begin(), rows.begin() + ptrdiff_t(count), [&](const ScoreRow &a, const ScoreRow &b) {
            if (a.spectator != b.spectator) return !a.spectator;
            if (group(a) != group(b)) return group(a) < group(b);
            const double first = a.pb.value_or(std::numeric_limits<double>::infinity());
            const double second = b.pb.value_or(std::numeric_limits<double>::infinity());
            return std::round(first * 1000) < std::round(second * 1000);
        });
        ++revision;
    }

    // As sort(), equal times by name: for rows that don't come in the website's order.
    void sort_with_names() {
        std::sort(rows.begin(), rows.begin() + ptrdiff_t(count), [](const ScoreRow &a, const ScoreRow &b) {
            return a.name < b.name;
        });
        sort();
    }

    void contract(const nlohmann::json &message) {
        if (message.contains("head") && message["head"].is_null()) {
            clear();
            return;
        }
        if (!message.contains("head") || !message["head"].is_object() || !message.contains("rows")
            || !message["rows"].is_array() || message["rows"].size() > 256)
            return;
        HudScoreboard next;
        const auto &value = message["head"];
        next.head.room = json_text(value, "room");
        next.head.map = json_text(value, "map");
        next.head.time_left = json_text(value, "timeLeft");
        next.head.next_map = json_text(value, "nextMap");
        next.head.tier = json_value(value, "tier", nlohmann::json()).is_number_integer() ? value["tier"].get<int>() : 0;
        next.head.max = json_value(value, "max", 0u);
        next.head.spectating = json_flag(value, "spectating");
        next.head.chat_key = json_text(value, "chatKey", 32);
        for (const auto &row : message["rows"]) {
            if (!row.is_object()) continue;
            next.add(row, nullptr, 256, 0);
            auto &stored = next.rows[next.count - 1];
            stored.you = json_flag(row, "you");
            stored.avatar = avatar_key(json_text(row, "avatar", avatar_name_max_bytes));
            if (row.contains("timeMs") && row["timeMs"].is_number_integer()) {
                stored.seconds = row["timeMs"].get<double>() / 1000;
                stored.timer = 3;
                HudLabel<48> time;
                format_hud_time(time, stored.seconds);
                stored.status = std::string(time.view());
            }
            stored.spectator = json_text(row, "statusKind") == "spec";
            if (json_text(row, "statusKind") == "finished") {
                stored.timer = 3;
                stored.seconds = parse_hud_time(stored.status).value_or(0);
            } else if (stored.status == "start zone") {
                stored.timer = 1;
            }
            const auto running = row.find("running");
            if (json_text(row, "statusKind") == "running" && running != row.end() && running->is_object()) {
                const double seconds = running->value("seconds", -1.);
                const double at = running->value("at", 0.);
                if (std::isfinite(seconds) && seconds >= 0 && std::isfinite(at) && at > 0) {
                    stored.host_running = true;
                    stored.timer = 2;
                    stored.seconds = seconds;
                    stored.running_at_ms = at;
                    stored.speed = std::clamp(running->value("rate", 1.), -fastest_rewind, 1.);
                }
            }
            const auto ping = row.find("ping");
            if (ping != row.end() && ping->is_number_unsigned()) stored.ping = ping->get<unsigned>();
        }
        // The page lists equal times by who set theirs first.
        next.sort();
        next.revision = revision + 1;
        *this = std::move(next);
    }
};

struct ScoreLocal {
    unsigned status = 0;
    double seconds = 0;
    bool in_start = false;
};

// The website's style names (styles.ts STYLES), for the Style column.
inline std::string_view score_style_label(std::string_view id) {
    return wire_style_name(id);
}
}  // namespace native
