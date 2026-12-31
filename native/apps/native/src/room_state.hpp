#pragma once
#include "bunnyhop_native.h"
#include "hud_scoreboard.hpp"
#include "band_view.hpp"
#include "menu_content.hpp"
#include "room_styles.hpp"
#include "spectate_input.hpp"
#include "spectate_stairs.hpp"
#include "render_shaders.hpp"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <deque>
#include <limits>
#include <optional>
#include <unordered_map>
#include <vector>

namespace native {
struct VoteDisplay {
    std::array<HudLabel<128>, 9> options;
    std::array<unsigned, 9> counts{};
    // The map's tier for a map option (0: an Extend, or a map without a tier), shown as "[T3 | votes]".
    std::array<int, 9> tiers{};
    // Extend past the free extends: the votes it needs (60% of the room), shown as "2 of 3 needed". 0: plain count.
    std::array<unsigned, 9> needs{};
    size_t count = 0;
    double ends_at = 0;
    int choice = -1;
    // Voted for by the room, not the end of the map's time.
    bool rock_the_vote = false;
    // Put away with 0 until the next vote.
    bool hidden = false;

    bool shown() const { return count != 0 && !hidden; }
};

// The map vote (web net/ballot.ts): your pick is lit, and each row fills with its part of the votes. `voters`: how
// many are in the room.
inline bool fill_vote(MenuContent &content, const VoteDisplay &vote, size_t voters, double epoch_ms) {
    if (!vote.shown()) return false;
    content.begin(
            MenuContent::Kind::vote, 0, vote.rock_the_vote ? "Rock the vote: next map" : "Vote for the next map", "Hide"
    );
    unsigned total = 0;
    for (size_t i = 0; i < vote.count; ++i)
        total += vote.counts[i];
    for (size_t i = 0; i < vote.count; ++i) {
        auto &item = content.add(unsigned(i + 1), vote.options[i].view());
        item.chosen = int(i) == vote.choice;
        item.share = float(vote.counts[i]) / float(std::max(1u, total));
        if (vote.needs[i]) {
            item.detail.format("%u of %u needed", vote.counts[i], vote.needs[i]);
            continue;
        }
        item.votes = vote.counts[i];
        HudLabel<8> tier;
        if (vote.tiers[i] > 0) format_tier_label(tier, vote.tiers[i]);
        item.detail.assign(tier.view());
    }
    content.hint_leaves = true;
    if (vote.choice < 0) content.hint.assign("Press a number to vote.");
    const int seconds = int(std::clamp(std::ceil((vote.ends_at - epoch_ms) / 1000), 0., 999.));
    content.add_footer("").format("%d s left, %u of %zu voted", seconds, total, std::max(voters, size_t(total)));
    return true;
}

// " · 0.5x" after a slowed player's practice tag (web practice-mode/timescale.ts timescaleLabel: two decimals at most).
inline void append_timescale(HudLabel<48> &out, double scale) {
    char number[16];
    std::snprintf(number, sizeof number, "%.2f", std::round(scale * 100) / 100);
    std::string_view text(number);
    while (text.ends_with('0'))
        text.remove_suffix(1);
    if (text.ends_with('.')) text.remove_suffix(1);
    out.append(" · ");
    out.append(text);
    out.append("x");
}

class RoomState {
    struct Sample {
        BhGhostFrame frame;
        bool teleport;
        unsigned wire_flags = 0;
        bool silenced = false;
    };

    // A peer's run as the snapshots report it (protocol.ts NetMeta), read once when it arrives.
    struct WireMeta {
        bool known = false;
        unsigned style = 0, timer = 0;
        double timer_ticks = 0;
    };

    struct Peer {
        native_render::Actor actor;
        // The span of their samples drawn last (spectate_stairs.hpp reads the watched player's).
        std::optional<StairSpan> span;
        WireMeta wire;
        std::deque<Sample> samples;
        double arrived = 0, offset = 0, batch = .1, jitter = 0, meta_at = 0;
        bool clock = false, spectator = false;
        // Batches in a row later than the jitter delay can cover, and the least late of them (update_clock).
        unsigned late_run = 0;
        double late_least = 0;
        // Their attempt is practice (roster `practice`, rooms from web 0.0.36): the tag says so instead of a time.
        bool practice = false;
        // Their practice timescale while slowed (roster `slow`, web 0.0.46): "practice · 0.5x". 0 = 1x.
        double slow = 0;
        // A TAS player's timer: how fast it went between their last two reports, and the newest tick that came with
        // the last one.
        std::optional<double> meta_rate;
        std::optional<uint32_t> meta_tick;
        uint32_t rendered = 0;
        double rendered_at = -1;
        // The tick drawn, advanced at real time and eased toward the interpolation target (playback_tick).
        double playback = 0, playback_at = -1;
        bool batch_measured = false;
        nlohmann::json info, meta;
    };

    std::unordered_map<unsigned, Peer> peers;
    bool closed_ = false;
    std::optional<int64_t> hidden_vote_;
    HudScoreboard display_;
    bool decorated_display_ = false;
    std::string solo_tier_map_;
    int solo_tier_ = 0;

    std::optional<int64_t> vote_id() const {
        const auto id = vote.is_object() ? vote.find("id") : vote.end();
        if (!vote.is_object() || id == vote.end() || !id->is_number_integer()) return std::nullopt;
        return id->get<int64_t>();
    }

