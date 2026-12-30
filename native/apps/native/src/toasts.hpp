#pragma once
#include "hud_text.hpp"
#include <algorithm>
#include <array>
#include <cstdint>
#include <string_view>

// What the game says at the top of the screen (web notify/index.ts): notices on a plate, to read, and whispers, one
// short line that echoes what you just did.
namespace native {
enum class ToastTone { notice, error, unlock, whisper };

struct Toast {
    uint64_t id = 0;
    HudLabel<192> text;
    HudLabel<80> title;
    ToastTone tone = ToastTone::notice;
    double started = 0;
    double expires = 0;
    // How often it was said while it was up, and when it was said last.
    unsigned times = 1;
    double stamped = 0;

    bool shown(double now) const { return id && now < expires; }
};

class Toasts {
public:
    std::array<Toast, 5> items;
    size_t count = 0;
    // The one whisper on screen.
    Toast whisper;

    void clear() {
        count = 0;
        whisper = {};
    }

    void
    push(std::string_view text,
         double now,
         double lifetime = 3,
         ToastTone tone = ToastTone::notice,
         std::string_view title = {}) {
        if (text.empty()) return;
        if (tone == ToastTone::whisper) {
            say(whisper, text, now);
            return;
        }
        lifetime = std::clamp(lifetime, 1., 60.);
        if (count && items[count - 1].text.view() == text && items[count - 1].shown(now)) {
            auto &same = items[count - 1];
            same.expires = now + lifetime;
            same.stamped = now;
            ++same.times;
            return;
        }
        make_way(now);
        if (count == items.size()) {
            std::move(items.begin() + 1, items.end(), items.begin());
            --count;
        }
        items[count++] = {
                .id = ++newest_,
                .text = label<192>(text),
                .title = label<80>(title),
                .tone = tone,
                .started = now,
                .expires = now + lifetime,
                .stamped = now
        };
    }

private:
    uint64_t newest_ = 0;

    template <size_t Capacity>
    static HudLabel<Capacity> label(std::string_view text) {
        HudLabel<Capacity> out;
        out.assign(text);
        return out;
    }

    // A whisper takes the place of the one that is up, stamped in anew.
    void say(Toast &up, std::string_view text, double now) {
        constexpr double shortest = 1.3, longest = 2, per_letter = .025;
        if (!up.shown(now)) {
            up = {.id = ++newest_, .tone = ToastTone::whisper, .started = now};
        }
        up.text.assign(text);
        up.stamped = now;
        up.expires = now + std::min(longest, shortest + per_letter * double(text.size()));
    }

    // Plain notices don't pile up over a run: a newer one sends the last one off once it was up long enough to see.
    // Errors and unlocks stay their time.
    void make_way(double now) {
        constexpr double long_enough = 1;
        for (size_t i = 0; i < count; ++i)
            if (items[i].tone == ToastTone::notice)
                items[i].expires = std::min(items[i].expires, std::max(now, items[i].started + long_enough));
    }
};
}  // namespace native
