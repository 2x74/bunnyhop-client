#pragma once
#include "display_modes.hpp"
#include "display_scaling.hpp"
#include "window_frame.hpp"
#include "window_settings.hpp"
#include <SDL3/SDL.h>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

namespace native {
// Whether the window's frames can reach the screen: shown, not minimized and not covered.
inline bool window_can_show(SDL_Window *window) {
    return !(SDL_GetWindowFlags(window) & (SDL_WINDOW_HIDDEN | SDL_WINDOW_MINIMIZED | SDL_WINDOW_OCCLUDED));
}

// A covered window that still has the focus is being played or captured by a recorder.
inline bool window_on_screen(SDL_Window *window, bool focused) {
    const auto flags = SDL_GetWindowFlags(window);
    if (flags & (SDL_WINDOW_HIDDEN | SDL_WINDOW_MINIMIZED)) return false;
    return focused || !(flags & SDL_WINDOW_OCCLUDED);
}

// Always on top is optional: some video drivers have none (Wayland), and SDL fails the call there with
// "That operation is not supported". Only a change is sent, and a refusal never fails the rest of a settings change.
// Returns whether the window now has the wanted state.
template <class Set>
bool apply_always_on_top(bool current, bool wanted, Set &&set) {
    return current == wanted || set(wanted);
}

// SDL window operations stay on the event/context thread. Preferences are only
// committed after apply() succeeds; failure rolls back the prior native mode.
class WindowController {
    // What exclusive fullscreen shows: the chosen mode and how a mode of another shape fills the monitor.
    struct ExclusiveTarget {
        FullscreenMode mode;
        std::string scaling = "stretch";

        bool operator==(const ExclusiveTarget &) const = default;
    };

    SDL_Window *window_;
    std::optional<WindowBounds> normal_;
    std::string desired_ = "windowed", error_;
    ExclusiveTarget exclusive_;
    // Windows: fullscreen at the desktop's own mode is SDL's fullscreen without a display mode (see set_exclusive).
    bool desktop_exclusive_ = false;
    bool always_on_top_refused_ = false;
    // Windows: when the borderless window is fitted to its display again after leaving exclusive fullscreen.
    std::vector<uint64_t> settle_at_ns_;

    static std::vector<WindowArea> areas() {
        std::vector<WindowArea> out;
        int count = 0;
        auto *displays = SDL_GetDisplays(&count);
        for (int i = 0; displays && i < count; i++) {
            SDL_Rect r{};
            if (SDL_GetDisplayUsableBounds(displays[i], &r)) out.push_back({r.x, r.y, r.w, r.h});
        }
        SDL_free(displays);
        return out;
    }

    bool set_mode(const std::string &mode, const ExclusiveTarget &target) {
        desktop_exclusive_ = false;
        if (mode == "windowed")
            return SDL_SetWindowFullscreen(window_, false) && SDL_SetWindowFullscreenMode(window_, nullptr)
                   && SDL_SetWindowBordered(window_, true);
        if (mode == "borderless") {
#ifdef _WIN32
            // A borderless window over the display, not SDL desktop fullscreen: Windows'
            // fullscreen optimizations turn a GL window covering exactly the screen into
            // exclusive-style presentation (alt-tab flicker, black capture). One extra row
            // keeps it a normal composited window.
            if (!SDL_SetWindowFullscreen(window_, false) || !SDL_SetWindowFullscreenMode(window_, nullptr))
                return false;
            // Restore only from maximized: restoring a minimized window would show and
            // activate it (WindowModePolicy keeps mode changes off minimized windows).
            if (SDL_GetWindowFlags(window_) & SDL_WINDOW_MAXIMIZED) SDL_RestoreWindow(window_);
            const auto r = borderless_rect();
            if (!r) return false;
            return SDL_SetWindowBordered(window_, false) && SDL_SetWindowSize(window_, r->w, r->h)
                   && SDL_SetWindowPosition(window_, r->x, r->y);
#else
            return SDL_SetWindowFullscreenMode(window_, nullptr) && SDL_SetWindowFullscreen(window_, true);
#endif
        }
        return set_exclusive(target);
    }

    static SDL_DisplayID display_at(int index) {
        int count = 0;
        auto *displays = SDL_GetDisplays(&count);
        const SDL_DisplayID id = displays && index >= 0 && index < count ? displays[index] : 0;
        SDL_free(displays);
        return id;
    }

