// Keyboard focus around the menu web view in each window mode (macOS): the
// menu takes it when shown and the game view gets it back when hidden.
#include "menu_webview.hpp"
#include "window_sdl.hpp"
#include <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#include <cassert>
#include <iostream>
#include <string>

namespace {

const char *kMenuHtml = "<!doctype html><html><body><button>Play</button></body></html>";

NSWindow *cocoa_window(SDL_Window *window) {
    const auto properties = SDL_GetWindowProperties(window);
    return (__bridge NSWindow *)SDL_GetPointerProperty(properties, SDL_PROP_WINDOW_COCOA_WINDOW_POINTER, nullptr);
}

void pump() {
    SDL_Event event;
    while (SDL_PollEvent(&event)) {
    }
}

void check_mode(const std::string &mode) {
    SDL_Window *window =
            SDL_CreateWindow("Bunnyhop menu focus test", 800, 600, SDL_WINDOW_HIDDEN | SDL_WINDOW_RESIZABLE);
    assert(window);
    native::WindowController controller(window);
    auto settings = native::default_window_settings();
    settings["windowMode"] = mode;
    if (!controller.apply(settings))
        std::cout << mode << " unavailable for a hidden window: " << controller.error() << '\n';
    {
        native::MenuWebView menu(window, kMenuHtml);
        assert(menu.available());
        NSWindow *cocoa = cocoa_window(window);
        NSView *game = cocoa.contentView;
        [cocoa makeFirstResponder:game];

        for (int round = 0; round < 3; ++round) {
            menu.set_visible(true);
            pump();
            assert(menu.visible());
            assert(menu.has_keyboard_focus() == bool(NSApp.isActive && cocoa.isKeyWindow));
            menu.set_visible(false);
            pump();
            assert(!menu.has_keyboard_focus());
            assert(cocoa.firstResponder == game);
        }

        // At launch the window itself is the first responder: closing the
        // menu still hands keys to the game view.
        [cocoa makeFirstResponder:nil];
        assert(cocoa.firstResponder == cocoa);
        menu.set_visible(true);
        assert(menu.has_keyboard_focus() == bool(NSApp.isActive && cocoa.isKeyWindow));
        [cocoa orderOut:nil];
        pump();
        assert(!menu.has_keyboard_focus());
        menu.set_visible(false);
        assert(cocoa.firstResponder == game);
    }
    SDL_DestroyWindow(window);
}

// A menu page whose process dies is loaded again; one that keeps dying is reported instead.
void check_reload() {
    SDL_Window *window = SDL_CreateWindow("Bunnyhop menu reload test", 800, 600, SDL_WINDOW_HIDDEN);
    assert(window);
    {
        native::MenuWebView menu(window,
                                 "<!doctype html><html><head></head><body><script>"
                                 "webkit.messageHandlers.bunnyhop.postMessage({type:'ready'})"
                                 "</script></body></html>");
        const auto wait_for = [&](const std::string &type) {
            const auto deadline = SDL_GetTicks() + 15000;
            while (SDL_GetTicks() < deadline) {
                pump();
                [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.01]];
                for (const auto &message : menu.drain_messages())
                    if (message.find('"' + type + '"') != std::string::npos) return true;
            }
            return false;
        };
        WKWebView *page = nil;
        for (NSView *view in cocoa_window(window).contentView.subviews)
            if ([view isKindOfClass:WKWebView.class]) page = (WKWebView *)view;
        assert(page && wait_for("ready"));
        for (int death = 0; death < 3; ++death) {
            [page.navigationDelegate webViewWebContentProcessDidTerminate:page];
            assert(wait_for("ready"));
        }
        [page.navigationDelegate webViewWebContentProcessDidTerminate:page];
        assert(wait_for("menuError"));
    }
    SDL_DestroyWindow(window);
}

} // namespace

int main() {
    @autoreleasepool {
        if (!SDL_Init(SDL_INIT_VIDEO)) {
            std::cout << "SDL video unavailable: " << SDL_GetError() << '\n';
            return 77;
        }
        for (const char *mode : {"windowed", "borderless", "fullscreen"})
            check_mode(mode);
        check_reload();
        SDL_Quit();
    }
}
