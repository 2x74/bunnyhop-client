#pragma once
// Kept checkpoints: a port of the website's practice-mode/cp-store.ts. The light part of each checkpoint (where you
// were, the view, the speed and the style) is kept per map + selected style + track, with their order and the current
// one, so they come back on the next visit. The items, their encoding, the index and the caps are the website's, item
// for item (cp_store_tests.cpp replays the website's own store against this one), so both keep the same lists.
// Segmented styles are never kept: their checkpoints are bound to a run.
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <functional>
#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace native {

struct StoredCheckpoint {
    std::array<double, 3> position{}, velocity{};
    double yaw = 0, pitch = 0;
    // The style the attempt ran in; the key holds the selected one.
    std::string style;
};

struct StoredCheckpoints {
    std::vector<StoredCheckpoint> list;
    // Index of the current one in `list`.
    size_t at = 0;
};

// Where the store writes: the website's localStorage. set_item returns false when there is no room.
class KeyValueStore {
public:
    virtual ~KeyValueStore() = default;
    virtual std::optional<std::string> get_item(const std::string &key) const = 0;
    virtual bool set_item(const std::string &key, const std::string &value) = 0;
    virtual void remove_item(const std::string &key) = 0;
    virtual std::vector<std::string> keys() const = 0;
};

// The newest kept per map + style + track (the in-game list holds max_checkpoints).
constexpr size_t max_stored_checkpoints = 200;
// The most map + style + track lists kept.
constexpr size_t max_stored_keys = 40;
// The most characters all kept lists hold.
constexpr size_t stored_budget_chars = 512 * 1024;

namespace cp_store_detail {
constexpr std::string_view prefix = "bh.cps.v1:";
constexpr std::string_view index_key = "bh.cps.v1.index";
// Out of the world (noclip.ts WORLD_LIMIT): nothing kept lies past it.
constexpr double world_limit = 16384;
constexpr double speed_limit = 1e5;
constexpr double max_yaw_degrees = 360;
constexpr double max_pitch_degrees = 90;

// JSON.stringify of a number: shortest round trip, plain notation (every stored number is within 1e5, to 1/1000).
inline std::string number_text(double value) {
    if (value == 0 || !std::isfinite(value)) return "0";
    std::array<char, 64> buffer{};
    const auto result = std::to_chars(buffer.data(), buffer.data() + buffer.size(), value, std::chars_format::fixed);
    return {buffer.data(), result.ptr};
}

// Math.round(value * places) / places.
inline double round_to(double value, double places = 1000) {
    const double scaled = value * places;
    double rounded = std::floor(scaled);
    if (scaled - rounded >= .5) rounded += 1;
    return rounded / places;
}

inline double wrap_yaw(double yaw) {
    return std::fmod(std::fmod(yaw + 180, 360) + 360, 360) - 180;
}

// String length as JavaScript counts it (UTF-16 units), for the index's sizes.
inline size_t js_length(std::string_view text) {
    size_t units = 0;
    for (size_t i = 0; i < text.size(); ++i) {
        const auto byte = static_cast<unsigned char>(text[i]);
        if ((byte & 0xC0) == 0x80) continue;
        units += byte >= 0xF0 ? 2 : 1;
    }
    return units;
}

inline bool number_within(const nlohmann::json &value, double limit) {
    if (!value.is_number()) return false;
    const auto number = value.get<double>();
    return std::isfinite(number) && std::abs(number) <= limit;
}

inline bool vector_within(const nlohmann::json &value, double limit) {
    if (!value.is_array() || value.size() != 3) return false;
    return std::all_of(value.begin(), value.end(), [limit](const auto &x) { return number_within(x, limit); });
}

inline std::optional<double> whole_number(const nlohmann::json &value) {
    if (!value.is_number()) return std::nullopt;
    const auto number = value.get<double>();
    if (!std::isfinite(number) || std::floor(number) != number) return std::nullopt;
    return number;
}

inline std::optional<nlohmann::json> parse_json(const std::string &text) {
    auto parsed = nlohmann::json::parse(text, nullptr, false);
    if (parsed.is_discarded()) return std::nullopt;
    return parsed;
}

struct IndexEntry {
    std::string key;
    double time;
    double length;
};
}  // namespace cp_store_detail

inline const std::vector<std::string> &stored_style_ids() {
    static const std::vector<std::string> ids = {
            "autohop",
            "legit",
            "scroll",
            "wonly",
            "sideways",
            "hsw",
            "backwards",
            "adonly",
            "lowgrav",
            "segmented",
            "infinite",
            "slowmo",
            "autostrafe",
            "tas"
    };
    return ids;
}

inline bool is_style_id(const std::string &id) {
    const auto &ids = stored_style_ids();
    return std::find(ids.begin(), ids.end(), id) != ids.end();
}

// Whether checkpoints in this selected style are kept at all (never Segmented or TAS).
inline bool keeps_checkpoints(const std::string &style) {
    return style != "segmented" && style != "tas";
}

inline std::string stored_key(const std::string &map, const std::string &style, uint32_t track) {
    return std::string(cp_store_detail::prefix) + map + "|" + style + "|" + std::to_string(track);
}

