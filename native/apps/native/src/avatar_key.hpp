#pragma once
#include <cstdint>
#include <string_view>

namespace native {

// A player's picture as the menu page names it: a short text from its address (ui/avatar-feed.ts). 0 stands for
// none.
constexpr uint64_t avatar_key(std::string_view name) {
    if (name.empty()) return 0;
    uint64_t hash = 14695981039346656037u;
    for (const char character : name)
        hash = (hash ^ uint8_t(character)) * 1099511628211u;
    return hash ? hash : 1;
}

}  // namespace native
