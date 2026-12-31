#include "room_bridge.hpp"
#include "options.hpp"
#include "menu_webview.hpp"
#include "tutorial_runner.hpp"
#include "room_styles.hpp"
#include "json_fields.hpp"

namespace native {
namespace {

constexpr auto presence_interval = std::chrono::milliseconds(250);

std::string hash_room(const std::string &text) {
    char hex[65]{};
    bh_sha256(reinterpret_cast<const uint8_t *>(text.data()), text.size(), hex);
    return std::string(hex);
}

}  // namespace

RoomBridge::RoomBridge() {
    discord.on_join = std::bind_front(&RoomBridge::join, this);
}

void RoomBridge::bind_presence(
        const Options &options, MenuWebView *menu, const bool &menu_ready, std::function<void(bool)> show_menu
) {
    // Hidden and scripted runs must never publish activity to the player's profile.
    discord_allowed = !options.frames && !options.hidden && options.menu_smoke.empty();
    menu_ = menu;
    menu_ready_ = &menu_ready;
    show_menu_ = std::move(show_menu);
}

void RoomBridge::join(const std::string &id) {
    if (!menu_ || !*menu_ready_) return;
    show_menu_(true);
    menu_->evaluate_js("window.bunnyhopNativeMenu?.joinRoom?.(" + nlohmann::json(id).dump() + ")");
}

void RoomBridge::update_presence(
        Clock::time_point now,
        const std::string &map_id,
        const std::string &active_style,
        bool playback,
        bool captured,
        bool menu_visible,
        bool tutorial_practice
) {
    if (now - presence_time >= presence_interval) {
        presence_time = now;
        const auto unix_now = int64_t(
                std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch())
                        .count()
        );
        if (map_id != presence_map) {
            presence_map = map_id;
            presence_started = unix_now;
        }
        const auto &settings = discord_settings;
        nlohmann::json activity;
        if (discord_allowed && settings.enabled && !settings.privacy) {
            activity = presence_activity(
                    map_id, active_style, playback, captured, menu_visible, tutorial_practice, unix_now
            );
        }
        discord.update(discord_allowed && settings.enabled && !settings.privacy, activity);
    }
}

nlohmann::json RoomBridge::presence_activity(
        const std::string &map_id,
        const std::string &active_style,
        bool playback,
        bool captured,
        bool menu_visible,
        bool tutorial_practice,
        int64_t unix_now
) const {
    native::discord::Status status;
    status.kind = map_id.empty() ? "menu" : playback ? "replay" : (!captured || menu_visible) ? "paused" : "playing";
    status.mode = playback ? "replay" : !room.id.empty() ? "multiplayer" : tutorial_practice ? "practice" : "solo";
    status.map = map_id == native::TutorialRunner::map_id ? "the tutorial" : map_id;
    status.style = wire_style_name(active_style);
    status.started_at = presence_started;
    status.room = room.id;
    return native::discord::build_activity(status, discord_settings, hash_room, unix_now);
}

void RoomBridge::publish_practice(bool practicing, double speed) {
    // A reloaded menu starts out not practising.
    if (!menu_ || !menu_ready_ || !*menu_ready_) {
        practice_sent_ = false;
        return;
    }
    if (!practicing) speed = 1;
    if (practicing == practice_sent_ && speed == practice_speed_sent_) return;
    practice_sent_ = practicing;
    practice_speed_sent_ = speed;
    HudLabel<96> script;
    script.format("window.bunnyhopNativeMenu?.onRoomPractice?.(%s,%.2f)", practicing ? "true" : "false", speed);
    menu_->evaluate_js(std::string(script.view()));
}