// A stored list, or nothing when it isn't one (corrupt, edited, from another version).
inline std::optional<StoredCheckpoints> parse_stored(const std::optional<std::string> &text) {
    using namespace cp_store_detail;
    if (!text || text->empty()) return std::nullopt;
    const auto raw = parse_json(*text);
    if (!raw || !raw->is_object()) return std::nullopt;
    const auto list = raw->find("list");
    if (list == raw->end() || !list->is_array() || list->empty() || list->size() > max_stored_checkpoints)
        return std::nullopt;
    const auto at_field = raw->find("at");
    const auto at = at_field == raw->end() ? std::nullopt : whole_number(*at_field);
    if (!at || *at < 0 || *at >= double(list->size())) return std::nullopt;
    StoredCheckpoints out;
    out.at = size_t(*at);
    for (const auto &item : *list) {
        if (!item.is_object()) return std::nullopt;
        const auto field = [&item](const char *name) {
            return item.contains(name) ? item[name] : nlohmann::json();
        };
        const auto position = field("p"), velocity = field("v"), angles = field("a"), style = field("s");
        if (!vector_within(position, world_limit) || !vector_within(velocity, speed_limit)) return std::nullopt;
        if (!angles.is_array() || angles.size() != 2 || !number_within(angles[0], max_yaw_degrees)
            || !number_within(angles[1], max_pitch_degrees))
            return std::nullopt;
        if (!style.is_string() || !is_style_id(style.get<std::string>())) return std::nullopt;
        StoredCheckpoint checkpoint;
        for (size_t k = 0; k < 3; ++k) {
            checkpoint.position[k] = position[k].get<double>();
            checkpoint.velocity[k] = velocity[k].get<double>();
        }
        checkpoint.yaw = angles[0].get<double>();
        checkpoint.pitch = angles[1].get<double>();
        checkpoint.style = style.get<std::string>();
        out.list.push_back(std::move(checkpoint));
    }
    return out;
}

// A list as stored: the newest max_stored_checkpoints, short numbers. Nothing for an empty list.
inline std::optional<std::string> encode_stored(const StoredCheckpoints &stored) {
    using namespace cp_store_detail;
    const size_t drop = stored.list.size() > max_stored_checkpoints ? stored.list.size() - max_stored_checkpoints : 0;
    const size_t count = stored.list.size() - drop;
    if (!count) return std::nullopt;
    const double at = std::clamp(double(stored.at) - double(drop), 0.0, double(count - 1));
    const auto vector_text = [](const std::array<double, 3> &v) {
        return "[" + number_text(round_to(v[0])) + "," + number_text(round_to(v[1])) + "," + number_text(round_to(v[2]))
               + "]";
    };
    std::string text = "{\"at\":" + number_text(at) + ",\"list\":[";
    for (size_t i = drop; i < stored.list.size(); ++i) {
        const auto &checkpoint = stored.list[i];
        if (i != drop) text += ",";
        text += "{\"p\":" + vector_text(checkpoint.position) + ",\"v\":" + vector_text(checkpoint.velocity);
        text += ",\"a\":[" + number_text(round_to(wrap_yaw(checkpoint.yaw))) + ","
                + number_text(round_to(std::clamp(checkpoint.pitch, -max_pitch_degrees, max_pitch_degrees))) + "]";
        text += ",\"s\":" + nlohmann::json(checkpoint.style).dump() + "}";
    }
    return text + "]}";
}

class CheckpointStore {
public:
    explicit CheckpointStore(KeyValueStore *storage, std::function<double()> now)
        : storage_(storage)
        , now_(std::move(now)) {}

    // The kept list of a map + style + track, or nothing (none, not kept for that style, unreadable). Marks it used.
    std::optional<StoredCheckpoints> load(const std::string &map, const std::string &style, uint32_t track) {
        if (!keeps_checkpoints(style) || !storage_) return std::nullopt;
        const auto key = stored_key(map, style, track);
        const auto text = storage_->get_item(key);
        auto stored = parse_stored(text);
        if (!stored) {
            // Corrupt: ignored, and gone so it doesn't come up again.
            if (text) drop(key);
            return std::nullopt;
        }
        auto index = read_index();
        std::erase_if(index, [&key](const auto &entry) { return entry.key == key; });
        index.push_back({key, now_(), double(cp_store_detail::js_length(*text))});
        if (!write_index(index)) return std::nullopt;
        return stored;
    }

    // Keeps `stored` for a map + style + track (an empty list deletes it). The least recently used others go when
    // over the caps.
    bool save(const std::string &map, const std::string &style, uint32_t track, const StoredCheckpoints &stored) {
        if (!keeps_checkpoints(style) || !storage_) return false;
        const auto key = stored_key(map, style, track);
        const auto text = encode_stored(stored);
        if (!text) {
            drop(key);
            return true;
        }
        if (text->size() > stored_budget_chars) return false;
        auto index = read_index();
        std::erase_if(index, [&key](const auto &entry) { return entry.key == key; });
        index.push_back({key, now_(), double(cp_store_detail::js_length(*text))});
        prune(index, key);
        while (!storage_->set_item(key, *text)) {
            // No room: the oldest other list goes, then try again.
            const auto old = oldest(index, key);
            if (!old) return false;
            remove(index, *old);
        }
        return write_index(index);
    }

