#pragma once
#include <chrono>
#include <cstdint>
#include <deque>
#include <filesystem>
#include <fstream>
#include <functional>
#include <string>
#include <vector>

struct SDL_Window;

namespace native {

class MenuWebView;

// Drives one measuring run from a text file, one step a line, and writes when each step finished to an output file as
// "<Unix time in ms> <frames so far> <longest frame of the step in ms> <step>". tools/budget samples the processes from
// outside between those lines. Steps:
//   wait ready | wait play | wait map NAME   the menu page answered; the menu is closed over a map; NAME is up
//   paint                                    the menu page has put a frame on screen
//   map NAME | resume | menu                 what the menu's own buttons and the menu key do
//   send JSON                                a message as the menu page sends it (a room event, a replay, a restart)
//   minimize | restore | sleep SECONDS | mark NAME | quit
class BudgetScript {
public:
    struct Frame {
        MenuWebView *menu;
        SDL_Window *window;
        bool menu_ready;
        // Empty until a map is up, and while another one loads.
        const std::string &map;
        bool &running;
        const std::function<void()> &open_menu;
    };

    BudgetScript(const std::filesystem::path &steps, const std::filesystem::path &output);

    // Menu messages of this frame, with the script's own added and its answers taken out.
    std::vector<std::string> messages(std::vector<std::string> from_menu);
    // Once per frame, after it was presented.
    void frame(const Frame &frame);

private:
    using Clock = std::chrono::steady_clock;

    bool advance(const std::string &step, const Frame &frame);
    bool wait(const std::string &what, const Frame &frame);
    bool paint(MenuWebView *menu);

    std::deque<std::string> steps_;
    std::vector<std::string> pending_;
    std::ofstream output_;
    Clock::time_point step_started_ = Clock::now(), last_frame_ = Clock::now();
    uint64_t frames_ = 0;
    double longest_frame_ms_ = 0;
    bool paint_asked_ = false, painted_ = false;
};

}  // namespace native
