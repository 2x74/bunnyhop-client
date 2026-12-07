#pragma once
// Where "Restart to update" spends its time. The helper runs before the game's log exists and has no console on
// Windows, so the game's last steps and each helper stage are appended with a UTC timestamp to
// updates/update-stages.log beside the result file. Every game start copies those lines into its own log; the file
// goes once the helper is done (its result has settled), so the version the helper started and the one after it both
// carry the whole story. Writing a stage never throws and never changes what the updater does.
#include <chrono>
#include <cstdio>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <string_view>
#include <system_error>

namespace native::update_stages {
namespace fs = std::filesystem;

inline constexpr const char *file_name = "update-stages.log";
// A helper that loops can't grow the file without end: past this, stages are dropped.
inline constexpr std::uintmax_t max_file_bytes = 64 * 1024;

inline fs::path file_beside(const fs::path &result_file) {
    return result_file.parent_path() / file_name;
}

// "2026-12-06T18:04:05.123Z".
inline std::string utc_timestamp(std::chrono::system_clock::time_point when = std::chrono::system_clock::now()) {
    const auto since_epoch = when.time_since_epoch();
    const auto seconds = std::chrono::duration_cast<std::chrono::seconds>(since_epoch);
    const auto milliseconds = std::chrono::duration_cast<std::chrono::milliseconds>(since_epoch - seconds).count();
    const std::time_t time = std::time_t(seconds.count());
    std::tm parts{};
#ifdef _WIN32
    gmtime_s(&parts, &time);
#else
    gmtime_r(&time, &parts);
#endif
    char text[32];
    std::snprintf(
            text,
            sizeof text,
            "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
            parts.tm_year + 1900,
            parts.tm_mon + 1,
            parts.tm_mday,
            parts.tm_hour,
            parts.tm_min,
            parts.tm_sec,
            int(milliseconds)
    );
    return text;
}

// Appends one stage. Also to stderr: the game's log while the game runs, a terminal for a helper started from one.
inline void write(const fs::path &file, std::string_view stage) noexcept {
    try {
        const auto line = utc_timestamp() + " " + std::string(stage);
        std::cerr << "Update: " << line << '\n';
        std::error_code ec;
        fs::create_directories(file.parent_path(), ec);
        if (fs::exists(file, ec) && fs::file_size(file, ec) > max_file_bytes) return;
        std::ofstream out(file, std::ios::binary | std::ios::app);
        out << line << '\n';
    } catch (...) {
    }
}

// At game start: the stages go into this session's log ("Update stage: <time> <stage>"); with `remove`, the file goes.
// Returns how many lines were copied.
inline size_t copy_into_log(const fs::path &file, bool remove) noexcept {
    size_t copied = 0;
    try {
        std::error_code ec;
        if (!fs::exists(file, ec)) return 0;
        {
            std::ifstream in(file, std::ios::binary);
            std::string line;
            while (std::getline(in, line)) {
                if (!line.empty() && line.back() == '\r') line.pop_back();
                if (line.empty()) continue;
                std::cerr << "Update stage: " << line << '\n';
                ++copied;
            }
        }
        if (remove) fs::remove(file, ec);
    } catch (...) {
    }
    return copied;
}
}  // namespace native::update_stages