    void player(const nlohmann::json &p, bool patch = false) {
        const unsigned slot = p.at("slot").get<unsigned>();
        if (slot >= 256) return;
        auto &peer = peers[slot];
        if (!patch || !peer.info.is_object())
            peer.info = p;
        else
            for (auto it = p.begin(); it != p.end(); ++it)
                peer.info[it.key()] = it.value();
        if (p.contains("name")) peer.actor.name = p.at("name").get<std::string>().substr(0, 128);
        peer.actor.id = std::to_string(slot);
        peer.actor.opacity = 1;
        if (!patch || p.contains("playerGlow"))
            peer.actor.playerGlow =
                    p.contains("playerGlow") ? native_render::parse_glow(p["playerGlow"]) : std::nullopt;
        if (p.contains("outfit"))
            peer.actor.outfit =
                    json_value(p, "outfit", nlohmann::json()).is_string() ? p.at("outfit").get<std::string>() : "";
        // The menu sends the website's own pack of the loadout (ui/room-loadout.ts): every field the website draws,
        // byte for byte. Older menus send only the object, packed here as before.
        constexpr size_t max_pack_bytes = 200;
        if (p.contains("pack") && p["pack"].is_string()) {
            peer.actor.loadout = p["pack"].get<std::string>();
            if (peer.actor.loadout.size() > max_pack_bytes) peer.actor.loadout.clear();
            // The charm rides beside the pack (loadout.ts packLoadoutExt); a menu or server without it sends none.
            const auto charm = p.find("charm");
            peer.actor.charm = charm != p.end() && charm->is_string() ? charm->get<std::string>() : std::string();
            if (peer.actor.charm.size() > max_pack_bytes) peer.actor.charm.clear();
        } else if (p.contains("loadout")) {
            if (p["loadout"].is_object()) {
                const auto &l = p["loadout"];
                auto text = [&](const char *key, std::string fallback = {}) {
                    return l.contains(key) && l[key].is_string() ? l[key].get<std::string>() : fallback;
                };
                peer.actor.loadout = "2;" + text("knife", "knife-carrot") + ";" + text("finish", "finish-default") + ";"
                                     + text("glove", "glove-default") + ";";
                if (l.contains("crown") && l["crown"].is_number_integer())
                    peer.actor.loadout += std::to_string(l["crown"].get<int>());
                auto number = [&](const char *key) -> std::string {
                    if (!l.contains(key) || !l[key].is_number_integer()) return {};
                    return std::to_string(l[key].get<int>());
                };
                peer.actor.loadout += ";" + text("hat") + ";" + text("body", "body-a") + ";"
                                      + text("outfit", peer.actor.outfit) + ";";
                if (l.contains("hairColor") && l["hairColor"].is_number_integer()) {
                    const auto color = uint32_t(std::clamp<int64_t>(l["hairColor"].get<int64_t>(), 0, 0xffffff));
                    constexpr char hex[] = "0123456789abcdef";
                    for (int shift : {20, 16, 12, 8, 4, 0})
                        peer.actor.loadout.push_back(hex[(color >> shift) & 15]);
                }
                peer.actor.loadout += ";" + number("hairLength") + ";" + text("hilt") + ";" + text("camo");
                if (peer.actor.loadout.size() > max_pack_bytes) peer.actor.loadout.clear();
            } else
                peer.actor.loadout.clear();
        }
        if (!patch || p.contains("practice")) {
            const auto practice = p.find("practice");
            peer.practice = practice != p.end() && practice->is_boolean() && practice->get<bool>();
        }
        if (!patch || p.contains("slow")) {
            const auto slow = p.find("slow");
            const bool slowed = slow != p.end() && slow->is_number() && *slow > 0 && *slow < 1;
            peer.slow = slowed ? slow->get<double>() : 0;
        }
        if (!patch || p.contains("spec")) {
            peer.spectator = p.contains("spec") && !p["spec"].is_null();
            if (slot == self) {
                spectator_target.reset();
                if (peer.spectator && p["spec"].is_number_unsigned()) {
                    const auto target = p["spec"].get<unsigned>();
                    if (target < 256 && target != self) spectator_target = target;
                } else if (peer.spectator && p["spec"].is_number_integer()) {
                    const auto target = p["spec"].get<int>();
                    if (target >= 0 && target < 256 && unsigned(target) != self) spectator_target = unsigned(target);
                }
            }
        }
    }

    static WireMeta wire_meta(const nlohmann::json &meta) {
        WireMeta wire;
        wire.known = meta.is_object();
        if (!wire.known) return wire;
        wire.style = json_value(meta, "style", 0u);
        wire.timer = json_value(meta, "timer", 0u);
        wire.timer_ticks = json_value(meta, "timerTicks", 0.);
        return wire;
    }

    std::string change_map(const std::string &next) {
        if (map == next) return "";
        map = next;
        return map;
    }

public:
    // Leaving a replay of another map (`watching` one) while still in this room: the room's map to load again. Empty:
    // stay on this map.
    std::string map_after_replay(const std::string &map_id, bool watching) const {
        if (!watching || closed_ || id.empty() || status == "closed" || map.empty() || map == map_id) return "";
        return map;
    }

    // Every way out of a replay: closing it, a restart, another style or track. One of another map goes back to the
    // room's map, which the room never left; anything else is a restart here. True: that map loads.
    template <class Reset, class LoadMap>
    bool restart_or_return(const std::string &map_id, bool watching, Reset &&reset, LoadMap &&load_map) const {
        const auto room_map = map_after_replay(map_id, watching);
        if (room_map.empty()) {
            reset();
            return false;
        }
        load_map(room_map);
        return true;
    }

