#pragma once
#include "room_state.hpp"
#include "room_modes.hpp"
#include "discord_rpc.hpp"
#include "room_pose.hpp"
#include "spectate_input.hpp"
#include "voice_chat.hpp"
#include <chrono>
#include <functional>
#include <optional>
#include <string>

namespace native {

struct Options;
class MenuWebView;

class RoomBridge {
public:
    using Clock = std::chrono::steady_clock;

    RoomBridge();
    RoomBridge(const RoomBridge &) = delete;
    RoomBridge &operator=(const RoomBridge &) = delete;

    RoomState room;
    RoomModes room_modes;
    NameTagSights tag_sights;
    std::optional<unsigned> observed_spectator;
    uint32_t room_events = 8;
    discord::Settings discord_settings;
    discord::Client discord;
    bool discord_allowed = false;

    void bind_presence(
            const Options &options, MenuWebView *menu, const bool &menu_ready, std::function<void(bool)> show_menu
    );
    // Once a frame: tells the menu when this attempt turns into practice or back, so the room shows your practice tag,
    // with the speed while it is slowed.
    void publish_practice(bool practicing, double speed = 1);
    void update_presence(
            Clock::time_point now,
            const std::string &map_id,
            const std::string &active_style,
            bool playback,
            bool captured,
            bool menu_visible,
            bool tutorial_practice
    );
    // Once per simulated tick (not during replay playback): samples your movement and keeps a batch when one is due.
    // It only copies into fixed buffers; send_poses() writes and sends the batches once the frame's ticks are done.
    void publish_tick(
            MenuWebView *menu,
            bool menu_ready,
            const std::string &map_id,
            bool spectator,
            const BhState &curr,
            const BhCmd &cmd,
            const BhRunState &run_state,
            const BhWeaponReport &weapon,
            const std::string &active_style,
            double speed = 1,
            bool held = false
    );

    void tas_samples(
            MenuWebView *menu,
            bool ready,
            const std::string &map,
            BhContext *core,
            BhState state,
            const BhCmd &view,
            unsigned count,
            double rate,
            double ahead,
            double interval
    );

    // This tick's HUD feed, after publish_tick: kept while someone watches you (spectate_input.hpp).
    void record_input(const spectate_input::Tick &tick, const spectate_input::Settings &settings) {
        inputs.record(tick, poses_.net_tick(), settings, tick_speed_);
    }

    spectate_input::Recorder inputs;

    // Once a frame, after its ticks: hands the batches that came due to the room.
    void send_poses(MenuWebView *menu, bool menu_ready, const std::string &map_id);

    // Voice chat. `devices` false (hidden and scripted runs) never opens a microphone or speakers.
    void enable_voice(bool devices, bool test_tone = false);

    voice::VoiceChat &voice() { return *voice_; }

    // A voiceDown (for this room only) or voicePeople message from the menu.
    void voice_message(const nlohmann::json &message);
    // Once a frame: the HUD's talker list, then the packets that came due go to the menu's socket.
    void send_voice(MenuWebView *menu, bool menu_ready, double now_ms, float master_volume, bool keys_free);

private:
    RoomPoseBatcher poses_;
    RoomPoseOutbox pose_outbox_;
    RoomPoseScript pose_script_;
    // How fast the game ran in the last tick published.
    double tick_speed_ = 1;
    uint64_t pose_generation_ = 0;
    Clock::time_point presence_time{};
    std::string presence_map;
    int64_t presence_started = 0;
    MenuWebView *menu_ = nullptr;
    const bool *menu_ready_ = nullptr;
    std::function<void(bool)> show_menu_;
    bool practice_sent_ = false;
    double practice_speed_sent_ = 1;
    std::unique_ptr<voice::VoiceChat> voice_;

    void join(const std::string &id);
    nlohmann::json presence_activity(
            const std::string &map_id,
            const std::string &active_style,
            bool playback,
            bool captured,
            bool menu_visible,
            bool tutorial_practice,
            int64_t unix_now
    ) const;
};

}  // namespace native