void RoomBridge::publish_tick(
        MenuWebView *menu,
        bool menu_ready,
        const std::string &map_id,
        bool spectator,
        const BhState &curr,
        const BhCmd &cmd,
        const BhRunState &run_state,
        const BhWeaponReport &weapon,
        const std::string &active_style,
        double speed,
        bool held
) {
    if (room.generation != pose_generation_) {
        poses_.clear();
        pose_outbox_.clear();
        pose_generation_ = room.generation;
    }
    const bool sending = menu && menu_ready && !spectator && !room.id.empty() && room.map == map_id;
    tick_speed_ = held ? 1 : speed;
    inputs.on = sending && room.inputs_wanted();
    if (!inputs.on) inputs.clear();
    const bool sample_due = poses_.advance(sending, tick_speed_);
    if (held) inputs.hold(poses_.net_tick(), curr.velocity, cmd.yaw);
    if (!sample_due) return;
    RoomPoseSample sample;
    std::copy(std::begin(curr.position), std::end(curr.position), sample.position.begin());
    std::copy(std::begin(curr.velocity), std::end(curr.velocity), sample.velocity.begin());
    // Per real second while slowed: what the others draw between samples then fits the slowed body.
    for (float &axis : sample.velocity)
        axis *= float(speed);
    // The command's view, as web sends: the angles the tick was simulated with.
    sample.yaw = cmd.yaw;
    sample.pitch = cmd.pitch;
    sample.flags = room_events | (curr.grounded ? room_flag_grounded : 0) | (curr.crouched ? room_flag_crouched : 0);
    room_events = 0;
    poses_.add(sample);
    if (!poses_.batch_due()) return;
    auto meta = room_pose_meta(run_state, curr.tick, active_style);
    meta.weapon = weapon.active;
    meta.silenced = weapon.silencer != 0;
    const auto input = inputs.take();
    pose_outbox_.add(room.generation, poses_.samples(), meta, input ? spectate_input::to_json(*input).dump() : "");
    poses_.clear();
}

void RoomBridge::tas_samples(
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
) {
    if (!count || room.id.empty()) return;
    BhRunState timer{};
    BhWeaponReport weapon{};
    bh_run_state(core, &timer);
    bh_weapon_report(core, &weapon);
    const BhState current = state;
    for (unsigned i = count; i > 0; --i) {
        const double fraction = rate > 0 ? ahead - (i - 1) * rate : ahead;
        for (unsigned axis = 0; axis < 3; ++axis)
            state.position[axis] = float(current.position[axis] + state.velocity[axis] * interval * fraction);
        publish_tick(menu, ready, map, false, state, view, timer, weapon, "tas", rate, true);
    }
}

void RoomBridge::send_poses(MenuWebView *menu, bool menu_ready, const std::string &map_id) {
    const bool sending = menu && menu_ready && !room.id.empty() && room.map == map_id;
    for (const auto &batch : pose_outbox_.batches()) {
        // A batch from before a room change belongs to a room you are no longer in.
        if (sending && batch.generation == room.generation)
            menu->evaluate_js(pose_script_.write(batch.generation, room.id, map_id, batch));
    }
    pose_outbox_.clear();
}

void RoomBridge::enable_voice(bool devices, bool test_tone) {
    constexpr float test_tone_hz = 550, test_tone_amplitude = .2f;
    std::function<std::unique_ptr<voice::CaptureSource>()> capture = voice::default_microphone;
    if (test_tone)
        capture = [] {
            return voice::tone_source(test_tone_hz, test_tone_amplitude);
        };
    if (!devices && !test_tone)
        capture = [] {
            return std::unique_ptr<voice::CaptureSource>();
        };
    voice_ = std::make_unique<voice::VoiceChat>(std::make_unique<voice::Engine>(capture, devices));
}

void RoomBridge::voice_message(const nlohmann::json &message) {
    if (json_value(message, "type", std::string()) == "voicePeople")
        return voice_->people(json_value(message, "people", nlohmann::json()));
    const auto data = message.find("data");
    if (data == message.end() || !data->is_string() || json_value(message, "id", std::string()) != room.id) return;
    if (json_value(message, "generation", uint64_t(0)) != room.generation) return;
    voice_->receive(data->get_ref<const std::string &>());
}

void RoomBridge::send_voice(MenuWebView *menu, bool menu_ready, double now_ms, float master_volume, bool keys_free) {
    voice_->frame(now_ms, master_volume, keys_free);
    for (const auto &packet : voice_->outgoing(now_ms))
        if (menu && menu_ready) menu->evaluate_js("window.bunnyhopNativeMenu?.onVoiceUp?.(\"" + packet + "\")");
}

}  // namespace native