    NameAppearance appearance(unsigned slot) const {
        for (size_t i = 0; i < display_.count; ++i) {
            if (display_.rows[i].slot == slot) return display_.rows[i].look;
        }
        return {};
    }

    const HudScoreboard &display() const { return display_; }

    std::string_view player_name(unsigned slot) const {
        const auto found = peers.find(slot);
        return found == peers.end() ? std::string_view() : std::string_view(found->second.actor.name);
    }

    // Each player's roster entry as the room sent it, with their name (voice chat reads id, provider, voiceMuted).
    template <class Visit>
    void each_player(Visit visit) const {
        for (const auto &[slot, peer] : peers)
            if (peer.info.is_object()) visit(slot, peer.info, std::string_view(peer.actor.name));
    }

    VoteDisplay vote_display;
    HudLabel<128> changing_map;
    double changing_at = 0;
    int changing_tier = 0;

    template <class Extras>
    void refresh_spectators(Extras &extras) const {
        extras.spectator_count = 0;
        const unsigned target = spectator_target.value_or(self);
        for (const auto &[slot, peer] : peers) {
            const auto spec = peer.info.find("spec");
            if (spec == peer.info.end() || !spec->is_number_integer() || spec->get<unsigned>() != target) continue;
            if (extras.spectator_count == extras.spectators.size()) break;
            extras.spectators[extras.spectator_count++].assign(peer.actor.name);
        }
    }

    void spectator_run(BhRunState &run, std::string &style, unsigned target, double now, double epoch_ms) const {
        run = {};
        for (size_t i = 0; i < display_.count; ++i) {
            const auto &row = display_.rows[i];
            if (row.slot != target) continue;
            style = row.style;
            run.track = row.track;
            run.seconds = row.seconds_at(now, epoch_ms);
            run.status = row.timer == 3 ? 2 : row.timer == 2 ? 1 : 0;
            run.in_start = row.timer == 1;
            run.pending_start = 0;
            return;
        }
    }

    // The map change in the room's band, counting down at `now` (milliseconds).
    bool fill_change(BandContent &band, double now) const {
        if (changing_map.empty()) return false;
        band.title.assign("Changing map to ");
        band.title.append(changing_map.view());
        band.title.append(" in ");
        band.title.append_number(uint64_t(std::clamp(std::ceil((changing_at - now) / 1000), 0., 999.)));
        band.title.append("s\u2026");
        band.sub.assign(display_.head.room);
        if (changing_tier) {
            band.sub.assign("Tier ");
            band.sub.append_number(uint64_t(changing_tier));
        }
        return true;
    }

    void voted(int index) { vote_display.choice = index; }

    // Puts this vote away; the next one shows again.
    void hide_vote() {
        hidden_vote_ = vote_id();
        vote_display.hidden = true;
    }

    void refresh_vote() {
        const int choice = vote_display.choice;
        vote_display = {};
        vote_display.choice = choice;
        if (!vote.is_object() || !vote.contains("options") || !vote["options"].is_array()) {
            vote_display.choice = -1;
            return;
        }
        vote_display.ends_at = json_value(vote, "endsAt", 0.) - clock_offset_ms;
        vote_display.rock_the_vote = json_text(vote, "kind") == "rtv";
        vote_display.hidden = hidden_vote_ && hidden_vote_ == vote_id();
        const auto counts = vote.find("counts");
        for (const auto &option : vote["options"]) {
            if (vote_display.count == vote_display.options.size()) break;
            const size_t index = vote_display.count++;
            if (option.contains("map")) {
                vote_display.options[index].assign(json_text(option, "map"));
                vote_display.tiers[index] = json_value(option, "tier", 0);
            } else {
                vote_display.options[index].format("Extend map (+%u min)", json_value(option, "minutes", 0u));
                vote_display.needs[index] = json_value(option, "needs", 0u);
            }
            if (counts != vote.end() && counts->is_array() && index < counts->size()
                && (*counts)[index].is_number_unsigned())
                vote_display.counts[index] = (*counts)[index].get<unsigned>();
        }
    }

    void display_contract(const nlohmann::json &message) {
        if ((message.contains("generation") && message.at("generation") != generation)
            || (message.contains("id") && message.at("id") != id))
            return;
        display_.contract(message);
        decorated_display_ = message.contains("head") && message["head"].is_object();
    }

    // The loaded map's tier for the solo board, from the menu's map index (ui/solo-tier.ts). A room's tier comes
    // with its map event instead.
    void map_tier(const std::string &map, int tier) {
        solo_tier_map_ = map;
        solo_tier_ = tier;
        if (id.empty() && display_.head.room == "Solo" && display_.head.map == map) display_.head.tier = tier;
    }

    void solo_display(const std::string &map, const std::string &name, const std::string &style) {
        if (!id.empty()) return;
        display_.clear();
        display_.head.room = "Solo";
        display_.head.map = map;
        display_.head.tier = solo_tier_map_ == map ? solo_tier_ : 0;
        display_.head.max = 1;
        display_.count = 1;
        ++display_.revision;
        auto &row = display_.rows[0];
        row = {};
        row.name = name;
        row.style = style;
        row.you = true;
    }