    // The monitor the settings name, or the one the window is on.
    SDL_DisplayID target_display(const FullscreenMode &mode) const {
        int count = 0;
        auto *displays = SDL_GetDisplays(&count);
        std::vector<DisplayIdentity> known;
        std::vector<std::string> names;
        names.reserve(size_t(std::max(count, 0)));
        for (int i = 0; displays && i < count; i++) {
            const char *name = SDL_GetDisplayName(displays[i]);
            names.emplace_back(name ? name : "");
        }
        for (int i = 0; i < int(names.size()); i++)
            known.push_back({names[size_t(i)], i});
        SDL_free(displays);
        if (const auto found = matching_display(known, mode)) return display_at(int(*found));
        return SDL_GetDisplayForWindow(window_);
    }

    // The display mode to switch to: the chosen size and refresh rate, or the desktop mode.
    std::optional<SDL_DisplayMode> exclusive_mode(const FullscreenMode &mode) {
        const SDL_DisplayID display = target_display(mode);
        if (!mode.width) {
            const auto *desktop = SDL_GetDesktopDisplayMode(display);
            if (!desktop) {
                error_ = SDL_GetError();
                return std::nullopt;
            }
            return *desktop;
        }
        int count = 0;
        auto **offered = SDL_GetFullscreenDisplayModes(display, &count);
        std::vector<DisplayModeOption> options;
        for (int i = 0; offered && i < count; i++) {
            const auto &m = *offered[i];
            options.push_back(
                    {int(std::lround(m.w * m.pixel_density)),
                     int(std::lround(m.h * m.pixel_density)),
                     double(m.refresh_rate)}
            );
        }
        std::optional<SDL_DisplayMode> result;
        if (const auto found = matching_mode(options, mode)) result = *offered[*found];
        SDL_free(offered);
        if (!result)
            error_ = "This monitor doesn't offer " + std::to_string(mode.width) + "×" + std::to_string(mode.height);
        return result;
    }

    // Exclusive fullscreen moves to another monitor from windowed: SDL puts a fullscreen window on the display
    // it is on.
    bool move_to_display(SDL_DisplayID display) {
        if (SDL_GetDisplayForWindow(window_) == display) return true;
        if (SDL_GetWindowFlags(window_) & SDL_WINDOW_FULLSCREEN) {
            if (!SDL_SetWindowFullscreen(window_, false) || !SDL_SyncWindow(window_)) return false;
        }
        return SDL_SetWindowPosition(
                       window_,
                       int(SDL_WINDOWPOS_CENTERED_DISPLAY(display)),
                       int(SDL_WINDOWPOS_CENTERED_DISPLAY(display))
               )
               && SDL_SyncWindow(window_);
    }

    static bool is_desktop_mode(const SDL_DisplayMode &mode) {
        const auto *desktop = SDL_GetDesktopDisplayMode(mode.displayID);
        return desktop && desktop->w == mode.w && desktop->h == mode.h && desktop->pixel_density == mode.pixel_density
               && std::abs(desktop->refresh_rate - mode.refresh_rate) < .01f;
    }

    bool set_exclusive(const ExclusiveTarget &target) {
        SDL_SetWindowBordered(window_, true);
        const auto mode = exclusive_mode(target.mode);
        if (!mode) return false;
        if (!move_to_display(mode->displayID)) return false;
#ifdef _WIN32
        // SDL sets even the desktop's own mode with ChangeDisplaySettingsEx, and resets it each time the menu opens:
        // the monitor goes black for a second or more both ways. At the desktop mode SDL's fullscreen without a display
        // mode shows the same picture, presented the same way (Windows' fullscreen optimizations), with no mode change.
        if (is_desktop_mode(*mode)) {
            if (!SDL_SetWindowFullscreenMode(window_, nullptr) || !SDL_SetWindowFullscreen(window_, true)) return false;
            desktop_exclusive_ = true;
            return SDL_SyncWindow(window_);
        }
#endif
        if (!SDL_SetWindowFullscreenMode(window_, &*mode) || !SDL_SetWindowFullscreen(window_, true)) return false;
        if (!SDL_SyncWindow(window_)) return false;
        request_display_scaling(window_, target.scaling == "bars" ? DisplayScaling::bars : DisplayScaling::stretch);
        return true;
    }

    static ExclusiveTarget exclusive_target(const WindowJson &settings) {
        return {fullscreen_mode_setting(settings), fullscreen_scaling_setting(settings)};
    }

    // Windows borderless: the display the window is on, one row taller (see set_mode).
    std::optional<SDL_Rect> borderless_rect() const {
        SDL_Rect r{};
        if (!SDL_GetDisplayBounds(SDL_GetDisplayForWindow(window_), &r)) return std::nullopt;
        r.h += 1;
        return r;
    }

