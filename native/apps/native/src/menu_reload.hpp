#pragma once
#include <algorithm>
#include <array>
#include <chrono>
#include <cstddef>
#include <nlohmann/json.hpp>
#include <string>
#include <utility>
#include <vector>

namespace native {

// The menu page holds run uploads, the room and chat, so when its process dies the page is loaded again. One that
// keeps dying is left alone: loading it over and over would only stall the game.
class MenuReloads {
public:
    using time_point = std::chrono::steady_clock::time_point;

    bool allow(time_point now) {
        const auto oldest = std::min_element(times_.begin(), times_.end());
        if (*oldest != never && now - *oldest < window) return false;
        *oldest = now;
        return true;
    }

private:
    static constexpr std::size_t reload_limit = 3;
    static constexpr std::chrono::minutes window{10};
    static constexpr time_point never = time_point::min();
    std::array<time_point, reload_limit> times_{never, never, never};
};

// What the client keeps for the next menu page while there is none: the room the last one was in, and finishes it
// couldn't take. Each finish is handed over with the reset that opens its attempt; its heartbeats are lost with the
// page that had them.
class MenuHandover {
public:
    std::string room;

    void hold(nlohmann::json event) {
        if (event.value("type", std::string()) != "finish" || events_.size() >= held_limit) return;
        events_.push_back(std::move(event));
    }

    std::vector<nlohmann::json> take_finishes() {
        std::vector<nlohmann::json> out;
        for (auto &event : events_) {
            out.push_back({{"type", "reset"}, {"generation", event.at("generation")}});
            out.push_back(std::move(event));
        }
        events_.clear();
        return out;
    }

private:
    // Each holds a replay.
    static constexpr std::size_t held_limit = 4;
    std::vector<nlohmann::json> events_;
};

}  // namespace native