    void refresh_display(double now) {
        if (decorated_display_) {
            for (size_t i = 0; i < display_.count; ++i) {
                auto &row = display_.rows[i];
                const auto peer = peers.find(row.slot);
                if (peer != peers.end() && peer->second.meta.is_object())
                    row.track = json_value(peer->second.meta, "track", 0u);
            }
            refresh_vote();
            changing_map.assign(change.is_object() ? json_text(change, "map") : "");
            changing_at = change.is_object() ? json_value(change, "at", 0.) - clock_offset_ms : 0;
            changing_tier = change.is_object() ? json_value(change, "tier", 0) : 0;
            return;
        }
        const auto previous_head = display_.head;
        display_.clear();
        display_.head = previous_head;
        refresh_vote();
        changing_map.assign(change.is_object() ? json_text(change, "map") : "");
        changing_at = change.is_object() ? json_value(change, "at", 0.) - clock_offset_ms : 0;
        changing_tier = change.is_object() ? json_value(change, "tier", 0) : 0;
        display_.head.room = room_info.is_object() ? json_text(room_info, "name") : id;
        display_.head.map = map;
        if (room_info.is_object()) display_.head.max = json_value(room_info, "maxPlayers", 0u);
        for (const auto &[slot, peer] : peers) {
            // Snapshots and metas can name a slot whose join hasn't arrived (or was refused): no row until it does.
            if (!peer.info.is_object()) continue;
            display_.add(peer.info, peer.meta, self, peer.meta_at > 0 ? peer.meta_at : now);
            auto &row = display_.rows[display_.count - 1];
            row.speed = remote_speed(peer);
            if (room_info.is_object() && json_flag(room_info, "private"))
                row.host = json_value(room_info, "host", 256u) == slot;
            if (peer.spectator) {
                row.status = "SPEC";
                const auto spec = peer.info.find("spec");
                if (spec != peer.info.end() && spec->is_number_unsigned()) {
                    const auto target = peers.find(spec->get<unsigned>());
                    if (target != peers.end()) row.status += " \u2192 " + target->second.actor.name;
                }
            }
        }
        display_.sort_with_names();
    }

    uint64_t generation = 0;
    std::string id, map, notice, status;
    nlohmann::json vote = nullptr, change = nullptr, nominations = nlohmann::json::array(), room_info;
    double clock_offset_ms = 0;
    // Your round trip to the room in ms, once the connection has measured it.
    std::optional<unsigned> ping;
    unsigned self = 256;
    std::optional<unsigned> spectator_target;

    void clear() {
        decorated_display_ = false;
        display_.clear();
        vote_display = {};
        vote = nullptr;
        change = nullptr;
        nominations = nlohmann::json::array();
        room_info = nullptr;
        status.clear();
        peers.clear();
        id.clear();
        map.clear();
        notice.clear();
        self = 256;
        ping.reset();
        spectator_target.reset();
    }

    // End the current room lifecycle without rewinding its stale-event fence.
    // A deliberate join uses a newer UI generation; queued callbacks from the
    // closed generation must never resurrect a room or request another map.
    void close() {
        clear();
        closed_ = true;
    }

    // Returns a map name only when the room has actually switched, not on a future vote announcement.
    std::string event(const nlohmann::json &message) {
        const auto next = message.at("generation").get<uint64_t>();
        if (next < generation || (next == generation && closed_)) return "";
        const auto next_id = message.at("id").get<std::string>();
        if (next == generation && !id.empty() && next_id != id) return "";
        if (next > generation) {
            clear();
            generation = next;
            closed_ = false;
        }
        id = next_id;
        const auto &e = message.at("event");
        const auto type = e.at("t").get<std::string>();
        if (type == "welcome" || type == "map" || type == "nativeMap") {
            decorated_display_ = false;
            display_.head.next_map = json_text(e, "nextMap");
            display_.head.ends_at_ms = 0;
            display_.head.tier = 0;
            if (e.contains("map") && e["map"].is_object()) {
                const auto &map = e["map"];
                display_.head.ends_at_ms = json_value(map, "endsAt", 0.) - clock_offset_ms;
                if (map.contains("tier") && map["tier"].is_number_integer())
                    display_.head.tier = map["tier"].get<int>();
            }
        }
        if (type == "nativeLeave") {
            close();
            return "";
        }
        if (e.contains("nativeClockOffsetMs") && e["nativeClockOffsetMs"].is_number())
            clock_offset_ms = e["nativeClockOffsetMs"].get<double>();
        if (type == "nativePing") {
            constexpr unsigned maximum_ping_ms = 9999;
            const auto ms = json_value(e, "ms", 0u);
            ping = ms ? std::optional(std::min(ms, maximum_ping_ms)) : std::nullopt;
            return "";
        }
        if (type == "nativeStatus") {
            status = json_value(e, "status", std::string());
            if (status == "closed") {
                peers.clear();
                spectator_target.reset();
                vote = nullptr;
                change = nullptr;
            }
            return "";
        }
        if (type == "kicked") {
            notice = json_value(e, "reason", std::string("Removed from room"));
            peers.clear();
            spectator_target.reset();
            status = "closed";
            return "";
        }
        if (e.contains("myVote") && e["myVote"].is_number_integer()) vote_display.choice = e["myVote"].get<int>();
        if (type == "vote")
            vote = e.at("vote");
        else if (type == "voteEnd")
            vote = nullptr;
        else if (type == "change")
            change = e.at("change");
        else if (type == "nominations")
            nominations = e.at("list");
        if (type == "welcome") {
            status = "open";
            room_info = json_value(e, "room", nlohmann::json::object());
            vote = json_value(e, "vote", nlohmann::json(nullptr));
            change = json_value(e, "change", nlohmann::json(nullptr));
            nominations = json_value(e, "nominations", nlohmann::json::array());
            peers.clear();
            spectator_target.reset();
            self = e.at("you").get<unsigned>();
            for (const auto &p : e.at("players"))
                player(p);
            if (e.contains("metas") && e["metas"].is_object())
                for (auto it = e["metas"].begin(); it != e["metas"].end(); ++it) {
                    try {
                        const unsigned slot = unsigned(std::stoul(it.key()));
                        if (slot < 256) {
                            peers[slot].meta = it.value();
                            peers[slot].wire = wire_meta(it.value());
                        }
                    } catch (const std::exception &) {
                    }
                }
            return change_map(e.at("map").at("name").get<std::string>());
        }
        if (type == "join")
            player(e.at("player"));
        else if (type == "leave") {
            const auto slot = e.at("slot").get<unsigned>();
            peers.erase(slot);
            if (spectator_target == slot) spectator_target.reset();
            // The room drops spec targets on the one who left without sending patches.
            for (auto &[other, peer] : peers) {
                const auto spec = peer.info.find("spec");
                if (spec == peer.info.end() || !spec->is_number_integer() || spec->get<int64_t>() != int64_t(slot))
                    continue;
                *spec = nullptr;
                peer.spectator = false;
            }
        } else if (type == "player") {
            auto p = e.at("patch");
            p["slot"] = e.at("slot");
            player(p, true);
        } else if (type == "map" || type == "nativeMap") {
            const auto &m = e.at("map");
            const auto next_map = m.is_string() ? m.get<std::string>() : m.at("name").get<std::string>();
            change = nullptr;
            vote = nullptr;
            for (auto &[slot, p] : peers) {
                p.samples.clear();
                p.clock = false;
                p.playback_at = -1;
            }
            return change_map(next_map);
        } else if (type == "chat")
            notice = json_value(e, "name", std::string("Server")) + ": " + json_value(e, "text", std::string());
        return "";
    }