    // Windows: leaving an exclusive mode resets the monitor, and when that finishes Windows moves and rescales windows
    // (WM_DISPLAYCHANGE, WM_DPICHANGED), which can leave the borderless menu window smaller than its display, looking
    // windowed. It is fitted to the display again over the next two seconds.
    void settle_after_exclusive() {
#ifdef _WIN32
        constexpr uint64_t settle_delays_ns[] = {250'000'000, 1'000'000'000, 2'000'000'000};
        const uint64_t now = SDL_GetTicksNS();
        settle_at_ns_.clear();
        for (const auto delay : settle_delays_ns)
            settle_at_ns_.push_back(now + delay);
#endif
    }

    bool restore_bounds(WindowBounds b, bool requirePosition = false) {
        b = clamp_window_bounds(b, areas());
        if (!SDL_RestoreWindow(window_) || !SDL_SetWindowSize(window_, b.width, b.height)) return false;
        // Some compositors (notably Wayland) own placement: failure to position does
        // not make a valid resize/fullscreen change fail. Keep size restoration useful.
        if (!SDL_SetWindowPosition(window_, b.x, b.y) && requirePosition) return false;
        normal_ = b;
        if (b.maximized) return SDL_MaximizeWindow(window_);
        return true;
    }

public:
    explicit WindowController(SDL_Window *window) : window_(window) {
        observe_bounds();
        desired_ = mode();
    }

    bool is_minimized() const { return (SDL_GetWindowFlags(window_) & SDL_WINDOW_MINIMIZED) != 0; }

    const std::string &error() const { return error_; }

    std::string mode() const {
        const auto flags = SDL_GetWindowFlags(window_);
        if (!(flags & SDL_WINDOW_FULLSCREEN)) return flags & SDL_WINDOW_BORDERLESS ? "borderless" : "windowed";
        return SDL_GetWindowFullscreenMode(window_) || desktop_exclusive_ ? "fullscreen" : "borderless";
    }

    bool
    apply(const WindowJson &settings, bool restore = false, const std::optional<WindowBounds> &saved = std::nullopt) {
        const auto requested = settings.value("windowMode", std::string("windowed"));
        if (!valid_window_mode(requested)) {
            error_ = "Invalid window mode";
            return false;
        }
        error_.clear();
        const auto old = mode();
        const bool oldTop = bool(SDL_GetWindowFlags(window_) & SDL_WINDOW_ALWAYS_ON_TOP);
        if (old == "windowed") observe_bounds();
        const auto oldNormal = normal_;
        const bool remember = settings.value("rememberWindowBounds", true);
        // Launching into borderless/fullscreen: place the window at its saved bounds
        // first, so it fills the display it was last on and returns there when windowed.
        if (restore && saved && remember && requested != "windowed" && old == "windowed") {
            if (!restore_bounds(*saved) || !SDL_SyncWindow(window_)) {
                error_ = SDL_GetError();
                return false;
            }
        }
        const auto oldExclusive = exclusive_;
        const auto wantExclusive = exclusive_target(settings);
        const bool changed = old != requested || (requested == "fullscreen" && wantExclusive != exclusive_);
        bool ok = true;
        if (changed) ok = set_mode(requested, wantExclusive);
        if (changed) sync_window_frame(window_);
        if (ok && changed && requested == "fullscreen") exclusive_ = wantExclusive;
        if (ok && changed) ok = SDL_SyncWindow(window_);
        if (ok
            && !apply_always_on_top(
                    bool(SDL_GetWindowFlags(window_) & SDL_WINDOW_ALWAYS_ON_TOP),
                    settings.value("alwaysOnTop", false),
                    [&](bool on) { return SDL_SetWindowAlwaysOnTop(window_, on); }
            )
            && !always_on_top_refused_) {
            always_on_top_refused_ = true;
            std::cerr << "Always on top unavailable (" << SDL_GetCurrentVideoDriver() << "): " << SDL_GetError()
                      << '\n';
        }
        // Back to windowed: this session's last windowed bounds (saved ones only when
        // remembered). Leaving borderless otherwise keeps a display-sized window whose
        // title bar is above the screen, which can't be moved.
        if (ok && requested == "windowed" && (changed || restore)) {
            const auto bounds = restore && saved && remember ? saved : normal_;
            if (bounds) ok = restore_bounds(*bounds);
        }
        if (!ok) {
            error_ = SDL_GetError();
            if (error_.empty()) error_ = "The window manager rejected this display mode";
            set_mode(old, oldExclusive);
            sync_window_frame(window_);
            exclusive_ = oldExclusive;
            apply_always_on_top(bool(SDL_GetWindowFlags(window_) & SDL_WINDOW_ALWAYS_ON_TOP), oldTop, [&](bool on) {
                return SDL_SetWindowAlwaysOnTop(window_, on);
            });
            normal_ = oldNormal;
            if (old == "windowed" && oldNormal) restore_bounds(*oldNormal);
            desired_ = old;
            return false;
        }
        desired_ = requested;
        if (changed && old == "fullscreen" && requested == "borderless") settle_after_exclusive();
        return true;
    }

