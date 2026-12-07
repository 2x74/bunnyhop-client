#pragma once
// Kept checkpoints (web practice-mode/controller.ts, 0.0.44): every change to the checkpoint list is kept on this
// device per map + selected style + track (cp_store.hpp). A visit to the map (loading it, joining a room, a race
// start, the end of a gauntlet, the next launch) brings that list back as checkpoints without snapshots: a teleport
// to one is a practice teleport to where it was (PracticeController::teleport_kept). Doors, buttons and the timer
// start over. Never in Segmented, never where practice is unavailable, and not with Keep checkpoints off.
#include "cp_store.hpp"
#include "json_file_writer.hpp"
#include "practice.hpp"
#include <chrono>
#include <filesystem>
#include <fstream>
#include <functional>
#include <iostream>
#include <string_view>

namespace native {

class KeptCheckpoints {
public:
    static constexpr std::string_view back_line = "Checkpoints from your last visit are back (doors and buttons reset)";
    // The website keeps about 5 MB per site for everything; a bigger file isn't one this client wrote.
    static constexpr std::uintmax_t max_file_bytes = 2 * 1024 * 1024;

    explicit KeptCheckpoints(std::function<double()> now = epoch_ms) : store_(&storage_, std::move(now)) {}

    // The store points at storage_.
    KeptCheckpoints(const KeptCheckpoints &) = delete;
    KeptCheckpoints &operator=(const KeptCheckpoints &) = delete;

    // Reads cache/checkpoints.json at startup. A missing or unreadable file keeps nothing.
    void open(std::filesystem::path path) {
        path_ = std::move(path);
        try {
            if (!std::filesystem::exists(path_) || std::filesystem::file_size(path_) > max_file_bytes) return;
            std::ifstream file(path_, std::ios::binary);
            storage_.load(nlohmann::json::parse(file, nullptr, false));
        } catch (const std::exception &e) {
            std::cerr << "Kept checkpoints: " << e.what() << '\n';
        }
        storage_.take_changed();
    }

    // Writes the file after a change (on the writer's thread).
    void flush(JsonFileWriter &writer) {
        if (storage_.take_changed() && !path_.empty()) writer.write(path_, storage_.to_json());
    }

    // The checkpoints in memory went (another map, a room, a race start, a gauntlet): the next restore brings the kept
    // lists back. A race start keeps them on the website, so it brings them back without the line.
    void new_visit(bool say_line = true) {
        visit_lists_.clear();
        line_ = say_line ? Line::none : Line::said;
    }

    // Brings back the kept list of a selected style + track once per visit, after the checkpoints there are. Returns
    // how many came back.
    size_t
    restore(Practice &practice, BhContext *core, const std::string &map, const std::string &style, uint32_t track) {
        if (!keeps_checkpoints(style) || map.empty()) return 0;
        const auto key = list_key(style, track);
        if (find_list(key)) return 0;
        visit_lists_.push_back({key, style, track});
        const auto kept = store_.load(map, style, track);
        if (!kept) return 0;
        std::vector<Practice::Checkpoint> list;
        for (const auto &c : kept->list)
            list.push_back({0, style, c.style, track, c.position, c.velocity, c.yaw, c.pitch});
        const auto added = practice.add_kept(std::move(list), kept->at, core);
        if (added && line_ == Line::none) line_ = Line::owed;
        return added;
    }

    // A visit's restore (see restore) where practice works and Keep checkpoints is on, and the file written after.
    void come_back(
            Practice &practice,
            BhContext *core,
            const std::string &map,
            const std::string &style,
            uint32_t track,
            bool allowed,
            JsonFileWriter &writer
    ) {
        if (allowed) restore(practice, core, map, style, track);
        flush(writer);
    }

    // Writes the lists this visit has: one per selected style + track (an emptied one is deleted).
    void persist(const Practice &practice, const std::string &map) {
        if (map.empty()) return;
        std::vector<Group> groups;
        for (size_t i = 0; i < practice.checkpoints.size(); ++i) {
            const auto &cp = practice.checkpoints[i];
            if (!keeps_checkpoints(cp.selected)) continue;
            auto &group = group_for(groups, cp.selected, cp.track);
            if (i == practice.current) group.at = group.stored.list.size();
            group.stored.list.push_back({cp.position, cp.velocity, cp.yaw, cp.pitch, cp.style});
        }
        for (const auto &group : groups)
            if (!find_list(group.key)) visit_lists_.push_back({group.key, group.style, group.track});
        for (const auto &list : visit_lists_) {
            const auto same_list = [&list](const Group &g) {
                return g.key == list.key;
            };
            const auto group = std::find_if(groups.begin(), groups.end(), same_list);
            if (group == groups.end()) {
                store_.save(map, list.style, list.track, {});
                continue;
            }
            auto stored = group->stored;
            stored.at = group->at.value_or(stored.list.size() - 1);
            store_.save(map, list.style, list.track, stored);
        }
    }

    // Clear all: this style + track's kept list, and every list this visit loaded or wrote (all of them were shown).
    void clear(const std::string &map, const std::string &style, uint32_t track) {
        store_.clear(map, style, track);
        for (const auto &list : visit_lists_)
            store_.clear(map, list.style, list.track);
    }

    // back_line, once, after kept checkpoints came back.
    std::optional<std::string_view> take_line() {
        if (line_ != Line::owed) return std::nullopt;
        line_ = Line::said;
        return back_line;
    }

private:
    enum class Line { none, owed, said };

    struct VisitList {
        std::string key, style;
        uint32_t track;
    };

    struct Group {
        std::string key, style;
        uint32_t track;
        StoredCheckpoints stored;
        std::optional<size_t> at;
    };

    static double epoch_ms() {
        using namespace std::chrono;
        return double(duration_cast<milliseconds>(system_clock::now().time_since_epoch()).count());
    }

    static std::string list_key(const std::string &style, uint32_t track) {
        return style + "|" + std::to_string(track);
    }

    const VisitList *find_list(const std::string &key) const {
        for (const auto &list : visit_lists_)
            if (list.key == key) return &list;
        return nullptr;
    }

    static Group &group_for(std::vector<Group> &groups, const std::string &style, uint32_t track) {
        const auto key = list_key(style, track);
        for (auto &group : groups)
            if (group.key == key) return group;
        groups.push_back({key, style, track, {}, std::nullopt});
        return groups.back();
    }

    MemoryKeyValueStore storage_;
    CheckpointStore store_;
    std::filesystem::path path_;
    // The selected style + track lists this visit has loaded or written, in that order.
    std::vector<VisitList> visit_lists_;
    Line line_ = Line::none;
};

}  // namespace native