    // The watched player's HUD feed (spectate_input.hpp), from the snapshots' EXT_INPUT for that slot.
    spectate_input::Feed watched_feed;

    void watched_inputs(const nlohmann::json &snapshot, double now) {
        const auto inputs = snapshot.find("inputs");
        if (!spectator_target || inputs == snapshot.end() || !inputs->is_array()) return;
        for (const auto &entry : *inputs) {
            if (!entry.is_object() || json_value(entry, "slot", 256u) != *spectator_target) continue;
            if (const auto block = entry.find("input"); block != entry.end())
                if (const auto decoded = spectate_input::from_json(*block)) watched_feed.push(*decoded, now);
        }
    }

    void snapshot(const nlohmann::json &message, double now) {
        if (closed_ || message.at("generation") != generation || message.at("id") != id) return;
        watched_inputs(message.at("snapshot"), now);
        const auto &blocks = message.at("snapshot").at("blocks");
        if (!blocks.is_array() || blocks.size() > 64) throw std::runtime_error("Invalid room snapshot");
        for (const auto &block : blocks) {
            // A malformed block or sample is skipped: one bad peer never stops the others (or reaches chat).
            const unsigned slot = json_value(block, "slot", 256u);
            if (slot == self || slot >= 256) continue;
            auto &p = peers[slot];
            if (block.contains("meta") && block["meta"].is_object()) {
                const auto wire = wire_meta(block["meta"]);
                const auto tick = newest_tick(block);
                p.meta_rate = meta_rate(p, wire, json_value(block["meta"], "track", 0u), tick);
                p.meta = block["meta"];
                p.wire = wire;
                p.meta_at = now;
                p.meta_tick = tick;
                if (p.meta_rate) display_.follow_timer(slot, wire.timer_ticks * .01, *p.meta_rate, now);
            }
            p.actor.id = std::to_string(slot);
            p.actor.opacity = 1;
            const auto samples = block.find("samples");
            if (samples == block.end() || !samples->is_array() || samples->size() > 8) continue;
            const uint32_t newest_before = p.samples.empty() ? 0 : p.samples.back().frame.tick;
            bool appended = false;
            for (const auto &raw : *samples) {
                constexpr float missing = std::numeric_limits<float>::quiet_NaN();
                BhGhostFrame f{};
                const auto tick = json_value(raw, "tick", int64_t(-1));
                bool valid = tick >= 0 && tick <= int64_t(UINT32_MAX);
                f.tick = uint32_t(std::max<int64_t>(tick, 0));
                for (int i = 0; i < 3; i++) {
                    const char *pos[] = {"x", "y", "z"}, *vel[] = {"vx", "vy", "vz"};
                    f.position[i] = json_value(raw, pos[i], missing);
                    f.velocity[i] = json_value(raw, vel[i], missing);
                    valid &= std::isfinite(f.position[i]) && std::abs(f.position[i]) <= 16896
                             && std::isfinite(f.velocity[i]) && std::abs(f.velocity[i]) <= 32768;
                }
                f.yaw = json_value(raw, "yaw", missing);
                f.pitch = json_value(raw, "pitch", missing);
                valid &= std::isfinite(f.yaw) && std::isfinite(f.pitch);
                if (!valid) continue;
                const unsigned flags = json_value(raw, "flags", 0u);
                f.flags = (flags & 2 ? 1 : 0) | (flags & 1 ? 2 : 0);
                f.view_offset_z = f.flags & 1 ? 46 : 64;
                const auto previous_weapon = p.samples.empty() ? p.actor.frame.weapon : p.samples.back().frame.weapon;
                f.weapon = json_value(block, "weapon", previous_weapon ? previous_weapon : 1u);
                if (f.weapon > 31) f.weapon = 1;
                if (!p.samples.empty() && f.tick <= p.samples.back().frame.tick) continue;
                if (flags & 8) {
                    p.samples.clear();
                    p.clock = false;
                    p.rendered = 0;
                    p.rendered_at = -1;
                    p.playback_at = -1;
                }
                appended = true;
                p.samples.push_back({f, bool(flags & 8), flags, json_value(block, "silenced", false)});
                while (p.samples.size() > 96)
                    p.samples.pop_front();
            }
            if (appended && !p.samples.empty() && now > p.arrived) update_clock(p, now, newest_before);
        }
    }