    // Once per frame: the re-fits settle_after_exclusive() scheduled.
    void settle(uint64_t now_ns) {
        if (settle_at_ns_.empty() || now_ns < settle_at_ns_.front()) return;
        settle_at_ns_.erase(settle_at_ns_.begin());
        refit();
    }

    std::optional<WindowBounds> observe_bounds() {
        const auto flags = SDL_GetWindowFlags(window_);
        if (desired_ != "windowed" || flags & (SDL_WINDOW_FULLSCREEN | SDL_WINDOW_MINIMIZED)) return std::nullopt;
        if (flags & SDL_WINDOW_MAXIMIZED) {
            if (normal_) {
                auto b = *normal_;
                b.maximized = true;
                return b;
            }
            return std::nullopt;
        }
        WindowBounds b;
        if (!SDL_GetWindowPosition(window_, &b.x, &b.y) || !SDL_GetWindowSize(window_, &b.width, &b.height))
            return std::nullopt;
        if (b.width < 240 || b.height < 240) return std::nullopt;
        normal_ = b;
        return b;
    }

    // Windows borderless follows its display's size: a resolution, scale or monitor
    // change re-fits it. Other modes are SDL's own fullscreen and follow by themselves.
    bool refit() {
#ifdef _WIN32
        if (mode() != "borderless" || (SDL_GetWindowFlags(window_) & SDL_WINDOW_MINIMIZED)) return false;
        const auto r = borderless_rect();
        SDL_Rect now{};
        if (!r || !SDL_GetWindowPosition(window_, &now.x, &now.y) || !SDL_GetWindowSize(window_, &now.w, &now.h))
            return false;
        if (now.x == r->x && now.y == r->y && now.w == r->w && now.h == r->h) return false;
        return SDL_SetWindowSize(window_, r->w, r->h) && SDL_SetWindowPosition(window_, r->x, r->y);
#else
        return false;
#endif
    }

    // The bounds to save while not windowed: the last windowed ones.
    std::optional<WindowBounds> saved_bounds() {
        if (auto bounds = observe_bounds()) return bounds;
        return normal_;
    }

    bool center() {
        error_.clear();
        if (mode() != "windowed") {
            error_ = "Centering is available in windowed mode";
            return false;
        }
        WindowBounds b;
        if (!SDL_GetWindowSize(window_, &b.width, &b.height)) {
            error_ = SDL_GetError();
            return false;
        }
        const auto display = SDL_GetDisplayForWindow(window_);
        SDL_Rect area{};
        if (!SDL_GetDisplayUsableBounds(display, &area)) {
            error_ = SDL_GetError();
            return false;
        }
        b.width = std::min(b.width, area.w);
        b.height = std::min(b.height, area.h);
        b.x = area.x + (area.w - b.width) / 2;
        b.y = area.y + (area.h - b.height) / 2;
        const bool ok = restore_bounds(b, true);
        if (!ok) error_ = SDL_GetError();
        return ok;
    }

    bool minimize() {
        error_.clear();
        const bool ok = SDL_MinimizeWindow(window_);
        if (!ok) error_ = SDL_GetError();
        return ok;
    }

    bool maximize() {
        error_.clear();
        if (mode() != "windowed") {
            error_ = "Maximize is available in windowed mode";
            return false;
        }
        const bool maximized = bool(SDL_GetWindowFlags(window_) & SDL_WINDOW_MAXIMIZED);
        if (!maximized) observe_bounds();
        const bool ok = maximized ? SDL_RestoreWindow(window_) : SDL_MaximizeWindow(window_);
        if (!ok) error_ = SDL_GetError();
        return ok;
    }

    bool focus_lost(const WindowJson &settings) {
        if (!settings.value("minimizeOnFocusLoss", false) || mode() == "windowed") return false;
        return SDL_MinimizeWindow(window_);
    }
};
}  // namespace native
