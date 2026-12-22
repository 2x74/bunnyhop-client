#pragma once
#include <cstdint>

namespace native {

// Whether the game's window needs a new picture this frame. Behind a menu that covers it, minimised, or with a still
// home backdrop, the last one can stand, and drawing the map over and over only costs power and holds the GPU's clocks
// up. While something moves or is being played, every frame is drawn.
class IdleRedraw {
public:
    struct View {
        // False while the window is minimised or hidden.
        bool on_screen = true;
        // An opaque menu lies over all of it.
        bool covered = false;
        // The picture changes by itself: play, a replay, the live home tour.
        bool moving = true;
        // Something reads or judges this very frame: a screenshot, the menu's still, a display mode on trial.
        bool wanted = false;
        int width = 0, height = 0;
    };

    // The window system lost the picture, or it was covered.
    void exposed() { stale_ = true; }

    bool due(const View &view, uint64_t now_ns) {
        // Settings changed behind the menu show up, and nothing that expects a frame now and then waits for ever.
        constexpr uint64_t longest_pause_ns = 1'000'000'000;
        const bool resized = view.width != width_ || view.height != height_;
        const bool seen = view.on_screen && !view.covered;
        const bool draw =
                view.wanted || resized || now_ns - drawn_ns_ >= longest_pause_ns || (seen && (view.moving || stale_));
        if (draw) {
            width_ = view.width;
            height_ = view.height;
            drawn_ns_ = now_ns;
        }
        stale_ = !seen || (stale_ && !draw);
        return draw;
    }

private:
    int width_ = 0, height_ = 0;
    uint64_t drawn_ns_ = 0;
    bool stale_ = true;
};

}  // namespace native