    // Maps a sender's ticks onto local time (net/interp.ts RemoteTrack.push): the offset follows the fastest arrivals,
    // jitter is how late the others come, and the batch interval is measured from the ticks a batch covers, not from
    // arrival times, which jitter. A sender's ticks stop in a menu, so after a pause every batch is late by it: past
    // paused_seconds the offset moves at once, and for a shorter pause once late_batches in a row came later than the
    // jitter delay covers, by the least late of them. No network is that late for that long.
    static void update_clock(Peer &p, double now, uint32_t newest_before) {
        constexpr double longest_batch_seconds = .4;
        constexpr double paused_seconds = .75;
        constexpr double longest_jitter_seconds = .12;
        constexpr unsigned late_batches = 5;
        const uint32_t newest = p.samples.back().frame.tick;
        if (newest_before && newest > newest_before) {
            const double span = (newest - newest_before) * .01;
            if (span <= longest_batch_seconds) {
                p.batch = p.batch_measured ? .8 * p.batch + .2 * span : span;
                p.batch_measured = true;
            }
        }
        const double offset = now - newest * .01;
        const double late = p.clock ? std::max(0., offset - p.offset) : 0;
        p.late_least = p.late_run ? std::min(p.late_least, late) : late;
        p.late_run = late > longest_jitter_seconds ? p.late_run + 1 : 0;
        if (!p.clock) {
            p.offset = offset;
            p.clock = true;
        } else if (late > paused_seconds || p.late_run >= late_batches) {
            p.offset += late > paused_seconds ? late : p.late_least;
            p.jitter = 0;
            p.late_run = 0;
            // Draw from the new place at once: easing there holds and jumps for seconds more.
            p.playback_at = -1;
        } else {
            p.jitter = .9 * p.jitter + .1 * std::min(late, longest_jitter_seconds);
            p.offset = std::min(offset, p.offset + .0002);
        }
        p.arrived = now;
    }

    // The tick to draw a peer at. The target moves whenever the offset or the jitter estimate changes; drawing it
    // directly makes the player jump a little each time, which shows at high frame rates. The drawn tick runs at real
    // time and eases toward the target at most a tenth faster or slower, and snaps when it is far off.
    static double playback_tick(Peer &p, double target, double now) {
        constexpr double ticks_per_second = 100;
        constexpr double resync_ticks = 30;
        constexpr double max_rate_change = .1;
        constexpr double settle_per_second = 4;
        if (p.playback_at < 0 || std::abs(target - p.playback) > resync_ticks) {
            p.playback = target;
            p.playback_at = now;
            return target;
        }
        const double elapsed = now - p.playback_at;
        if (elapsed <= 0) return p.playback;
        const double step = elapsed * ticks_per_second;
        const double error = target - (p.playback + step);
        const double limit = step * max_rate_change;
        p.playback += step + std::clamp(error * std::min(1., elapsed * settle_per_second), -limit, limit);
        p.playback_at = now;
        return p.playback;
    }

