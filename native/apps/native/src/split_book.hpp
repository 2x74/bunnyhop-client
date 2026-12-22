#pragma once
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cmath>
#include <compare>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <map>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace native {
// The splits of your best run on each board, kept on this computer: what a split is ahead of or behind.
class SplitBook {
public:
    void load(const std::filesystem::path &path) {
        std::ifstream file(path);
        if (!file) return;
        restore(nlohmann::json::parse(file, nullptr, false));
    }

    // Damaged entries are left out; the rest still count.
    void restore(const nlohmann::json &saved) {
        runs_.clear();
        if (!saved.is_array()) return;
        for (const auto &entry : saved) {
            if (runs_.size() >= maximum_boards) break;
            if (auto run = read(entry)) runs_[run->first] = std::move(run->second);
        }
    }

    nlohmann::json snapshot() const {
        auto result = nlohmann::json::array();
        for (const auto &[board, run] : runs_)
            result.push_back(
                    {{"map", board.map},
                     {"build", board.build},
                     {"style", board.style},
                     {"track", board.track},
                     {"time", run.seconds},
                     {"splits", run.splits},
                     {"saved", run.saved}}
            );
        return result;
    }

    // `build` is the map file's hash: splits of another version of the map don't compare.
    void set_map(const std::string &map, const std::string &build) {
        map_ = map;
        build_ = build;
        start();
    }

    // A run starts, or the clock goes back to zero.
    void start() { current_.clear(); }

    // Split `count` (1 for the first) reached at `seconds`: how far that is from your best run there. `best_seconds` is
    // your best time as the boards know it: a run from another computer that beat this one's leaves nothing to compare.
    std::optional<double>
    reach(const std::string &style,
          uint32_t track,
          uint32_t count,
          double seconds,
          std::optional<double> best_seconds) {
        if (!count || count > maximum_splits) return std::nullopt;
        if (current_.size() < count) current_.resize(count, no_split);
        current_[count - 1] = seconds;
        const auto found = runs_.find({map_, build_, style, track});
        if (found == runs_.end() || found->second.splits.size() < count) return std::nullopt;
        if (best_seconds && *best_seconds < found->second.seconds - same_time_seconds) return std::nullopt;
        const double split = found->second.splits[count - 1];
        if (split <= no_split) return std::nullopt;
        return seconds - split;
    }

    // The run ended at `seconds`. True if it is the best here, and so worth saving.
    bool finish(const std::string &style, uint32_t track, double seconds, int64_t now) {
        const auto splits = std::exchange(current_, {});
        const Board board{map_, build_, style, track};
        if (map_.empty() || splits.empty() || !std::isfinite(seconds) || seconds <= 0) return false;
        const auto found = runs_.find(board);
        if (found != runs_.end() && found->second.seconds <= seconds) return false;
        if (found == runs_.end() && runs_.size() >= maximum_boards) runs_.erase(oldest());
        runs_[board] = {seconds, splits, now};
        return true;
    }

private:
    static constexpr size_t maximum_boards = 1000;
    static constexpr uint32_t maximum_splits = 256;
    static constexpr size_t maximum_name = 128;
    static constexpr double no_split = 0;
    // Boards rank in whole milliseconds.
    static constexpr double same_time_seconds = .001;

    struct Board {
        std::string map, build, style;
        uint32_t track = 0;

        auto operator<=>(const Board &) const = default;
    };

    struct Run {
        double seconds = 0;
        std::vector<double> splits;
        int64_t saved = 0;
    };

    std::string map_, build_;
    std::map<Board, Run> runs_;
    std::vector<double> current_;

    std::map<Board, Run>::iterator oldest() {
        return std::min_element(runs_.begin(), runs_.end(), [](const auto &left, const auto &right) {
            return left.second.saved < right.second.saved;
        });
    }

    static std::optional<std::pair<Board, Run>> read(const nlohmann::json &entry) {
        try {
            Board board{entry.at("map"), entry.at("build"), entry.at("style"), entry.at("track").get<uint32_t>()};
            Run run{entry.at("time").get<double>(),
                    entry.at("splits").get<std::vector<double>>(),
                    entry.value("saved", int64_t(0))};
            const bool named = !board.map.empty() && board.map.size() <= maximum_name
                               && board.build.size() <= maximum_name && board.style.size() <= maximum_name;
            const bool timed = std::isfinite(run.seconds) && run.seconds > 0;
            const bool split = !run.splits.empty() && run.splits.size() <= maximum_splits
                               && std::all_of(run.splits.begin(), run.splits.end(), [](double seconds) {
                                      return std::isfinite(seconds) && seconds >= 0;
                                  });
            if (named && timed && split) return std::pair{std::move(board), std::move(run)};
        } catch (const nlohmann::json::exception &) {
            // Not an entry this version wrote.
        }
        return std::nullopt;
    }
};
}  // namespace native