    // Deletes the kept list of a map + style + track (Clear all).
    void clear(const std::string &map, const std::string &style, uint32_t track) {
        if (storage_) drop(stored_key(map, style, track));
    }

private:
    using IndexEntry = cp_store_detail::IndexEntry;

    void drop(const std::string &key) {
        storage_->remove_item(key);
        auto index = read_index();
        const auto before = index.size();
        std::erase_if(index, [&key](const auto &entry) { return entry.key == key; });
        if (index.size() != before) write_index(index);
    }

    // The index, oldest first. Unreadable: rebuilt from the items there are (as old as can be, so they go first).
    std::vector<IndexEntry> read_index() const {
        using namespace cp_store_detail;
        const auto text = storage_->get_item(std::string(index_key));
        const auto raw = parse_json(text.value_or("null"));
        if (raw && raw->is_array() && std::all_of(raw->begin(), raw->end(), valid_entry)) {
            std::vector<IndexEntry> index;
            for (const auto &entry : *raw)
                index.push_back({entry["k"].get<std::string>(), entry["t"].get<double>(), entry["n"].get<double>()});
            std::stable_sort(index.begin(), index.end(), [](const auto &a, const auto &b) { return a.time < b.time; });
            return index;
        }
        std::vector<IndexEntry> rebuilt;
        for (const auto &key : storage_->keys()) {
            if (!key.starts_with(prefix)) continue;
            rebuilt.push_back({key, 0, double(js_length(storage_->get_item(key).value_or("")))});
        }
        return rebuilt;
    }

    static bool valid_entry(const nlohmann::json &entry) {
        const auto finite = [&entry](const char *name) {
            return entry.contains(name) && entry[name].is_number() && std::isfinite(entry[name].get<double>());
        };
        return entry.is_object() && entry.contains("k") && entry["k"].is_string()
               && entry["k"].get<std::string>().starts_with(cp_store_detail::prefix) && finite("t") && finite("n");
    }

    bool write_index(const std::vector<IndexEntry> &index) {
        using cp_store_detail::number_text;
        const std::string key(cp_store_detail::index_key);
        if (index.empty()) {
            storage_->remove_item(key);
            return true;
        }
        std::string text = "[";
        for (const auto &entry : index) {
            if (text.size() > 1) text += ",";
            text += "{\"k\":" + nlohmann::json(entry.key).dump() + ",\"t\":" + number_text(entry.time)
                    + ",\"n\":" + number_text(entry.length) + "}";
        }
        return storage_->set_item(key, text + "]");
    }

    static std::optional<IndexEntry> oldest(const std::vector<IndexEntry> &index, const std::string &keep) {
        std::optional<IndexEntry> found;
        for (const auto &entry : index)
            if (entry.key != keep && (!found || entry.time < found->time)) found = entry;
        return found;
    }

    void remove(std::vector<IndexEntry> &index, const IndexEntry &entry) {
        storage_->remove_item(entry.key);
        const auto same_key = [&entry](const IndexEntry &e) {
            return e.key == entry.key;
        };
        const auto at = std::find_if(index.begin(), index.end(), same_key);
        if (at != index.end()) index.erase(at);
    }

    // Least recently used first, never `keep`, until within max_stored_keys and stored_budget_chars.
    void prune(std::vector<IndexEntry> &index, const std::string &keep) {
        const auto total = [&index]() {
            double sum = 0;
            for (const auto &entry : index)
                sum += entry.length;
            return sum;
        };
        while (index.size() > max_stored_keys || total() > double(stored_budget_chars)) {
            const auto old = oldest(index, keep);
            if (!old) break;
            remove(index, *old);
        }
    }

    KeyValueStore *storage_;
    std::function<double()> now_;
};

// The store's items in memory, saved as one JSON object of strings (cache/checkpoints.json).
class MemoryKeyValueStore : public KeyValueStore {
public:
    std::optional<std::string> get_item(const std::string &key) const override {
        const auto found = items_.find(key);
        if (found == items_.end()) return std::nullopt;
        return found->second;
    }

    bool set_item(const std::string &key, const std::string &value) override {
        items_[key] = value;
        changed_ = true;
        return true;
    }

    void remove_item(const std::string &key) override { changed_ |= items_.erase(key) != 0; }

    std::vector<std::string> keys() const override {
        std::vector<std::string> out;
        for (const auto &item : items_)
            out.push_back(item.first);
        return out;
    }

    void load(const nlohmann::json &saved) {
        items_.clear();
        if (!saved.is_object()) return;
        for (const auto &[key, value] : saved.items())
            if (value.is_string()) items_[key] = value.get<std::string>();
    }

    nlohmann::json to_json() const { return nlohmann::json(items_); }

    // Whether anything changed since the last call.
    bool take_changed() { return std::exchange(changed_, false); }

private:
    std::map<std::string, std::string> items_;
    bool changed_ = false;
};

}  // namespace native