    std::vector<native_render::Actor> actors(double now) {
        std::vector<native_render::Actor> out;
        for (auto &[slot, p] : peers) {
            if (slot == self || p.spectator || p.samples.empty() || now - p.arrived > 10) continue;
            const double delay = std::clamp(p.batch + p.jitter, .1, .52);
            const double target = playback_tick(p, (now - p.offset - delay) * 100, now) + 1e-7;
            auto frame = p.samples.front().frame;
            p.span.reset();
            for (size_t i = 1; i < p.samples.size(); i++) {
                const auto &a = p.samples[i - 1].frame, &b = p.samples[i].frame;
                if (target >= b.tick) {
                    frame = b;
                    continue;
                }
                if (target < a.tick) break;
                const float t = float(std::clamp((target - a.tick) / double(b.tick - a.tick), 0., 1.));
                p.span = sample_span(p.samples, i, t);
                frame = b;
                const float dt = float(b.tick - a.tick) * .01f;
                bool smooth = dt > 0 && dt <= .12f;
                for (int k = 0; k < 3; k++) {
                    const float avg = (b.position[k] - a.position[k]) / dt,
                                mean = (a.velocity[k] + b.velocity[k]) * .5f;
                    if (std::abs(avg - mean) > std::abs(avg) * .15f + 60) smooth = false;
                }
                for (int k = 0; k < 3; k++) {
                    const float linear = a.position[k] + (b.position[k] - a.position[k]) * t;
                    frame.position[k] = smooth && !(k == 2 && (a.flags & 2) && (b.flags & 2))
                                                ? (2 * t * t * t - 3 * t * t + 1) * a.position[k]
                                                          + (t * t * t - 2 * t * t + t) * dt * a.velocity[k]
                                                          + (-2 * t * t * t + 3 * t * t) * b.position[k]
                                                          + (t * t * t - t * t) * dt * b.velocity[k]
                                                : linear;
                    frame.velocity[k] = a.velocity[k] + (b.velocity[k] - a.velocity[k]) * t;
                }
                const float dy = std::remainder(b.yaw - a.yaw, 360.f);
                frame.yaw = a.yaw + dy * t;
                frame.pitch = a.pitch + (b.pitch - a.pitch) * t;
                break;
            }
            if (target > p.samples.back().frame.tick) {
                const float extra = float(std::clamp((target - p.samples.back().frame.tick) * .01, 0., .1));
                for (int k = 0; k < 3; k++)
                    frame.position[k] += frame.velocity[k] * extra;
            }
            if (p.rendered_at != now) {
                p.actor.jumped = false;
                p.actor.attack = 0;
                p.actor.inspect = 0;
                p.actor.snapped = false;
                for (const auto &sample : p.samples)
                    if (sample.frame.tick <= target || (sample.teleport && p.rendered == 0)) {
                        if (sample.frame.tick > p.rendered) {
                            p.actor.jumped |= bool(sample.wire_flags & 4);
                            p.actor.attack = sample.wire_flags & 32 ? 2 : sample.wire_flags & 16 ? 1 : p.actor.attack;
                            const auto inspect = (sample.wire_flags >> 6) & 3;
                            if (inspect == 1 || inspect == 2) p.actor.inspect = inspect;
                            p.actor.snapped |= sample.teleport;
                        }
                        p.actor.silenced = sample.silenced;
                        if (((sample.wire_flags >> 6) & 3) == 0)
                            p.actor.inspectHeld = false;
                        else if (((sample.wire_flags >> 6) & 3) == 3)
                            p.actor.inspectHeld = true;
                    }
                p.rendered = std::max(
                        p.rendered, uint32_t(std::max(0., std::min(target, double(p.samples.back().frame.tick))))
                );
                p.rendered_at = now;
            }
            p.actor.frame = frame;
            out.push_back(p.actor);
        }
        return out;
    }

    // What a player's tag shows after the name (net/players.ts): their time while running or finished, "start" in the
    // start zone or "practice" during a practice attempt, preceded by the style unless it is Normal.
    void tag_detail(unsigned slot, double now, HudLabel<48> &out) const {
        constexpr unsigned timer_start = 1, timer_running = 2, timer_finished = 3;
        out.assign("");
        const auto found = peers.find(slot);
        if (found == peers.end()) return;
        const auto &peer = found->second;
        const auto &wire = peer.wire;
        if (!wire.known && !peer.practice) return;
        out.assign(wire_style_tag(peer_style(peer)));
        const auto detail = [&out](std::string_view text) {
            if (!out.empty()) out.append(" · ");
            out.append(text);
        };
        if (peer.practice) {
            detail("practice");
            if (peer.slow > 0) append_timescale(out, peer.slow);
        } else if (wire.timer == timer_running || wire.timer == timer_finished) {
            HudLabel<48> time;
            format_hud_time(time, peer_seconds(peer, wire.timer == timer_running, wire.timer_ticks * .01, now));
            detail(time.view());
        } else if (wire.timer == timer_start) {
            detail("start");
        }
    }

    // How fast their timer runs between two reports (web hud/practice-line.ts remoteSpeed): it shows game time, so a
    // slowed player's runs at their speed instead of running ahead and jumping back.
    static double remote_speed(const Peer &peer) {
        return !peer.practice && peer.meta_rate ? *peer.meta_rate : own_speed(peer);
    }

    // The speed this player's game runs at (web hud/practice-line.ts remoteSpeed): their practice timescale, else their
    // style's own. Never 0, unlike the pace of a TAS player who stopped time.
    static double own_speed(const Peer &peer) {
        if (peer.practice) return peer.slow > 0 ? peer.slow : 1;
        return style_speed(peer_style(peer));
    }

    // The style of their latest report, else the roster's.
    static std::string_view peer_style(const Peer &peer) {
        if (const auto *style = peer.wire.known ? wire_style_at(peer.wire.style) : nullptr) return style->id;
        const auto style = peer.info.is_object() ? peer.info.find("style") : peer.info.end();
        if (!peer.info.is_object() || style == peer.info.end() || !style->is_string()) return {};
        return style->get_ref<const std::string &>();
    }

    // How fast this player's game runs: 0.5 in Slow-Mo, or their practice timescale.
    double game_speed(unsigned slot) const {
        const auto it = peers.find(slot);
        return it == peers.end() ? 1 : own_speed(it->second);
    }

    // The line under the crosshair while you watch them (web hud/practice-line.ts practiceLine): "Practice" with their
    // timescale, or the name of a style that rewinds or runs slow. Returns whether they're practising (yellow timer).
    bool watched_line(unsigned slot, HudLabel<48> &line) const {
        line.assign("");
        const auto it = peers.find(slot);
        if (it == peers.end()) return false;
        const auto &peer = it->second;
        if (peer.practice) {
            line.assign("Practice");
            if (peer.slow > 0) append_timescale(line, peer.slow);
            return true;
        }
        const auto style = peer_style(peer);
        if (style == "segmented" || style == "tas" || style_speed(style) != 1) line.assign(wire_style_name(style));
        return false;
    }

    bool in_tas(unsigned slot) const {
        const auto it = peers.find(slot);
        return it != peers.end() && peer_style(it->second) == "tas";
    }

    // Their timer, which read `seconds` in their last report.
    static double peer_seconds(const Peer &peer, bool running, double seconds, double now) {
        if (!running || !(peer.meta_at > 0)) return seconds;
        return running_seconds(seconds, now - peer.meta_at, remote_speed(peer), peer.meta_rate.has_value());
    }

    static std::optional<uint32_t> newest_tick(const nlohmann::json &block) {
        const auto samples = block.find("samples");
        if (samples == block.end() || !samples->is_array() || samples->empty()) return std::nullopt;
        const auto tick = json_value(samples->back(), "tick", int64_t(-1));
        return tick >= 0 && tick <= int64_t(UINT32_MAX) ? std::optional(uint32_t(tick)) : std::nullopt;
    }

    // A TAS player stops time, slows it and goes back in it, and nothing says when: their timer goes on as it did
    // between the last two reports, measured on their own clock (`tick`, the newest sample's) and never faster than it
    // (web net/slow-clock.ts metaRate).
    static std::optional<double>
    meta_rate(const Peer &before, const WireMeta &next, unsigned track, std::optional<uint32_t> tick) {
        constexpr unsigned running = 2;
        const auto *style = wire_style_at(next.style);
        const auto &last = before.wire;
        const bool same_run = last.known && last.style == next.style && last.timer == running && next.timer == running
                              && json_value(before.meta, "track", 0u) == track;
        const bool later = tick && before.meta_tick && *tick > *before.meta_tick;
        if (!style || style->id != "tas" || !same_run || !later) return std::nullopt;
        const double ticks = double(*tick) - double(*before.meta_tick);
        return std::clamp((next.timer_ticks - last.timer_ticks) / ticks, -fastest_rewind, 1.);
    }

    std::optional<std::pair<unsigned, double>> timer(unsigned slot, double now) const {
        const auto it = peers.find(slot);
        if (it == peers.end() || !it->second.meta.is_object()) return std::nullopt;
        const auto &p = it->second;
        const unsigned state = json_value(p.meta, "timer", 0u);
        const double seconds = json_value(p.meta, "timerTicks", 0.) * .01;
        return std::pair<unsigned, double>{state, peer_seconds(p, state == 2, seconds, now)};
    }

    nlohmann::json scoreboard(double now) const {
        auto rows = nlohmann::json::array();
        for (const auto &[slot, p] : peers) {
            auto row = p.info.is_object() ? p.info : nlohmann::json::object();
            row["slot"] = slot;
            row["name"] = p.actor.name;
            row["meta"] = p.meta;
            if (p.meta.is_object()) {
                row["track"] = json_value(p.meta, "track", 0);
                row["ping"] = json_value(p.meta, "ping", 0);
            }
            const auto time = timer(slot, now);
            if (time) {
                row["timer"] = time->first;
                row["seconds"] = time->second;
            }
            rows.push_back(row);
        }
        return rows;
    }

    std::string change_notice(double epoch_ms) const {
        if (!change.is_object() || !change.contains("at") || !change["at"].is_number()) return {};
        const auto left = std::max(0., std::ceil((change["at"].get<double>() - clock_offset_ms - epoch_ms) / 1000));
        return "Changing to " + json_value(change, "map", std::string()) + " in "
               + std::to_string(int(std::min(left, 999.))) + "s";
    }

    // The room takes input blocks (its welcome's room.inputs) and someone spectates you: send your HUD feed.
    bool inputs_wanted() const {
        if (!room_info.is_object() || json_value(room_info, "inputs", 0) != 1 || self >= 256) return false;
        for (const auto &[slot, peer] : peers) {
            const auto spec = peer.info.find("spec");
            if (slot != self && spec != peer.info.end() && spec->is_number_integer()
                && spec->get<int64_t>() == int64_t(self))
                return true;
        }
        return false;
    }

    static StairSample stair_sample(const Sample &sample) {
        constexpr unsigned grounded_flag = 2;
        StairSample out;
        out.tick = sample.frame.tick;
        out.z = sample.frame.position[2];
        out.grounded = (sample.frame.flags & grounded_flag) != 0;
        out.view_z = sample.frame.view_offset_z;
        out.cut = sample.teleport;
        return out;
    }

    // None across a teleport: the website draws the sample before it, then jumps (net/interp.ts).
    static std::optional<StairSpan> sample_span(const std::deque<Sample> &samples, size_t to, double fraction) {
        if (samples[to].teleport) return std::nullopt;
        StairSpan span;
        span.from = stair_sample(samples[to - 1]);
        span.to = stair_sample(samples[to]);
        if (to + 1 < samples.size()) span.next = stair_sample(samples[to + 1]);
        span.fraction = fraction;
        return span;
    }

    // The span of the watched player's samples the last actors() drew; none while holding or extrapolating.
    std::optional<StairSpan> spectated_span() const {
        if (!spectator_target) return std::nullopt;
        const auto found = peers.find(*spectator_target);
        return found == peers.end() ? std::nullopt : found->second.span;
    }

    // Whether the watched player's model jumped in the last actors() (a teleport sample drawn): no glide across it.
    bool spectated_snapped() const {
        if (!spectator_target) return false;
        const auto found = peers.find(*spectator_target);
        return found != peers.end() && found->second.actor.snapped;
    }

    std::optional<native_render::Actor> spectated(double now) {
        if (!spectator_target) return std::nullopt;
        for (auto &actor : actors(now))
            if (actor.id == std::to_string(*spectator_target)) return actor;
        return std::nullopt;
    }
};
}  // namespace native
