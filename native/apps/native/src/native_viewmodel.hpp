#pragma once
#include "actor_anim.hpp"
#include "tp_inspect.hpp"
#include "gun_hold.hpp"
#include "third_person_events.hpp"
#include "first_person_weapons.hpp"
#include "model_light.hpp"
#include "back_slot.hpp"
#include "worn.hpp"
#include "hop_layer.hpp"
#include "live_hilt_layer.hpp"
#include "first_person_charm.hpp"
#include "bones_ring.hpp"
#include "design_instances.hpp"
#include "design_blocks.hpp"
#include "design_stones.hpp"
#include <charconv>
#include <chrono>
#include <iostream>
#include <optional>
#include <span>
#ifndef BUNNYHOP_NATIVE_ASSET_ROOT
#define BUNNYHOP_NATIVE_ASSET_ROOT "target/native-assets"
#endif
// Original meshes/pose clips and cosmetic shader recipes are compiled to data at build time.
// This runtime uses native OpenGL GPU skinning; it embeds no JavaScript or web renderer.
class NativeViewmodel {
    using Clip = native_vm::PoseClip;
    using Entry = native_vm::PoseEntry;

    // Four-float attributes only some meshes carry (export-viewmodels.ts EXTRA_ATTRIBUTES), each in a buffer of its
    // own: a back item's motion code (backfx), a sprung lock's root (hairRoot) and a weapon's edges.
    static constexpr std::array<const char *, 3> extra_attributes = {"backfx", "hairRoot", "edgeDist"};
    static constexpr std::array<GLuint, extra_attributes.size()> extra_locations = {11, 10, 12};
    static constexpr size_t no_extra = SIZE_MAX;

    struct Mesh {
        GLuint vao = 0, vbo = 0, ebo = 0;
        size_t vertices = 0, offset = 0, indices = 0, indexOffset = 0, glowOffset = 0;
        GLuint glowVbo = 0;
        std::array<size_t, extra_attributes.size()> extraOffsets{no_extra, no_extra, no_extra};
        std::array<GLuint, extra_attributes.size()> extraVbos{};
        std::array<float, 8> marks{};
        std::array<float, 3> row{};
        std::unique_ptr<design::Lines> lines;
        std::unordered_map<std::string, design::Blocks> blocks;
        std::unordered_map<std::string, design::Stones> stones;
        bool borrowed = false;
    };

    struct HeadwearFit {
        std::array<float, 3> scale{1, 1, 1}, offset{}, faceScale{1, 1, 1}, faceOffset{};
    };

    struct Look {
        std::string outfit = "outfit-cream", knife = "carrot", glove = "knit", gloveId = "glove-knit", hat,
                    body = "classic", bodyLook = "bunny", hatMesh;
        int finish = 0, crown = 0, camoKind = -1, camoStamp = 0, camoSheen = 0;
        bool hiltOn = false;
        design::WireLook wire;
        bool gemHands = false;
        std::string metalSuffix;
        std::array<float, 4> cast{};
        // The hilt id, kept for a living hilt's first-person pieces (live_hilt_layer.hpp).
        std::string hiltId;
        std::array<float, 9> hiltA{}, hiltB{};
        std::array<float, 3> hiltM{};
        std::array<float, 12> camoColors{};
        std::array<float, 9> camoTpColors{};
        std::array<float, 4> camoParams{};
        float camoScale = 1;
        // The standard bunny lowers its hood for a wig (loadout.ts isWig).
        bool hoodDown = false;
        std::array<float, 24> palette{};
        std::array<float, 15> gloveColors{};
        // The colourway's pattern on the hoodie (web fabric.ts setGarmentPattern): kind 0 is none.
        // A broad blade's half widths at the guard and the tip (0: the carrot's taper), for finish patterns.
        std::array<float, 2> finishHalf{};
        std::array<float, 4> patternKind{0, 1, 1, 0}, patternShape{};
        std::array<float, 6> patternColors{};
        std::array<float, 3> accent{}, hairColor{};
        // The ponytail's length over the built one (loadout.hairLength / 100).
        float hairLength = 1;
        // The 16th packed field (hair_motion.hpp unpack_head): the mask over the face, or a wig's highlight (linear,
        // a = 1 when one is picked).
        bool maskOn = false;
        std::array<float, 4> hairHighlight{};
        // Spiky Hair and Long Hair: sprung locks, their length factor, and whether they rest over the lowered hood.
        bool sprungHair = false;
        float sprungLength = 1, hairRests = 0;
        HeadwearFit fit;
        native_back::Worn back;
        // What else it wears (worn.hpp), or null; its id, which the first-person cuffs follow; and the hoodie's small
        // print while the Life Ring frames it.
        const native_worn::Item *wornItem = nullptr;
        std::string worn, smallPrint;
        // The hop effect (packed field 12, "hop-*[:trail]") and the trail colours it takes (linear).
        const std::vector<native_hop::Part> *hop = nullptr;
        std::string hopTrail;
    };

    struct CachedLook {
        std::string outfit, packed, continuation;
        Look look;
        bool used = false;
    };

    std::array<CachedLook, 128> lookCache;
    size_t nextLook = 0;
    native_vm::KnifeRig previewKnifeRig;
    // previewKnifeRig.knife as a set, for the first-person charm's fit.
    std::set<int> previewKnifeBones;
    std::vector<float> basePose;
    std::unique_ptr<NativePresentation> gunFx;
    double gunFlashStarted = -100;
    std::shared_ptr<native_actor_anim::Data> actorAnimationData;
    std::unordered_map<std::string, std::unique_ptr<native_actor_anim::State>> actorAnimationStates;
    BhContext *groundCore = nullptr;
    double motionScale = 1;
    native_render::ModelLight modelLight;
    Gl &gl;
    using PlayerProgram = native_render::PlayerProgram;
    using PlayerMaterial = native_render::PlayerMaterial;
    static constexpr size_t vertex_floats = 26;
    // The metals' scene reflection sampler: a black cube on its own unit, read only when a look turns reflections on.
    static constexpr GLint reflection_unit = 9;
    GLuint identityBonesTexture = 0, reflectionCube = 0;
    std::optional<BonesRing<Gl>> bones;
    std::unordered_map<int, PlayerProgram> programs;
    std::unique_ptr<native_render::PlayerShaderSources> shaders;
    // Detail by graphics look (finishes/detail.ts tierOf, player/look-tier.ts lookTierOf): Potato, Plain, Source.
    int cosmeticsTier = 2, playerLookTier = 1;
    bool roomMaterial = false;
    std::unordered_map<std::string, Entry> entries;
    std::unordered_map<std::string, Mesh> meshes;
    std::vector<std::string> weapons;
    std::shared_ptr<const native_vm::ModelData> modelData;
    const nlohmann::json &metadata;
    std::vector<float> pose;
    std::unordered_set<int> borrowedPrograms;
    std::unordered_map<int, PlayerProgram> handedOffPrograms;
    native_render::KnifeSpinner spinner;
    native_render::InspectCueQueue inspectCueQueue;
    // The first-person weapons pass (first_person_weapons.hpp): what the knife or gun in hand shows each frame.
    std::unique_ptr<native_vm::FirstPersonWeapons> firstPerson;
    std::string firstPersonEntry;
    uint32_t firstPersonWeapon = 0;
    std::vector<float> layerPose;
    std::optional<native_render::Glow> localGlow;
    native_render::DesignClock designClock;
    struct Metal {
        int camo, finish, code;
        std::string suffix;
        std::array<float, 4> color{};
    };
    std::vector<Metal> metals;
    int rgbCamo = -1, rgbFinish = 0;
    int diamondCamo = -1, diamondFinish = 0;
    float chainAway = 0;
    std::optional<design::GemPass> stoneProgram, glintProgram;
    std::array<design::StoneMotion, 2> stoneMotion;
    std::array<float, 11> stoneRates{};
    int cubesCamo = -1, cubesFinish = 0;
    bool flatDesigns = false, holdWave = false;
    std::optional<design::BlockProgram> blockProgram;
    inline static const std::string sideBlocks = "side", bladeBlocks = "blade";
    int wireCamo = -1, wireFinish = 0;
    std::optional<design::WireProgram> wireProgram;
    bool showGlow = true, firstPersonGlow = true;
    Look equipped;
    std::string previewLoadout, previewContinuation;
    std::array<float, 3> ghostColor{1, .54f, .047f}, ghostRim{1, .54f, .047f};

    struct ActorParts {
        std::string id, outfit, loadout, continuation;
        uint32_t weapon = 0;
        bool silenced = false, emptyHand = false, used = false;
        // Body, small print, hat, back item, worn item, weapon, silencer.
        std::array<std::string, 7> names;
        size_t count = 0;
    };

    std::array<ActorParts, 68> actorParts;
    size_t nextActorParts = 0;

    std::span<const std::string> parts_for(const native_render::Actor &actor, const Look &look) {
        ActorParts *parts = nullptr;
        for (auto &cached : actorParts) {
            if (cached.used && cached.id == actor.id) {
                parts = &cached;
                break;
            }
        }
        if (parts && parts->outfit == actor.outfit && parts->loadout == actor.loadout
            && parts->continuation == actor.charm && parts->weapon == actor.frame.weapon
            && parts->silenced == actor.silenced && parts->emptyHand == actor.emptyHand) {
            return {parts->names.data(), parts->count};
        }
        if (!parts) parts = &actorParts[nextActorParts++ % actorParts.size()];
        parts->used = true;
        parts->id = actor.id;
        parts->outfit = actor.outfit;
        parts->loadout = actor.loadout;
        parts->continuation = actor.charm;
        parts->weapon = actor.frame.weapon;
        parts->silenced = actor.silenced;
        parts->emptyHand = actor.emptyHand;
        parts->count = 0;
        const auto &body = look.bodyLook;
        parts->names[parts->count++] = "body:" + body + ":" + (body == "bunny" ? look.body : "classic") + ":"
                                       + look.glove + (look.hoodDown ? ":down" : "")
                                       + (look.smallPrint.empty() ? "" : ":bare");
        if (!look.smallPrint.empty()) parts->names[parts->count++] = look.smallPrint;
        if (!look.hatMesh.empty()) parts->names[parts->count++] = look.hatMesh;
        if (!look.back.mesh.empty()) parts->names[parts->count++] = look.back.mesh;
        if (look.wornItem) parts->names[parts->count++] = look.wornItem->mesh;
        const auto &gun = weapons[std::min(size_t(actor.frame.weapon), weapons.size() - 1)];
        if (actor.emptyHand) return {parts->names.data(), parts->count};
        if (gun.empty() || gun == "knife") {
            const auto *suffix = look.finish == rgbFinish ? ":rgb" : look.finish == cubesFinish ? ":relief" : "";
            parts->names[parts->count++] = "tpknife:" + look.knife + suffix;
        } else {
            const auto *suffix = look.camoKind == rgbCamo     ? ":rgb"
                                 : look.camoKind == cubesCamo ? ":relief"
                                                              : look.camoKind == diamondCamo ? ":diamond"
                                                              : look.metalSuffix.c_str();
            parts->names[parts->count++] = "tpgun:" + gun + suffix;
            if (actor.silenced) parts->names[parts->count++] = "tpsilencer:" + gun + suffix;
        }
        return {parts->names.data(), parts->count};
    }

    bool holds_gun(const native_render::Actor &actor) const {
        const auto &gun = weapons[std::min(size_t(actor.frame.weapon), weapons.size() - 1)];
        return !actor.emptyHand && !gun.empty() && gun != "knife";
    }

    std::array<std::array<float, 3>, 2> previewTrail{{{1, .761f, .239f}, {1, .761f, .239f}}};
    bool previewTrailVisible = true, previewDust = false;
    native_render::TrailShapes previewShapes;
    std::string dustTrailId;
    native_render::TrailDust dust;
    std::vector<std::string> actorNames;
    std::vector<int> actorParents;
    std::vector<float> actorBind;
    nlohmann::json tpInspects;
    std::unordered_map<std::string, native_tp::PartPose> tpParts;

    // A worn back item's motion on one player (web model.ts update and sleeveLayer).
    struct BackState {
        std::string mesh;
        native_back::Motion motion;
        native_back::SleeveMotion sleeves;
        native_back::Uniforms uniforms;
        std::array<float, 4> cape{};
        std::array<float, 4> robe_left{}, robe_right{};
    };

    // The hanging parts of what a player wears (web model.ts wearLayer).
    struct WornState {
        const native_worn::Item *item = nullptr;
        native_worn::Motion motion;
    };

    native_worn::Catalog wornCatalog;

    struct ActorAction {
        native_tp::Combo gesture;
        double last = -1;
        double attack = -100, inspect = -100;
        unsigned mode = 0, weapon = 0;
        std::string knife;
        int inspectIndex = -1;
        unsigned inspectLoops = 0;
        native_render::AccessoryMotion accessory;
        native_render::PonytailMotion ponytail;
        native_render::HairMotion hair;
        BackState back;
        WornState worn;
    };

    std::unordered_map<std::string, ActorAction> actorActions;

    // Hop effects: the recipes, the layer (made at the first burst), each player's emitter and its clock slot.
    struct ActorHop {
        native_hop::Emitter emitter;
        int slot = -1;
    };

    std::optional<native_hop::Recipes> hopRecipes;
    std::unique_ptr<native_hop::Layer> hopLayer;
    // Set when the driver rejected the hop shader; looks keep pointing into hopRecipes, so it stays loaded.
    bool hopLayerFailed = false;
    std::unordered_map<std::string, ActorHop> actorHops;
    std::filesystem::path hopAssetRoot;
    // Settings: other players' hop effects (yours always show), and the Potato and reduced-motion scales.
    bool showOtherHops = true;
    // The Robe's first-person sleeves: the setting, the mesh and their lag.
    inline static const std::string first_person_robe = "fprobe";
    bool showFirstPersonRobe = true;
    native_back::FirstPersonSleeves firstPersonSleeves;
    double firstPersonSleevesAt = -1;
    // A living hilt's first-person pieces (made with the GL objects; none in a CPU-only viewmodel).
    std::unique_ptr<native_hilt::Layer> liveHilt;
    // The charm on the knife in first person (first_person_charm.hpp), its bones' texture and this frame's model-space
    // bones and player velocity.
    std::unique_ptr<native_charm::FirstPersonCharm> firstPersonCharm;
    GLuint charmBonesTexture = 0;
    std::vector<float> charmModelBones;
    std::array<double, 3> firstPersonVelocity{};

    // The two-handed third-person gun hold (gun_hold.hpp): per gun data, and per actor its pose state and where its
    // muzzle was last drawn (world space), for the flash and tracer of its next shot.
    struct ActorHold {
        std::unique_ptr<native_gun::GunHold> hold;
        std::optional<std::array<float, 3>> muzzle;
        uint32_t noise = 0x9e3779b9u;
    };

    std::unordered_map<std::string, native_gun::GunHoldData> gunHolds;
    std::optional<native_gun::Rig> gunRig;
    std::unordered_map<std::string, ActorHold> actorHolds;
    std::vector<std::string> gunRigNames;
    float previewYaw = 0, previewPitch = 0;
    // The Hop effect tab's last hop: the menu asks for frames every ~66 ms, so a hop is due whenever a new one started.
    long previewStageHop = -1;
    float bobScale = .5f, swayScale = 1, viewYaw = 0, viewPitch = 0;
    float fov = 54, offsetX = .6f, offsetY = 1.5f, offsetZ = -.9f;
    bool leftHand = false, quietInspect = false;
    // Menu and export previews hold the weapon still (no movement feel).
    bool previewing = false;

    const Clip *clip(const Entry &entry, const std::string &name) const {
        for (const auto &c : entry.clips)
            if (c.name == name) return &c;
        for (const auto &c : entry.clips)
            if (c.name == "idle") return &c;
        return entry.clips.empty() ? nullptr : &entry.clips.front();
    }

    static std::string body_look(const std::string &outfit) {
        return outfit == "outfit-tek"     ? "tek"
               : outfit == "outfit-plush" ? "plush"
               : outfit == "outfit-bune"  ? "bune"
                                          : "bunny";
    }

    static bool listed(const nlohmann::json &list, const std::string &id) {
        return std::find(list.begin(), list.end(), id) != list.end();
    }

    // Packed loadout fields 8, 9 and 15 (loadout.ts packLoadout): a wig's colour as six hex digits, its length as a
    // whole percent, and the hat's own option (a highlight, or the mask over the face). Each counts only for the hats
    // that take it.
    void read_hair(const std::vector<std::string> &fields, Look &out) const {
        const auto &hair = metadata.at("hair");
        linearColor(hair.at("defaultColor").get<uint32_t>(), out.hairColor.data());
        const auto head = native_render::unpack_head(fields.size() > 15 ? fields[15] : std::string());
        out.maskOn = head.mask_on;
        if (out.hat.empty() || !listed(hair.at("hats"), out.hat)) return;
        if (head.has_highlight) {
            linearColor(head.highlight, out.hairHighlight.data());
            out.hairHighlight[3] = 1;
        }
        const auto &color = fields.size() > 8 ? fields[8] : std::string();
        if (color.size() == 6 && color.find_first_not_of("0123456789abcdefABCDEF") == std::string::npos)
            linearColor(uint32_t(std::stoul(color, nullptr, 16)), out.hairColor.data());
        read_hair_length(fields.size() > 9 ? fields[9] : std::string(), out);
    }

    // The ponytail draws the percent over 100; sprung styles (Spiky Hair, Long Hair) map it onto their own range.
    void read_hair_length(const std::string &length, Look &out) const {
        const auto &hair = metadata.at("hair");
        out.sprungHair = hair.contains("sprung") && listed(hair.at("sprung"), out.hat);
        int percent = 100;
        const auto &limits = hair.at("length");
        if (listed(hair.at("lengthHats"), out.hat) && !length.empty() && length.size() <= 3
            && length.find_first_not_of("0123456789") == std::string::npos)
            percent = std::clamp(std::stoi(length), limits.at("min").get<int>(), limits.at("max").get<int>());
        out.hairLength = float(percent) / 100;
        out.sprungLength = out.hairLength;
        const auto ranges = hair.find("ranges");
        if (ranges == hair.end() || !ranges->contains(out.hat)) return;
        const auto &range = ranges->at(out.hat);
        out.sprungLength = float(native_render::hair_length_factor(
                percent, range.at("min").get<double>(), range.at("max").get<double>(), true
        ));
    }

    static std::array<float, 3> vector3(const nlohmann::json &value) {
        return {value.at(0).get<float>(), value.at(1).get<float>(), value.at(2).get<float>()};
    }

    // The website's hat fit for this body (player/bunny/hat-fit.ts, exported per look and hat) and which mesh it wears.
    void read_pattern(Look &out) const {
        const auto &patterns = metadata.at("outfitPatterns");
        const auto found = patterns.find(out.outfit);
        if (found == patterns.end()) return;
        const auto copy = [](const nlohmann::json &values, auto &into) {
            for (size_t i = 0; i < into.size(); ++i)
                into[i] = values.at(i).get<float>();
        };
        copy(found->at("kind"), out.patternKind);
        copy(found->at("shape"), out.patternShape);
        copy(found->at("colors"), out.patternColors);
    }

    void fit_headwear(Look &out) const {
        out.bodyLook = body_look(out.outfit);
        if (!out.hat.empty()) {
            const auto &byLook = metadata.at("hats").at(out.hat);
            if (byLook.contains(out.bodyLook)) out.hatMesh = byLook.at(out.bodyLook);
            // The second way to wear it (the Kitsune Mask over the face).
            const auto faces = metadata.find("hatFaces");
            if (out.maskOn && faces != metadata.end() && faces->contains(out.hat)
                && faces->at(out.hat).contains(out.bodyLook))
                out.hatMesh = faces->at(out.hat).at(out.bodyLook);
            out.hoodDown = out.bodyLook == "bunny" && listed(metadata.at("hair").at("hats"), out.hat);
            // Sprung locks rest over the lowered hood on the standard bunny only (hair-fx.ts hairRests).
            out.hairRests = out.sprungHair && out.bodyLook == "bunny" ? 1 : 0;
        } else if (out.crown)
            out.hatMesh = "crown:" + std::to_string(out.crown);
        const auto &fits = metadata.at("hatFits").at(out.bodyLook);
        const auto &fit = fits.contains(out.hat) ? fits.at(out.hat) : fits.at("");
        out.fit.scale = vector3(fit.at("scale"));
        out.fit.offset = vector3(fit.at("offset"));
        out.fit.faceScale = out.fit.scale;
        out.fit.faceOffset = out.fit.offset;
        if (fit.contains("face")) {
            out.fit.faceScale = vector3(fit.at("face").at("scale"));
            out.fit.faceOffset = vector3(fit.at("face").at("offset"));
        }
    }

    // Packed loadout fields 13 and 14 (loadout.ts packLoadout): the back item and its options. An item this build
    // doesn't have is not drawn.
    void read_finish_shape(Look &out) const {
        const auto &shapes = metadata.at("finishShapes");
        const auto found = shapes.find(out.knife);
        if (found != shapes.end()) out.finishHalf = found->get<std::array<float, 2>>();
    }

    void read_back(const std::vector<std::string> &fields, Look &out) const {
        constexpr size_t back_field = 13, options_field = 14;
        if (fields.size() <= back_field || fields[0] != "2") return;
        const auto &backs = metadata.at("backs");
        const auto &id = fields[back_field];
        const auto kind = backs.at("kinds").find(id);
        if (kind == backs.at("kinds").end()) return;
        auto &back = out.back;
        back.id = id;
        back.kind = native_back::kind_named(kind->get<std::string>());
        const auto &options = fields.size() > options_field ? fields[options_field] : std::string();
        back.options = id == native_back::robe_item    ? native_back::unpack_robe(options)
                       : id == native_back::medal_item ? native_back::unpack_medal(options)
                                                       : native_back::unpack_cape(options);
        const auto &lengths = backs.at("capeLengths");
        const int step = lengths.size() > 1 ? lengths[1].get<int>() - lengths[0].get<int>() : 5;
        const auto fit =
                native_back::fit_for(out.bodyLook, out.body == "feminine", out.hoodDown, out.hat == "hat-ponytail");
        const int drawn = native_back::drawn_cape_length(back.options.cape_length, step);
        back.mesh = native_back::mesh_key(id, fit, drawn, back.options.robe_tied, back.options.medal);
        const auto rig = backs.at("rigs").find(back.mesh);
        if (rig == backs.at("rigs").end() || !meshes.count(back.mesh)) {
            back = {};
            return;
        }
        read_back_rig(*rig, back);
        if (out.hat == "hat-ponytail") back.ponytail_rest = native_back::ponytail_rest(id, out.bodyLook == "bunny");
        read_back_tones(out);
    }

    // What else the bunny wears, from the loadout's continuation. Not drawn where something covers it (wear.ts
    // wearHidden: those fits aren't exported).
    void read_worn(const std::string &continuation, Look &out) const {
        const auto id = native_worn::worn_id(continuation);
        if (id.empty()) return;
        out.worn = id;
        out.wornItem = wornCatalog.find(native_worn::fit_key(id, out.bodyLook, out.body, out.hoodDown, out.back.id));
    }

    // The Life Ring frames the hoodie's mark, printed small in its hole (prebuild-parts.ts printOf). A body without the
    // mark has no such print.
    void read_small_print(Look &out) const {
        if (out.back.id != "back-buoy") return;
        const std::string place = out.hoodDown ? "down" : out.hat == "hat-ponytail" ? "tail" : "up";
        const std::string build = out.bodyLook == "bunny" ? out.body : "classic";
        const auto name = "print:" + out.bodyLook + ":" + build + ":" + place;
        if (meshes.count(name)) out.smallPrint = name;
    }

    static void read_back_rig(const nlohmann::json &rig, native_back::Worn &back) {
        back.pivot = vector3(rig.at("pivot"));
        back.axis = vector3(rig.at("axis"));
        back.pivot2 = rig.contains("pivot2") ? vector3(rig.at("pivot2")) : back.pivot;
        if (rig.contains("hang")) back.cape = {1, rig["hang"][0].get<float>(), rig["hang"][1].get<float>(), 0};
        if (rig.contains("robe")) {
            const auto &robe = rig.at("robe");
            back.robe = {
                    float(back.options.robe_pattern),
                    robe.at("drop").get<float>(),
                    robe.at("radius").get<float>(),
                    robe.at("from").get<float>()
            };
        }
    }

    static void read_back_tones(Look &out) {
        auto &back = out.back;
        constexpr size_t pants_slot = 2;
        const native_back::Rgb accent = out.accent;
        const native_back::Rgb pants = {
                out.palette[pants_slot * 3], out.palette[pants_slot * 3 + 1], out.palette[pants_slot * 3 + 2]
        };
        const auto tones = back.kind == native_back::Kind::robe
                                   ? native_back::robe_tones(pants, accent, back.options.outer, back.options.lining)
                                   : native_back::cape_tones(accent, back.options.outer, back.options.lining);
        for (size_t role = 0; role < 4; ++role)
            std::copy(tones[role].begin(), tones[role].end(), back.tones.begin() + long(role * 3));
    }

    void read_hop(const std::vector<std::string> &fields, Look &out) const {
        constexpr size_t hop_field = 12;
        if (!hopRecipes || fields.size() <= hop_field || fields[0] != "2") return;
        const auto &field = fields[hop_field];
        const auto colon = field.find(':');
        out.hop = hopRecipes->effect(field.substr(0, colon));
        if (!out.hop) return;
        out.hopTrail = colon == std::string::npos ? hopRecipes->default_trail : "trail-" + field.substr(colon + 1);
    }

    // `packed` and `continuation`: a loadout's two texts (loadout.ts packLoadout, packLoadoutExt).
    const Look &look(const std::string &outfit, const std::string &packed, const std::string &continuation) {
        for (const auto &cached : lookCache) {
            if (cached.used && cached.outfit == outfit && cached.packed == packed
                && cached.continuation == continuation)
                return cached.look;
        }
        auto &cached = lookCache[nextLook++ % lookCache.size()];
        cached.outfit = outfit;
        cached.packed = packed;
        cached.continuation = continuation;
        cached.used = true;
        Look out;
        if (metadata.at("outfits").contains(outfit)) out.outfit = outfit;
        std::vector<std::string> f;
        std::stringstream stream(packed.size() <= 200 ? packed : "");
        std::string part;
        while (std::getline(stream, part, ';'))
            f.push_back(part);
        if (f.size() >= 4 && (f[0] == "2" || (f[0] == "1" && f.size() >= 6))) {
            const auto knife = f[1].rfind("knife-", 0) == 0 ? f[1].substr(6) : f[1];
            if (meshes.count("fpknife:" + knife)) out.knife = knife;
            if (metadata.at("finishes").contains(f[2])) out.finish = metadata["finishes"][f[2]];
            const auto id = f[f[0] == "2" ? 3 : 5];
            if (metadata.at("gloves").contains(id)) {
                out.gloveId = id;
                out.glove = metadata["gloves"][id]["style"];
            }
            const size_t crown = f[0] == "2" ? 4 : 6;
            if (f.size() > crown && f[crown].size() == 1 && f[crown][0] >= '1' && f[crown][0] <= '3')
                out.crown = f[crown][0] - '0';
            if (f[0] == "2") {
                if (f.size() > 5 && metadata.at("hats").contains(f[5])) out.hat = f[5];
                if (f.size() > 6 && f[6] == "body-b") out.body = "feminine";
                read_hair(f, out);
                if (f.size() > 10 && metadata.at("hilts").contains(f[10])
                    && metadata.at("hilts").at(f[10]).is_object()) {
                    const auto &skin = metadata.at("hilts").at(f[10]);
                    const char *roles[] = {"grip", "guard", "pommel"};
                    for (size_t i = 0; i < 3; ++i) {
                        const auto &layer = skin.at(roles[i]);
                        out.hiltM[i] = layer.at("kind").get<float>();
                        linearColor(layer.at("color").get<uint32_t>(), out.hiltA.data() + i * 3);
                        linearColor(layer.at("alt").get<uint32_t>(), out.hiltB.data() + i * 3);
                    }
                    out.hiltOn = true;
                    out.hiltId = f[10];
                }
                if (f.size() > 11 && metadata.at("camos").contains(f[11])) {
                    const auto &style = metadata.at("camos").at(f[11]);
                    out.camoKind = style.at("kind").get<int>();
                    out.camoStamp = style.at("stamp").get<int>();
                    out.camoSheen = style.at("sheen").get<int>();
                    out.camoScale = style.at("scale").get<float>();
                    for (size_t i = 0; i < 3; ++i)
                        linearColor(style.at("tpColors").at(i).get<uint32_t>(), out.camoTpColors.data() + i * 3);
                    for (size_t i = 0; i < 4; ++i) {
                        linearColor(style.at("colors").at(i).get<uint32_t>(), out.camoColors.data() + i * 3);
                        out.camoParams[i] = style.at("p").at(i).get<float>();
                    }
                }
            }
        }
        for (const auto &metal : metals) {
            if (metal.camo == out.camoKind) out.metalSuffix = metal.suffix;
            if (metal.finish == out.finish) out.cast = metal.color;
        }
        out.gemHands = metadata.at("gloves").at(out.gloveId).value("gem", false);
        out.wire.knife = out.finish == wireFinish;
        out.wire.gun = out.camoKind == wireCamo;
        out.wire.handle = out.wire.knife && !out.hiltOn;
        out.wire.gloves = metadata.at("gloves").at(out.gloveId).value("wire", false);
        out.wire.sleeves = out.wire.gloves && native_render::wire_sleeves(continuation);
        // Wireframe draws the item itself. Keep its hands and any painted hilt in the regular material.
        if (out.wire.knife) out.finish = 0;
        if (out.wire.gun) out.camoKind = -1;
        // These two character outfits ship with matching paws in the site's default loadout.
        if (!out.wire.gloves && out.glove == "knit" && (out.outfit == "outfit-plush" || out.outfit == "outfit-bune")) {
            out.glove = out.outfit.substr(7);
            out.gloveId = "glove-" + out.glove;
        }
        const auto &palette = metadata.at("outfits").at(out.outfit);
        const char *slots[] = {"hoodie", "trim", "pants", "pantsTrim", "shoe", "face", "glove", "detail"};
        for (size_t slot = 0; slot < 8; ++slot)
            linearColor(palette.at(slots[slot]), out.palette.data() + slot * 3);
        linearColor(palette.at("accent"), out.accent.data());
        read_pattern(out);
        const auto &glove = metadata.at("gloves").at(out.gloveId);
        const char *gloveSlots[] = {"base", "fingers", "tips", "strap", "detail"};
        for (size_t slot = 0; slot < 5; ++slot)
            linearColor(glove.at(gloveSlots[slot]), out.gloveColors.data() + slot * 3);
        fit_headwear(out);
        read_finish_shape(out);
        read_back(f, out);
        read_worn(continuation, out);
        read_small_print(out);
        read_hop(f, out);
        cached.look = std::move(out);
        return cached.look;
    }

    struct ProgramSpec {
        int finish, camo, stamp, sheen;
        bool glove, detail, hilt;
        PlayerMaterial material;
        bool shell, flat;

        int key() const {
            return native_render::player_program_key(finish, glove, detail, hilt, camo, stamp, sheen, material, flat);
        }
    };

    ProgramSpec program_spec(const Look &look, PlayerMaterial material, bool detail, bool flat = false) const {
        const bool solid = material == PlayerMaterial::solid;
        // A dressed gun already has the site's flat paint. Other third-person guns all take the same
        // CAMO_TP program, regardless of the first-person stamp, sheen and pattern.
        const bool paint = solid && !detail && look.camoKind >= 0 && look.camoKind != rgbCamo
                           && look.camoKind != cubesCamo && look.camoKind != diamondCamo && look.metalSuffix.empty();
        const bool baked = !detail
                           && (look.finish == rgbFinish || look.finish == cubesFinish || look.finish == diamondFinish
                               || look.cast[3] != 0);
        const int finish = solid && !baked ? look.finish : 0;
        const int camo = material == PlayerMaterial::gun ? look.camoKind : paint ? 0 : -1;
        const bool shell = finish == cubesFinish || camo == cubesCamo || finish == diamondFinish || camo == diamondCamo;
        return {finish,
                camo,
                material == PlayerMaterial::gun && camo >= 0 ? look.camoStamp : 0,
                material == PlayerMaterial::gun && camo >= 0 ? look.camoSheen : 0,
                !detail && look.glove != "knit" && !look.gemHands,
                detail,
                solid && look.hiltOn,
                material,
                shell,
                flat && (shell || (finish && look.cast[3] != 0) || (camo >= 0 && !look.metalSuffix.empty()))};
    }

    std::pair<std::string, std::string> program_sources(const ProgramSpec &spec) const {
        const auto [finish, camo, stamp, sheen, glove, detail, hilt, material, shell, flat] = spec;
        auto defines = native_render::player_defines(finish, glove, detail, hilt, camo, stamp, sheen, material);
        if (roomMaterial && !detail && material == PlayerMaterial::solid) defines += "#define NATIVE_ROOM 1\n";
        if (shell) {
            if (!flat) defines += "#define CHASE_FLOOR 1\n";
            else defines += finish ? "#define FINISH_LOD 1\n" : "#define CHASE_LOD 1\n";
        }
        if (flat && !shell) defines += finish ? "#define FINISH_LOD 1\n" : "#define METAL_LOD 1\n";
        if (material == PlayerMaterial::gun) {
            for (const auto &metal : metals) {
                if (camo != metal.camo) continue;
                defines += "#define METAL " + std::to_string(metal.code) + "\n";
                return {defines + shaders->metalVertex, defines + shaders->metal};
            }
        }
        const bool gun = material == PlayerMaterial::gun || material == PlayerMaterial::world_gun;
        const auto vertex = defines + (gun ? shaders->gunVertex : shaders->vertex);
        const auto fragment = defines
                              + (material == PlayerMaterial::ghost ? shaders->ghost
                                 : gun                             ? shaders->gun
                                                                   : shaders->solid);
        return {vertex, fragment};
    }

    PlayerProgram reflect_program(GLuint id) {
        PlayerProgram p;
        p.id = id;
        auto at = [&](const char *name) {
            return gl.GetUniformLocation(p.id, name);
        };
        p.projection = at("projection");
        p.model = at("model");
        p.modelMatrix = at("modelMatrix");
        p.viewMatrix = at("viewMatrix");
        p.cameraPosition = at("cameraPosition");
        p.offset = at("offset");
        p.mirror = at("mirror");
        p.auraPass = at("auraPass");
        p.auraSize = at("auraSize");
        p.glowTime = at("glowTime");
        p.boneMatrices = at("boneMatrices");
        p.palette = at("uPalette");
        p.accent = at("uAccent");
        p.glove = at("uGlove");
        p.finTime = at("uFinTime");
        p.chaseTime = at("uChT");
        p.cast = at("uCast");
        p.gem = at("uGem");
        p.gloveGem = at("uGloveGem");
        p.marks = at("uMtMark[0]");
        p.row = at("uMtRow");
        p.finHalf = at("uFinHalf");
        p.cosTier = at("uCosTier");
        p.playerLook = at("uPlayerLook");
        p.fabric = at("uFabric");
        p.sleeve = at("uSleeve");
        p.headwearScale = at("uHeadwearScale");
        p.headwearOffset = at("uHeadwearOffset");
        p.headwearFaceScale = at("uHeadwearFaceScale");
        p.headwearFaceOffset = at("uHeadwearFaceOffset");
        p.hairColor = at("uHairColor");
        p.propellerAngle = at("uPropellerAngle");
        p.capybara = at("uCapybara");
        p.ponytail = at("uPonytail");
        p.hairHighlight = at("uHairHi");
        p.hairSway = at("uHairSway");
        p.hairFlex = at("uHairFlex");
        p.finEnvOn = at("uFinEnvOn");
        p.cosEnvOn = at("uCosEnvOn");
        p.playerEnvOn = at("uPlayerEnvOn");
        p.finSunDir = at("uFinSunDir");
        p.finSunColor = at("uFinSunColor");
        p.finEnv = at("uFinEnv");
        p.cosEnv = at("uCosEnv");
        p.playerEnv = at("uPlayerEnv");
        p.gunFlash = at("uGunFlash");
        p.gunFlashPos = at("uGunFlashPos");
        p.glowEnabled = at("playerGlowEnabled");
        p.glowColor = at("playerGlowColor");
        p.glowIntensity = at("playerGlowIntensity");
        p.glowOpacity = at("glowOpacity");
        p.glowAxisA = at("glowAxisA");
        p.glowAxisB = at("glowAxisB");
        p.glowNearFade = at("glowNearFade");
        p.glowDistance = at("uGlowDistance");
        p.ghost = at("uGhost");
        p.ghostRim = at("uGhostRim");
        p.opacity = at("uOpacity");
        p.axisA = at("uAxisA");
        p.axisB = at("uAxisB");
        p.nearFade = at("uNearFade");
        p.contour = at("uContour");
        p.hiltA = at("uHiltA");
        p.hiltB = at("uHiltB");
        p.hiltM = at("uHiltM");
        p.camoC = at("uCamoC");
        p.mapLight = at("uMapLight");
        p.garmentPattern = at("uGarmPat");
        p.garmentPatternShape = at("uGarmPatP");
        p.garmentPatternColors = at("uGarmPatC");
        p.depthFogColor = at("uDepthFogColor");
        p.depthFogRange = at("uDepthFogRange");
        p.camoP = at("uCamoP");
        p.camoScale = at("uCamoScale");
        p.camoTp = at("uCamoTp");
        p.back = at("uBack");
        p.backTip = at("uBackTip");
        p.backMid = at("uBackMid");
        p.cape = at("uCape");
        p.backPivot = at("uBackPivot");
        p.backPivot2 = at("uBackPivot2");
        p.backAxis = at("uBackAxis");
        p.capeTones = at("uCapeTones");
        p.robeLeft = at("uRobeL");
        p.robeRight = at("uRobeR");
        p.robe = at("uRobe");
        return p;
    }

    const PlayerProgram &program(
            const Look &look, PlayerMaterial material, bool detail = false, bool flat = false
    ) {
        const auto spec = program_spec(look, material, detail, flat);
        if (const auto found = programs.find(spec.key()); found != programs.end()) return found->second;
        const auto [vertex, fragment] = program_sources(spec);
        const auto id = link_program(gl, vertex.c_str(), fragment.c_str());
        return programs.emplace(spec.key(), reflect_program(id)).first->second;
    }

    struct PendingProgram {
        int key;
        GLuint id = 0, vertex = 0, fragment = 0;
        bool fragment_compiled = false;
    };

    std::optional<PendingProgram> pendingProgram;

    void link_pending_program() {
        auto &pending = *pendingProgram;
        pending.id = gl.CreateProgram();
        gl.AttachShader(pending.id, pending.vertex);
        gl.AttachShader(pending.id, pending.fragment);
        gl.LinkProgram(pending.id);
        gl.DeleteShader(pending.vertex);
        gl.DeleteShader(pending.fragment);
        pending.vertex = pending.fragment = 0;
    }

    void submit_warm_program(const ProgramSpec &spec) {
        const auto [vertex, fragment] = program_sources(spec);
        PendingProgram pending{spec.key()};
        pending.vertex = gl.CreateShader(GL_VERTEX_SHADER);
        pending.fragment = gl.CreateShader(GL_FRAGMENT_SHADER);
        const char *v = vertex.c_str(), *f = fragment.c_str();
        gl.ShaderSource(pending.vertex, 1, &v, nullptr);
        gl.ShaderSource(pending.fragment, 1, &f, nullptr);
        gl.CompileShader(pending.vertex);
        pendingProgram = pending;
        if (gl.MaxShaderCompilerThreadsKHR) {
            gl.CompileShader(pending.fragment);
            pendingProgram->fragment_compiled = true;
            link_pending_program();
        }
    }

    void finish_warm_program() {
        const auto pending = *pendingProgram;
        pendingProgram.reset();
        GLint linked = GL_FALSE;
        gl.GetProgramiv(pending.id, GL_LINK_STATUS, &linked);
        if (!linked) {
            char log[4096]{};
            gl.GetProgramInfoLog(pending.id, sizeof(log), nullptr, log);
            gl.DeleteProgram(pending.id);
            throw std::runtime_error(std::string("Player shader link failed: ") + log);
        }
        programs.emplace(pending.key, reflect_program(pending.id));
    }

    bool warm_program(const Look &look, PlayerMaterial material, bool detail = false) {
        constexpr GLenum completion_status_khr = 0x91B1;
        const auto spec = program_spec(look, material, detail);
        if (programs.contains(spec.key())) return true;
        if (!pendingProgram) {
            submit_warm_program(spec);
            return false;
        }
        if (!pendingProgram->fragment_compiled) {
            gl.CompileShader(pendingProgram->fragment);
            pendingProgram->fragment_compiled = true;
            return false;
        }
        if (!pendingProgram->id) link_pending_program();
        if (gl.MaxShaderCompilerThreadsKHR) {
            GLint complete = GL_FALSE;
            gl.GetProgramiv(pendingProgram->id, completion_status_khr, &complete);
            if (!complete) return false;
        }
        finish_warm_program();
        return false;
    }

    void upload_piece(GLenum target, size_t offset, size_t floats) {
        const auto piece = modelData->mesh(offset);
        gl.BufferData(target, GLsizeiptr(floats * sizeof(float)), piece.data(), GL_STATIC_DRAW);
    }

    void upload_mesh(const std::string &name) {
        auto at = meshes.find(name);
        if (at == meshes.end()) return;
        auto &m = at->second;
        if (m.vao) return;
        gl.GenVertexArrays(1, &m.vao);
        gl.BindVertexArray(m.vao);
        if (!m.vbo) {
            gl.GenBuffers(1, &m.vbo);
            gl.BindBuffer(GL_ARRAY_BUFFER, m.vbo);
            upload_piece(GL_ARRAY_BUFFER, m.offset, m.vertices * vertex_floats);
            gl.GenBuffers(1, &m.glowVbo);
            gl.BindBuffer(GL_ARRAY_BUFFER, m.glowVbo);
            upload_piece(GL_ARRAY_BUFFER, m.glowOffset, m.vertices * 3);
            for (size_t e = 0; e < extra_attributes.size(); ++e) {
                if (m.extraOffsets[e] == no_extra) continue;
                gl.GenBuffers(1, &m.extraVbos[e]);
                gl.BindBuffer(GL_ARRAY_BUFFER, m.extraVbos[e]);
                upload_piece(GL_ARRAY_BUFFER, m.extraOffsets[e], m.vertices * 4);
            }
            if (m.indices) {
                gl.GenBuffers(1, &m.ebo);
                gl.BindBuffer(GL_ELEMENT_ARRAY_BUFFER, m.ebo);
                upload_piece(GL_ELEMENT_ARRAY_BUFFER, m.indexOffset, m.indices);
            }
        }
        {
            gl.BindBuffer(GL_ARRAY_BUFFER, m.vbo);
            // position, normal, partColor, skinIndex, skinWeight, accent, finishUV, then headwear at location 8
            // (location 7 is the glow's smooth normal, in its own buffer).
            constexpr std::array<GLuint, 9> location = {0, 1, 2, 3, 4, 5, 6, 8, 9};
            constexpr std::array<int, 9> size = {3, 3, 3, 4, 4, 1, 4, 1, 3}, offset = {0, 3, 6, 9, 13, 17, 18, 22, 23};
            for (size_t a = 0; a < location.size(); a++) {
                gl.EnableVertexAttribArray(location[a]);
                gl.VertexAttribPointer(
                        location[a],
                        size[a],
                        GL_FLOAT,
                        GL_FALSE,
                        vertex_floats * sizeof(float),
                        reinterpret_cast<void *>(size_t(offset[a]) * 4)
                );
            }
            gl.BindBuffer(GL_ARRAY_BUFFER, m.glowVbo);
            gl.EnableVertexAttribArray(7);
            gl.VertexAttribPointer(7, 3, GL_FLOAT, GL_FALSE, 3 * sizeof(float), nullptr);
            for (size_t e = 0; e < extra_attributes.size(); ++e) {
                if (!m.extraVbos[e]) continue;
                gl.BindBuffer(GL_ARRAY_BUFFER, m.extraVbos[e]);
                gl.EnableVertexAttribArray(extra_locations[e]);
                gl.VertexAttribPointer(extra_locations[e], 4, GL_FLOAT, GL_FALSE, 4 * sizeof(float), nullptr);
            }
            if (m.indices) gl.BindBuffer(GL_ELEMENT_ARRAY_BUFFER, m.ebo);
        }
    }

    void draw_lines(
            std::span<const std::string> parts, const design::WireLook &wire, const Matrix &projection,
            const Matrix &model, float mirror = 1
    ) {
        if (!wire.any() || !wireProgram) return;
        bool bound = false;
        for (const auto &name : parts) {
            const auto at = meshes.find(name);
            if (at == meshes.end() || !at->second.lines || !at->second.lines->visible(wire)) continue;
            if (!bound) wireProgram->bind(projection, model, mirror);
            bound = true;
            at->second.lines->draw(wire);
        }
    }

    void mesh(const std::string &name, int instances = 1, const design::WireLook &wire = {}) {
        upload_mesh(name);
        const auto at = meshes.find(name);
        if (at == meshes.end()) return;
        const auto &m = at->second;
        size_t first = 0;
        if (m.lines && m.lines->visible(wire)) {
            first = m.lines->cut;
            if (first == m.indices || m.lines->both(wire)) return;
        }
        const auto *start = reinterpret_cast<void *>(first * sizeof(uint32_t));
        gl.BindVertexArray(m.vao);
        // A disabled array reads the current value, which defaults to (0, 0, 0, 1): a w of 1 would recolour the body as
        // the Cape's outside.
        for (size_t e = 0; e < extra_attributes.size(); ++e)
            if (!m.extraVbos[e]) gl.VertexAttrib4f(extra_locations[e], 0, 0, 0, 0);
        if (instances > 1) {
            if (m.indices)
                gl.DrawElementsInstanced(GL_TRIANGLES, GLsizei(m.indices - first), GL_UNSIGNED_INT, start, instances);
            else
                gl.DrawArraysInstanced(GL_TRIANGLES, 0, m.vertices, instances);
        } else if (m.indices)
            gl.DrawElements(GL_TRIANGLES, GLsizei(m.indices - first), GL_UNSIGNED_INT, start);
        else
            gl.DrawArrays(GL_TRIANGLES, 0, m.vertices);
    }

    void draw_glow(
            std::span<const std::string> parts, const PlayerProgram &program, bool aura, float scale,
            const design::WireLook &wire
    ) {
        gl.Uniform1f(program.auraSize, scale);
        gl.Enable(GL_BLEND);
        gl.BlendFunc(GL_SRC_ALPHA, GL_ONE);
        gl.DepthMask(GL_FALSE);
        gl.Enable(GL_CULL_FACE);
        gl.CullFace(GL_FRONT);
        gl.Uniform1f(program.auraPass, 1);
        for (const auto &part : parts) {
            mesh(part, 1, wire);
        }
        if (aura && !parts.empty()) {
            gl.Uniform1f(program.auraPass, 2);
            mesh(parts.front(), native_render::glow_halo_layers, wire);
        }
        gl.CullFace(GL_BACK);
        gl.Disable(GL_CULL_FACE);
        gl.Uniform1f(program.auraPass, 0);
        gl.Disable(GL_BLEND);
        gl.DepthMask(GL_TRUE);
    }

    void sample(const Entry &entry, const Clip &c, double t, bool loop, double spinDegrees = 0) {
        if (loop && c.duration > 0) t = std::fmod(std::max(0., t), c.duration);
        const double frame =
                c.duration > 0 ? std::clamp(t / c.duration * double(c.frames - 1), 0., double(c.frames - 1)) : 0;
        const size_t a = size_t(frame), b = std::min(a + 1, c.frames - 1);
        const float f = float(frame - a);
        pose.resize(entry.bones * 12);
        const float *frames = modelData->poses(c.offset);
        for (size_t i = 0; i < pose.size(); i++) {
            const float x = frames[a * pose.size() + i], y = frames[b * pose.size() + i];
            pose[i] = x + (y - x) * f;
        }
        native_render::turn_spinner(pose, spinner, spinDegrees);
    }

    void load_gun_holds(const nlohmann::json &metadata, size_t cs_bones) {
        if (!metadata.contains("gunHolds") || !metadata.contains("fists")) return;
        for (const auto &[id, raw] : metadata["gunHolds"].items())
            gunHolds.emplace(id, native_gun::parse_hold(raw));
        gunRig = native_gun::Rig{
                actorNames,
                actorParents,
                actorBind,
                std::min(cs_bones, actorNames.size()),
                native_gun::parse_fists(metadata["fists"])
        };
    }

    // A small per-actor random stream for the shot kick's jitter (the website uses Math.random).
    static double hold_noise(ActorHold &state) {
        state.noise ^= state.noise << 13;
        state.noise ^= state.noise >> 17;
        state.noise ^= state.noise << 5;
        return double(state.noise) / 4294967296.0;
    }

    // A shot's kick and a reload's gesture. A clip that rises is a tube gun's next shell, or a magazine just finished.
    static void
    play_gun_pulses(const native_render::ActorPulses &pulses, ActorHold &state, const native_gun::GunHoldData &gun) {
        auto &hold = *state.hold;
        if (pulses.shot) hold.shot(hold_noise(state), hold_noise(state));
        if (pulses.reload) {
            const bool shell = gun.shell_seconds.has_value();
            hold.reload(shell ? *gun.shell_seconds : gun.reload_seconds.value_or(2), shell);
        }
        const auto &own = pulses.own_reload;
        if (own && (!own->shell || gun.shell_seconds)) hold.reload(own->seconds, own->shell, own->empty);
    }

    // Appends the gun mesh's two bones to `pose`: the hold's when the actor has a gun, else the right hand's.
    void gun_layer(
            const native_render::Actor &actor,
            const native_render::ActorPulses &pulses,
            double dt,
            float feetYaw,
            const native_actor_anim::Acting *acting
    ) {
        const auto &gun = weapons[std::min(size_t(actor.frame.weapon), weapons.size() - 1)];
        const auto data = actor.frame.weapon >= 2 ? gunHolds.find(gun) : gunHolds.end();
        const size_t bones = pose.size() / 12;
        auto &state = actorHolds[actor.id];
        if (!gunRig || data == gunHolds.end() || bones != actorNames.size()) {
            const int hand = gunRig ? actor_bone("ValveBiped.Bip01_R_Hand") : -1;
            for (int copy = 0; copy < 2; ++copy)
                for (size_t i = 0; i < 12; ++i)
                    pose.push_back(hand >= 0 && size_t(hand) < bones ? pose[size_t(hand) * 12 + i] : float(i % 5 == 0));
            if (state.hold) state.hold->set_gun(nullptr, false);
            state.muzzle.reset();
            return;
        }
        const bool seen = state.hold != nullptr;
        if (!state.hold) state.hold = std::make_unique<native_gun::GunHold>(*gunRig);
        auto &hold = *state.hold;
        hold.set_gun(&data->second, seen && !pulses.snapped);
        play_gun_pulses(pulses, state, data->second);
        hold.silenced = actor.silenced && data->second.silencer_tip.has_value();
        native_gun::HoldInput input;
        input.yaw = actor.frame.yaw - feetYaw;
        input.pitch = actor.frame.pitch;
        input.dt = dt;
        input.snap = pulses.snapped;
        input.still = cosmeticsTier == 0;
        input.grounded = actor.frame.flags & 2;
        input.vertical_speed = actor.frame.velocity[2];
        const bool arms_free = acting
                               && (acting->gesture.arms[0].turn || acting->gesture.arms[0].reach
                                   || acting->gesture.arms[1].turn || acting->gesture.arms[1].reach);
        hold.apply(pose, input, arms_free);
        pose.insert(pose.end(), hold.skin.begin(), hold.skin.end());
        // Where the drawn gun's muzzle is: the feet yaw and the bank, as draw_posed_actor places the model.
        BhTransform t{};
        const auto origin = actor_origin(actor);
        std::copy(origin.begin(), origin.end(), t.origin);
        t.angles[1] = feetYaw;
        t.angles[2] = float(actor_bank(actor.id));
        const auto &m = hold.muzzle;
        state.muzzle = native::transform_point(actor_model(t), {float(m[0]), float(m[1]), float(m[2])});
    }

    // The bunny's model matrix: its feet yaw, and the bank into turns rolling the body about its hips.
    static native::Matrix actor_model(const BhTransform &t) {
        return native::model_matrix_about(t, float(native_actor_anim::bank_hip_units));
    }

    void actor_actions(
            const native_render::Actor &actor,
            const native_render::ActorPulses &pulses,
            const Look &look,
            double seconds,
            float feetYaw,
            const native_actor_anim::Acting *acting
    ) {
        auto &state = actorActions[actor.id];
        if (pulses.snapped || seconds < state.last || state.knife != look.knife || state.weapon != actor.frame.weapon)
            state = {};
        const bool fresh = state.last < 0;
        const double dt = state.last < 0 ? 0 : std::clamp(seconds - state.last, 0., .1);
        state.last = seconds;
        state.knife = look.knife;
        state.weapon = actor.frame.weapon;
        if (pulses.swing) state.gesture.cancel();
        if (actor.frame.weapon == 1 && tpInspects.contains(look.knife)) {
            const auto &spec = tpInspects[look.knife];
            if (actor.id == "menu-preview")
                for (unsigned n = 0; n < std::min(actor.inspect, 4u); n++)
                    state.gesture.press(spec["clips"]);
            else
                state.gesture.remote(actor.inspect, spec["clips"]);
            state.gesture.update(dt, actor.inspectHeld, spec);
            native_tp::apply(state.gesture, spec, actorNames, actorParents, actorBind, pose);
            if (const auto part = tpParts.find(look.knife); part != tpParts.end())
                part->second.apply(state.gesture, spec, native_render::whirl_idle_degrees(spinner, seconds), pose);
        } else
            state.gesture.reset();
        native_render::advance_accessory(
                state.accessory,
                seconds,
                std::hypot(actor.frame.velocity[0], actor.frame.velocity[1]),
                bool(actor.frame.flags & 2),
                pulses.snapped
        );
        native_render::advance_ponytail(
                state.ponytail, actor.frame.velocity, actor.frame.yaw, dt, pulses.snapped || dt <= 0, look.hairLength
        );
        if (look.sprungHair)
            native_render::advance_hair(state.hair, actor.frame.velocity, actor.frame.yaw, dt, pulses.snapped);
        // (Drawn again in the same frame, for a reflection or a shadow, it holds: dt is 0.)
        advance_back(state.back, actor, look.back, dt, pulses.snapped || fresh, feetYaw);
        hop_update(actor, look, seconds, pulses.snapped);
        gun_layer(actor, pulses, dt, feetYaw, acting);
        worn_layer(state.worn, actor, look, seconds, dt, pulses.snapped || fresh, feetYaw);
        bones->upload(pose.data(), pose.size());
        if (actorActions.size() > 256) {
            for (auto &[id, hop] : actorHops)
                release_hop(hop);
            actorHops.clear();
            actorActions.clear();
            actorAnimationStates.clear();
            actorHolds.clear();
        }
    }

    static bool own_hops_id(const std::string &id) {
        return id == native_render::own_actor_id || id == "menu-preview" || id == "asset-preview";
    }

    static bool own_hops(const native_render::Actor &actor) { return own_hops_id(actor.id); }

    native_hop::Rgb hop_color(const std::array<float, 3> &srgb) const {
        return {native_render::srgb_linear(srgb[0]),
                native_render::srgb_linear(srgb[1]),
                native_render::srgb_linear(srgb[2])};
    }

    // hop-layer.ts HopEmitter.update: a burst at the takeoff when this player hops, while hop effects show for them.
    void hop_update(const native_render::Actor &actor, const Look &look, double seconds, bool snapped) {
        auto found = actorHops.find(actor.id);
        if (snapped && found != actorHops.end()) release_hop(found->second);
        if (!look.hop || !hopRecipes || hopLayerFailed || (!own_hops(actor) && !showOtherHops)) return;
        auto &hop = actorHops[actor.id];
        if (hopLayer && hop.slot >= 0) hopLayer->set_clock(hop.slot, seconds);
        native_hop::Pose pose;
        const auto &frame = actor.frame;
        for (size_t k = 0; k < 3; ++k) {
            pose.position[k] = frame.position[k];
            pose.velocity[k] = frame.velocity[k];
        }
        pose.grounded = frame.flags & 2;
        const auto probe = [this](double x, double y, double z) {
            return ground_below(x, y, z);
        };
        double back = 0;
        const auto place = hop.emitter.takeoff(*hopRecipes, *look.hop, pose, seconds, actor.jumped, probe, back);
        if (!place || !claim_hop(hop)) return;
        hopLayer->set_clock(hop.slot, seconds);
        const auto colors = own_hops(actor) ? previewTrail : cosmetic_colors(look.hopTrail);
        native_hop::Spawn spawn;
        spawn.x = place->x;
        spawn.y = place->z;
        spawn.z = -place->y;
        spawn.vx = frame.velocity[0];
        spawn.vz = -frame.velocity[1];
        spawn.t = seconds - back;
        spawn.slot = hop.slot;
        spawn.quality = cosmeticsTier == 0 ? .5 : 1;
        spawn.motion = motionScale < 1 ? native_hop::reduced_motion : 1;
        spawn.tint = hop_color(colors[0]);
        spawn.tint2 = hop_color(colors[1]);
        spawn.alpha =
                ghost_source_of(actor) == native_render::GhostSource::none ? 1 : std::clamp(actor.opacity, 0.f, 1.f);
        spawn.reach = place->reach;
        if (place->reach) spawn.slope = std::array<double, 2>{float(place->slope[0]), float(place->slope[1])};
        if (hopLayer->burst(*look.hop, spawn)) hop.emitter.last_burst = seconds;
    }

    bool claim_hop(ActorHop &hop) {
        if (!hopLayer && !make_hop_layer()) return false;
        if (hop.slot >= 0) return true;
        const auto slot = hopLayer->claim();
        if (!slot) return false;
        hop.slot = *slot;
        return true;
    }

    // Otherwise the layer is made on the first hop effect, often another player's in a server. A driver that rejects
    // its shader turns hop effects off for the session instead of closing the game.
    bool make_hop_layer() {
        try {
            hopLayer = std::make_unique<native_hop::Layer>(gl, *hopRecipes, hopAssetRoot);
            return true;
        } catch (const std::exception &error) {
            std::cerr << "Bunnyhop native: hop effects off, " << error.what() << '\n';
            hopLayerFailed = true;
            return false;
        }
    }

    void release_hop(ActorHop &hop) {
        if (hopLayer && hop.slot >= 0) hopLayer->release(hop.slot);
        hop.slot = -1;
        hop.emitter.reset();
    }

    // Seconds the ground under a long cape takes to come back on a landing, and to fall away in the air (model.ts).
    static constexpr double cape_ground_seconds = .05, cape_air_seconds = .12;
    static constexpr float cape_air_drop_units = 40;

    void advance_back(
            BackState &state,
            const native_render::Actor &actor,
            const native_back::Worn &worn,
            double dt,
            bool snap,
            float feetYaw
    ) {
        if (worn.kind == native_back::Kind::none) return;
        if (state.mesh != worn.mesh) {
            state = {};
            state.mesh = worn.mesh;
            snap = true;
        }
        const auto &v = actor.frame.velocity;
        const double speed = std::hypot(v[0], v[1]);
        native_back::Step step;
        step.kind = worn.kind;
        step.velocity = {v[0], v[1], v[2]};
        step.yaw_degrees = actor.frame.yaw;
        step.dt = dt;
        step.jumped = actor.jumped;
        step.snap = snap;
        step.still = cosmeticsTier == 0;
        step.cape_length = worn.cape_length_scale();
        step.tied = worn.options.robe_tied;
        native_back::advance(state.motion, step);
        state.uniforms = native_back::uniforms(state.motion, worn.kind, speed, step.cape_length);
        if (worn.kind == native_back::Kind::medal && holds_gun(actor)) native_back::hold_medal_flat(state.uniforms);
        state.cape = worn.cape;
        if (worn.cape[0] > .5f) {
            const bool grounded = actor.frame.flags & 2;
            const float ground = worn.cape[2], want = grounded ? ground : ground - cape_air_drop_units;
            const double seconds = grounded ? cape_ground_seconds : cape_air_seconds;
            state.cape[2] = snap ? want : state.cape[2] + (want - state.cape[2]) * float(1 - std::exp(-dt / seconds));
        }
        if (worn.kind == native_back::Kind::robe) advance_sleeves(state, actor, dt, snap, feetYaw);
    }

    // The sleeves swing from where the forearms are now (model.ts sleeveLayer), after the pose is final.
    void advance_sleeves(BackState &state, const native_render::Actor &actor, double dt, bool snap, float feetYaw) {
        const auto &anchor = metadata.at("backs").at("sleeveAnchor");
        const std::array<int, 2> bones = {actor_bone("L_Forearm"), actor_bone("R_Forearm")};
        std::array<double, 6> anchors{};
        for (size_t side = 0; side < 2; ++side) {
            if (bones[side] < 0 || size_t(bones[side] + 1) * 12 > pose.size()) return;
            const float *skin = pose.data() + size_t(bones[side]) * 12;
            const double x = side ? -anchor[0].get<double>() : anchor[0].get<double>();
            const double y = anchor[1].get<double>(), z = anchor[2].get<double>();
            for (size_t k = 0; k < 3; ++k)
                anchors[side * 3 + k] = skin[k * 4] * x + skin[k * 4 + 1] * y + skin[k * 4 + 2] * z + skin[k * 4 + 3];
        }
        const auto &v = actor.frame.velocity;
        native_back::advance_sleeves(state.sleeves, anchors, {v[0], v[1], v[2]}, feetYaw, dt, snap, cosmeticsTier == 0);
        state.robe_left = native_back::sleeve_uniform(state.sleeves, 0);
        state.robe_right = native_back::sleeve_uniform(state.sleeves, 1);
    }

    // Appends the worn item's hanging bones to `pose`, after the pose is final: the body's bones, the gun's two, then
    // theirs.
    void worn_layer(
            WornState &state,
            const native_render::Actor &actor,
            const Look &look,
            double seconds,
            double dt,
            bool snap,
            float feetYaw
    ) {
        if (state.item != look.wornItem) {
            state.item = look.wornItem;
            state.motion.reset();
        }
        const size_t rig_floats = actorNames.size() * native_worn::floats_per_bone;
        if (!state.item || pose.size() != wornCatalog.first_bone * native_worn::floats_per_bone) return;
        const auto &v = actor.frame.velocity;
        native_worn::MotionInput input;
        input.dt = dt;
        input.snap = snap;
        input.still = cosmeticsTier == 0;
        input.grounded = actor.frame.flags & 2;
        input.yaw = feetYaw;
        input.velocity = {v[0], v[1], v[2]};
        input.seconds = seconds;
        input.motion = motionScale;
        state.motion.update(state.item->bones, std::span<const float>(pose).first(rig_floats), input);
        const auto &skin = state.motion.skin;
        pose.insert(
                pose.end(), skin.begin(), skin.begin() + long(state.item->bones.size() * native_worn::floats_per_bone)
        );
    }

    void back_motion_uniforms(const PlayerProgram &p, const BackState *state) {
        static const BackState rest;
        const auto &shown = state ? *state : rest;
        gl.Uniform4fv(p.back, 1, shown.uniforms.back.data());
        gl.Uniform4fv(p.backTip, 1, shown.uniforms.tip.data());
        gl.Uniform4fv(p.backMid, 1, shown.uniforms.mid.data());
        gl.Uniform4fv(p.cape, 1, shown.cape.data());
        gl.Uniform4fv(p.robeLeft, 1, shown.robe_left.data());
        gl.Uniform4fv(p.robeRight, 1, shown.robe_right.data());
    }

    void back_look_uniforms(const PlayerProgram &p, const native_back::Worn &back) {
        gl.Uniform3fv(p.backPivot, 1, back.pivot.data());
        gl.Uniform3fv(p.backPivot2, 1, back.pivot2.data());
        gl.Uniform3fv(p.backAxis, 1, back.axis.data());
        gl.Uniform3fv(p.capeTones, 4, back.tones.data());
        gl.Uniform4fv(p.robe, 1, back.robe.data());
    }

    static void linearColor(uint32_t hex, float *out) {
        for (int k = 0; k < 3; k++) {
            float c = float((hex >> (16 - k * 8)) & 255) / 255;
            out[k] = c <= .04045f ? c / 12.92f : std::pow((c + .055f) / 1.055f, 2.4f);
        }
    }

    void orient_weapon(Matrix &vp, Matrix &model) const {
        BhTransform turn{};
        turn.angles[0] = viewPitch;
        turn.angles[1] = viewYaw;
        auto rotation = native::model_matrix(turn);
        model = native::multiply(rotation, model);
        std::swap(rotation[1], rotation[4]);
        std::swap(rotation[2], rotation[8]);
        std::swap(rotation[6], rotation[9]);
        vp = native::multiply(vp, rotation);
    }

    struct BindOptions {
        PlayerMaterial material = PlayerMaterial::solid;
        bool detail = false;
        float opacity = 1, mirror = 1;
        std::array<float, 3> offset{};
        const native_render::Glow *glow = nullptr;
        const std::string *surface = nullptr;
        bool flatGem = false;
        GLuint poseTexture = 0;
    };

    // Uniforms every player program reads, the same for each draw of a frame.
    void bind_shared(const PlayerProgram &p, double seconds) {
        constexpr float sun_direction[3] = {.4196f, .7792f, .4596f}, sun_color[3] = {1, .96f, .9f};
        gl.Uniform1i(p.boneMatrices, 0);
        gl.Uniform1f(p.auraPass, 0);
        gl.Uniform1f(p.auraSize, 1);
        gl.Uniform1f(p.glowTime, float(seconds));
        if (p.chaseTime >= 0) gl.Uniform1f(p.chaseTime, designClock.value(seconds));
        gl.Uniform1f(p.finTime, float(std::fmod(seconds, 3600.)));
        gl.Uniform1f(p.cosTier, float(cosmeticsTier));
        gl.Uniform1f(p.playerLook, float(playerLookTier));
        // The scene reflections of the Enhanced and Cinematic looks have no native equivalent: metals keep the studio.
        gl.Uniform1f(p.finEnvOn, 0);
        gl.Uniform1f(p.cosEnvOn, 0);
        gl.Uniform1f(p.playerEnvOn, 0);
        gl.Uniform3fv(p.finSunDir, 1, sun_direction);
        gl.Uniform3fv(p.finSunColor, 1, sun_color);
        gl.Uniform1i(p.finEnv, reflection_unit);
        gl.Uniform1i(p.cosEnv, reflection_unit);
        gl.Uniform1i(p.playerEnv, reflection_unit);
        const float noFlash[4] = {1, .72f, .4f, 0}, origin[3] = {};
        gl.Uniform4fv(p.gunFlash, 1, noFlash);
        gl.Uniform3fv(p.gunFlashPos, 1, origin);
        gl.Uniform1f(p.glowDistance, 1);
        gl.Uniform2f(p.glowNearFade, 0, 0);
        gl.Uniform2f(p.nearFade, 0, 0);
        // The distance contour is for world bunnies only; the first-person hands share the solid program.
        gl.Uniform1f(p.contour, 0);
        // Previews and the Loadout show the plain model; world draws set the map's (world_light_uniforms).
        gl.Uniform3f(p.mapLight, 0, 0, 0);
        gl.Uniform3f(p.depthFogRange, 0, 1, 0);
    }

    // The map's fog and light on a model drawn in the world, while the renderer has set them for this frame. `lit`:
    // ghost-style models keep their own look and only take the fog.
    void world_light_uniforms(
            const PlayerProgram &p, const std::string &key, const float at[3], double seconds, float exposure, bool lit
    ) {
        if (!worldLook.active) return;
        gl.Uniform3fv(p.depthFogColor, 1, worldLook.fog_color.data());
        gl.Uniform3fv(p.depthFogRange, 1, worldLook.fog_range.data());
        if (!lit) return;
        const auto light = modelLight.light(groundCore, key, at, seconds, exposure);
        gl.Uniform3fv(p.mapLight, 1, light.data());
    }

    // The hoodie's sleeves in first person (outfit.ts): 1 Bun-E's shell, 2 the Relay's knit on the cuffs.
    static float sleeve_kind(const Look &look) {
        if (look.bodyLook == "bune") return 1;
        return look.worn == "wear-relay" ? 2 : 0;
    }

    void bind_look(const PlayerProgram &p, const Look &look, bool first_person) {
        // A print fits the sleeve: the first-person one is narrower than the bunny's own (outfit.ts).
        constexpr float narrow_sleeve = 1.7f / 2.9f;
        auto pattern = look.patternKind;
        if (first_person && pattern[0] > 0) pattern[1] *= narrow_sleeve;
        gl.Uniform1f(p.fabric, look.bodyLook == "plush" ? 1.f : 0.f);
        gl.Uniform1f(p.sleeve, first_person ? sleeve_kind(look) : 0);
        // The website spreads the pattern over a broad blade in the hand only.
        gl.Uniform2f(p.finHalf, first_person ? look.finishHalf[0] : 0, first_person ? look.finishHalf[1] : 0);
        gl.Uniform3fv(p.palette, 8, look.palette.data());
        gl.Uniform3fv(p.accent, 1, look.accent.data());
        gl.Uniform3fv(p.glove, 5, look.gloveColors.data());
        gl.Uniform4fv(p.garmentPattern, 1, pattern.data());
        gl.Uniform4fv(p.garmentPatternShape, 1, look.patternShape.data());
        gl.Uniform3fv(p.garmentPatternColors, 2, look.patternColors.data());
        gl.Uniform3fv(p.hiltA, 3, look.hiltA.data());
        gl.Uniform3fv(p.hiltB, 3, look.hiltB.data());
        gl.Uniform3fv(p.hiltM, 1, look.hiltM.data());
        gl.Uniform3fv(p.camoC, 4, look.camoColors.data());
        gl.Uniform4fv(p.camoP, 1, look.camoParams.data());
        gl.Uniform1f(p.camoScale, look.camoScale);
        gl.Uniform3fv(p.camoTp, 3, look.camoTpColors.data());
        gl.Uniform3fv(p.hairColor, 1, look.hairColor.data());
        gl.Uniform3fv(p.headwearScale, 1, look.fit.scale.data());
        gl.Uniform3fv(p.headwearOffset, 1, look.fit.offset.data());
        gl.Uniform3fv(p.headwearFaceScale, 1, look.fit.faceScale.data());
        gl.Uniform3fv(p.headwearFaceOffset, 1, look.fit.faceOffset.data());
        const float ponytail[4] = {0, 0, look.hairLength, look.back.ponytail_rest};
        gl.Uniform4fv(p.ponytail, 1, ponytail);
        gl.Uniform4fv(p.hairHighlight, 1, look.hairHighlight.data());
        const float sway[4] = {0, 0, 0, look.sprungLength}, flex[4] = {0, 0, 0, look.hairRests};
        gl.Uniform4fv(p.hairSway, 1, sway);
        gl.Uniform4fv(p.hairFlex, 1, flex);
        back_look_uniforms(p, look.back);
        back_motion_uniforms(p, nullptr);
    }

    void bind_glow(const PlayerProgram &p, const native_render::Glow *glow, float opacity) {
        gl.Uniform1i(p.glowEnabled, showGlow && glow && glow->enabled);
        gl.Uniform1f(p.glowOpacity, opacity);
        if (!glow) return;
        float rgb[3];
        for (int k = 0; k < 3; k++)
            rgb[k] = native_render::srgb_linear(glow->color[k]);
        gl.Uniform3fv(p.glowColor, 1, rgb);
        gl.Uniform1f(p.glowIntensity, glow->intensity);
    }

    const PlayerProgram &
    bind(const Look &look,
         const native::Matrix &projection,
         const native::Matrix &model,
         const float eye[3],
         double seconds,
         const BindOptions &options) {
        gl.ActiveTexture(GL_TEXTURE0 + reflection_unit);
        gl.BindTexture(GL_TEXTURE_CUBE_MAP, reflectionCube);
        gl.ActiveTexture(GL_TEXTURE0);
        gl.BindTexture(GL_TEXTURE_2D, options.poseTexture ? options.poseTexture : bones->current());
        const auto &p = program(look, options.material, options.detail, flatDesigns || options.flatGem);
        gl.UseProgram(p.id);
        // The website's viewmodel inherits the camera rotation. Keep native projection in eye
        // space while supplying the same world axes for highlights and sleeve lighting.
        auto shadingProjection = projection, shadingModel = model;
        if (options.detail && worldLook.active && !previewing && designed(look))
            orient_weapon(shadingProjection, shadingModel);
        const auto webModel = native_render::web_model(shadingModel);
        const auto webView = native_render::web_view(shadingProjection);
        const auto camera = native_render::to_web_space(eye);
        gl.UniformMatrix4fv(p.projection, 1, GL_FALSE, projection.data());
        gl.UniformMatrix4fv(p.model, 1, GL_FALSE, model.data());
        gl.UniformMatrix4fv(p.modelMatrix, 1, GL_FALSE, webModel.data());
        gl.UniformMatrix4fv(p.viewMatrix, 1, GL_FALSE, webView.data());
        gl.Uniform3fv(p.cameraPosition, 1, camera.data());
        gl.Uniform3fv(p.offset, 1, options.offset.data());
        gl.Uniform1f(p.mirror, options.mirror);
        gl.Uniform1f(p.opacity, options.opacity);
        bind_shared(p, seconds);
        bind_look(p, look, options.detail);
        if (p.gloveGem >= 0) gl.Uniform1f(p.gloveGem, look.gemHands ? 1.f : 0.f);
        if (p.gem >= 0) {
            const bool bunny = !options.detail;
            gl.Uniform3f(p.gem, bunny && look.finish == diamondFinish, bunny && look.gemHands,
                         bunny && look.camoKind == diamondCamo);
        }
        if (p.cast >= 0) gl.Uniform4fv(p.cast, 1, look.cast.data());
        if (options.surface && (p.marks >= 0 || p.row >= 0)) {
            const auto &surface = meshes.at(*options.surface);
            gl.Uniform4fv(p.marks, 2, surface.marks.data());
            gl.Uniform3fv(p.row, 1, surface.row.data());
        }
        bind_glow(p, options.glow, options.opacity);
        return p;
    }

public:
    enum class GraphicsMode { full, map, actor_only };

    explicit NativeViewmodel(
            Gl &g,
            const std::filesystem::path &assetRoot = BUNNYHOP_NATIVE_ASSET_ROOT,
            bool cpu_only = false,
            GraphicsMode mode = GraphicsMode::full
    )
        : gl(g)
        , modelData(native_vm::ModelData::load(assetRoot))
        , metadata(modelData->metadata)
        , dust(metadata.at("designs").at("diamond").at("dust")) {
        const auto &designs = metadata.at("designs");
        designClock = {designs.at("still").get<double>(), designs.at("period").get<double>()};
        rgbCamo = designs.at("rgb").at("camo");
        rgbFinish = designs.at("rgb").at("finish");
        cubesCamo = designs.at("relief").at("camo");
        cubesFinish = designs.at("relief").at("finish");
        dustTrailId = designs.at("diamond").at("dust").at("id");
        chainAway = designs.at("diamond").at("away");
        diamondCamo = designs.at("diamond").at("camo");
        diamondFinish = designs.at("diamond").at("finish");
        stoneRates = designs.at("diamond").at("motion").get<std::array<float, 11>>();
        wireCamo = designs.at("wire").at("camo");
        wireFinish = designs.at("wire").at("finish");
        for (const auto &item : designs.at("metals")) {
            Metal metal{item.at("camo"), item.at("finish"), item.at("code"), ":" + item.at("id").get<std::string>()};
            linearColor(item.at("color"), metal.color.data());
            metal.color[3] = 1;
            metals.push_back(std::move(metal));
        }
        hopAssetRoot = assetRoot;
        if (std::filesystem::exists(assetRoot / "hop-fx.json"))
            hopRecipes = native_hop::Recipes::load(assetRoot / "hop-fx.json");
        if (std::filesystem::exists(assetRoot / "actor-animations.json"))
            actorAnimationData = std::make_shared<native_actor_anim::Data>(assetRoot.string());
        {
            std::ifstream tracks(assetRoot / "tp-inspects.json");
            if (!tracks) throw std::runtime_error("Native inspect tracks absent; run native asset compiler");
            nlohmann::json raw;
            tracks >> raw;
            if (raw.at("version") != 1) throw std::runtime_error("Invalid inspect tracks");
            tpInspects = raw.at("knives");
        }
        weapons = metadata.at("weapons").get<std::vector<std::string>>();
        wornCatalog.load(metadata.at("worn"));
        spinner = native_render::parse_knife_spinner(metadata);
        if (metadata.contains("actorRig")) {
            const auto &rig = metadata["actorRig"];
            actorNames = rig["names"].get<std::vector<std::string>>();
            actorParents = rig["parent"].get<std::vector<int>>();
            actorBind = rig["bind"].get<std::vector<float>>();
            if (actorParents.size() != actorNames.size() || actorBind.size() != actorNames.size() * 12)
                throw std::runtime_error("Invalid actor rig metadata");
            for (size_t i = 0; i < actorParents.size(); i++)
                if (actorParents[i] >= int(i)) throw std::runtime_error("Invalid actor rig hierarchy");
            load_gun_holds(metadata, rig.value("csBones", actorNames.size()));
        }
        for (const auto &[knife, spec] : tpInspects.items())
            tpParts.emplace(knife, native_tp::PartPose(spec, actorNames, actorBind));
        for (const auto &[name, raw] : metadata.at("meshes").items()) {
            Mesh m;
            m.vertices = raw.at("vertices");
            m.offset = size_t(raw.at("offset")) / 4;
            m.glowOffset = raw.at("glowOffset").get<size_t>() / 4;
            m.indices = raw.value("indices", size_t(0));
            m.indexOffset = raw.value("indexOffset", size_t(0)) / 4;
            if (raw.contains("extras"))
                for (size_t e = 0; e < extra_attributes.size(); ++e)
                    if (raw["extras"].contains(extra_attributes[e])) {
                        m.extraOffsets[e] = raw["extras"][extra_attributes[e]].get<size_t>() / 4;
                        if (!modelData->holds(m.extraOffsets[e], m.vertices * 4))
                            throw std::runtime_error("Invalid native mesh range");
                    }
            if (!m.vertices || m.vertices > 4000000 || !modelData->holds(m.glowOffset, m.vertices * 3)
                || !modelData->holds(m.offset, m.vertices * vertex_floats)
                || (m.indices && !modelData->holds(m.indexOffset, m.indices)))
                throw std::runtime_error("Invalid native mesh range");
            if (raw.contains("metal")) {
                m.marks = raw.at("metal").at("marks").get<std::array<float, 8>>();
                m.row = raw.at("metal").at("row").get<std::array<float, 3>>();
            }
            if (raw.contains("wire")) {
                m.lines = std::make_unique<design::Lines>(gl, *modelData, name, raw.at("wire"));
                if (m.lines->cut > m.indices) throw std::runtime_error("Invalid wireframe mesh cut");
            }
            meshes.emplace(name, std::move(m));
        }
        for (const auto &[name, raw] : metadata.at("entries").items()) {
            Entry e;
            e.bones = raw.at("bones");
            e.meshes = raw.at("meshes").get<std::vector<std::string>>();
            if (!e.bones || e.bones > 256) throw std::runtime_error("Invalid native rig");
            for (const auto &c : raw.at("clips")) {
                Clip t{c.at("name"), c.at("duration"), c.at("frames"), size_t(c.at("offset")) / 4};
                if (!t.frames || t.frames > 1024 || !std::isfinite(t.duration) || t.duration < 0
                    || !modelData->holds(t.offset, t.frames * e.bones * 12))
                    throw std::runtime_error("Invalid native pose range");
                const auto joints = c.value("jointBones", std::vector<int>{});
                if (joints.size() > t.joint_bones.size()) throw std::runtime_error("Invalid knife joint count");
                t.joint_count = joints.size();
                std::copy(joints.begin(), joints.end(), t.joint_bones.begin());
                t.angle_offset = c.value("angleOffset", size_t(0)) / 4;
                if (t.joint_count && !modelData->holds(t.angle_offset, t.frames * t.joint_count))
                    throw std::runtime_error("Invalid knife angle range");
                e.clips.push_back(t);
            }
            entries.emplace(name, std::move(e));
        }

        previewKnifeRig = native_vm::KnifeRig::from_json(metadata.at("knifeRig"));
        previewKnifeBones = std::set<int>(previewKnifeRig.knife.begin(), previewKnifeRig.knife.end());
        firstPerson = std::make_unique<native_vm::FirstPersonWeapons>(
                native_vm::FirstPersonConfig::from_metadata(metadata), *modelData
        );
        shaders = std::make_unique<native_render::PlayerShaderSources>(assetRoot);
        if (!cpu_only) prepare_graphics(mode);
    }

    void prepare_graphics(GraphicsMode mode = GraphicsMode::full) {
        // A renderer is either a standalone studio or a map context and its join worker.
        // All bunnies on the map use the same cheap crystal code, even next to the camera.
        roomMaterial = mode != GraphicsMode::full;
        gl.GenTextures(1, &reflectionCube);
        gl.BindTexture(GL_TEXTURE_CUBE_MAP, reflectionCube);
        const uint8_t black[4] = {0, 0, 0, 255};
        for (GLenum face = 0; face < 6; ++face)
            gl.TexImage2D(
                    GL_TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, GL_RGBA8, 1, 1, 0, GL_RGBA, GL_UNSIGNED_BYTE, black
            );
        gl.TexParameteri(GL_TEXTURE_CUBE_MAP, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        gl.TexParameteri(GL_TEXTURE_CUBE_MAP, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
        if (mode != GraphicsMode::actor_only) gunFx = std::make_unique<NativePresentation>(gl);
        if (mode != GraphicsMode::actor_only) liveHilt = std::make_unique<native_hilt::Layer>(gl, hopAssetRoot);
        if (mode != GraphicsMode::actor_only) {
            firstPersonCharm = std::make_unique<native_charm::FirstPersonCharm>(metadata);
            gl.GenTextures(1, &charmBonesTexture);
            gl.BindTexture(GL_TEXTURE_2D, charmBonesTexture);
            gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
            gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
        }
        // The line draw and all its VAOs are ready on the map context. A join worker only
        // prepares the solid meshes, so it never links a second copy of this program.
        if (mode != GraphicsMode::actor_only) {
            const auto &shells = metadata.at("shells");
            wireProgram.emplace(gl, shells.at("wire"));
            for (auto &[name, m] : meshes)
                if (m.lines) m.lines->prepare(*modelData);
            const auto &blocks = shells.at("blocks");
            blockProgram.emplace(gl, blocks);
            stoneProgram.emplace(gl, shells.at("stone"));
            glintProgram.emplace(gl, shells.at("glint"));
            for (const auto &[name, raw] : metadata.at("meshes").items()) {
                if (raw.contains("stones"))
                    for (const auto &[fit, set] : raw.at("stones").items())
                        meshes.at(name).stones.try_emplace(fit, gl, set, *modelData);
                if (!raw.contains("blocks")) continue;
                auto &sets = meshes.at(name).blocks;
                for (const auto &[fit, set] : raw.at("blocks").items())
                    sets.try_emplace(fit, gl, set, *modelData, blocks.at("limit").get<size_t>());
            }
        }
        bones.emplace(gl);
        // Floor weapons share a rigid identity pose. Keep it separate from the mutable animated rig
        // so drawing each weapon does not redefine a texture still in use by earlier draws.
        const float identity[12] = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0};
        gl.GenTextures(1, &identityBonesTexture);
        gl.BindTexture(GL_TEXTURE_2D, identityBonesTexture);
        gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
        gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
        gl.TexImage2D(GL_TEXTURE_2D, 0, GL_RGBA32F, 3, 1, 0, GL_RGBA, GL_FLOAT, identity);
        gl.BindTexture(GL_TEXTURE_2D, bones->current());
        pose.reserve(256 * 12);
        basePose.reserve(256 * 12);
        equipped = look("outfit-cream", "", "");
        if (mode != GraphicsMode::actor_only) program(equipped, PlayerMaterial::solid);
        std::cout << "Native models: " << meshes.size() << " original meshes, " << entries.size()
                  << " pose sets, GPU skinning/cosmetics\n";
    }

    ~NativeViewmodel() {
        gunFx.reset();
        for (auto &[name, m] : meshes) {
            if (m.borrowed) {
                if (m.vao) gl.DeleteVertexArrays(1, &m.vao);
                continue;
            }
            if (m.glowVbo) gl.DeleteBuffers(1, &m.glowVbo);
            for (auto &extra : m.extraVbos)
                if (extra) gl.DeleteBuffers(1, &extra);
            if (m.ebo) gl.DeleteBuffers(1, &m.ebo);
            if (m.vbo) gl.DeleteBuffers(1, &m.vbo);
            if (m.vao) gl.DeleteVertexArrays(1, &m.vao);
        }
        for (const auto &[key, p] : programs)
            if (!borrowedPrograms.contains(key)) gl.DeleteProgram(p.id);
        if (pendingProgram) {
            if (pendingProgram->id) gl.DeleteProgram(pendingProgram->id);
            if (pendingProgram->vertex) gl.DeleteShader(pendingProgram->vertex);
            if (pendingProgram->fragment) gl.DeleteShader(pendingProgram->fragment);
        }
        for (const auto &[key, program] : handedOffPrograms)
            gl.DeleteProgram(program.id);
        if (reflectionCube) gl.DeleteTextures(1, &reflectionCube);
        bones.reset();
        if (identityBonesTexture) gl.DeleteTextures(1, &identityBonesTexture);
    }

    struct ActorGraphics {
        int key;
        PlayerProgram program;

        struct Buffers {
            std::string name;
            GLuint vertices, glow, indices;
            std::array<GLuint, extra_attributes.size()> extras;
        };

        std::vector<Buffers> meshes;
    };

    // prepare_room_fallback already drew the shared body and line programs on the map context.
    // Do not compile or hand off another copy for a new baked paint or a different wire mesh.
    bool map_program(int key) const {
        return key == native_render::player_program_key(0, false, false, false, -1, 0, 0, PlayerMaterial::solid);
    }

    bool actor_draw_needed(const native_render::Actor &actor) {
        if (ghost_source_of(actor) != native_render::GhostSource::none) return true;
        const auto &appearance = look(actor.outfit, actor.loadout, actor.charm);
        return !map_program(program_spec(appearance, PlayerMaterial::solid, false).key());
    }

    // The worker spends one frame budget on a link/reflection or a mesh, then warms the actual draw separately.
    bool warm_actor_step(const native_render::Actor &actor) {
        const auto &appearance = look(actor.outfit, actor.loadout, actor.charm);
        const auto material = ghost_source_of(actor) == native_render::GhostSource::none ? PlayerMaterial::solid
                                                                                         : PlayerMaterial::ghost;
        if (!map_program(program_spec(appearance, material, false).key()) && !warm_program(appearance, material))
            return false;
        for (const auto &name : parts_for(actor, appearance)) {
            const auto at = meshes.find(name);
            if (at != meshes.end() && !at->second.vao) {
                upload_mesh(name);
                return false;
            }
        }
        return true;
    }

    ActorGraphics export_actor_graphics(const native_render::Actor &actor) {
        const auto &appearance = look(actor.outfit, actor.loadout, actor.charm);
        const auto material = ghost_source_of(actor) == native_render::GhostSource::none ? PlayerMaterial::solid
                                                                                         : PlayerMaterial::ghost;
        const int key = program_spec(appearance, material, false).key();
        ActorGraphics result{key, {}, {}};
        if (!map_program(key)) {
            const auto [exported, first] = handedOffPrograms.try_emplace(key, programs.at(key));
            result.program = exported->second;
            // Keep the worker's uniform updates separate from the renderer's.
            if (first) programs.erase(key);
        }
        for (const auto &name : parts_for(actor, appearance)) {
            const auto at = meshes.find(name);
            if (at == meshes.end()) continue;
            const auto &mesh = at->second;
            result.meshes.push_back({name, mesh.vbo, mesh.glowVbo, mesh.ebo, mesh.extraVbos});
        }
        return result;
    }

    void prepare_room_fallback() {
        native_render::Actor actor;
        actor.id = "warm-fallback";
        actor.outfit = "outfit-cream";
        actor.opacity = 1;
        actor.frame.weapon = 1;
        actor.frame.flags = 2;
        actor.playerGlow = native_render::Glow{};
        actor.playerGlow->enabled = actor.playerGlow->aura = true;
        const float eye[3] = {110, 0, 40};
        const auto projection = native::camera_matrix(eye, 180, 8, 1);
        draw_actor(actor, projection, eye, 2.);
        actor.loadout = "2;knife-carrot;fin-wireframe;glove-wireframe";
        draw_actor(actor, projection, eye, 2.);
        actor.loadout.clear();
        actor.source = native_render::GhostSource::pb;
        draw_actor(actor, projection, eye, 2.);
        forget_actor(actor.id);
    }

    // VAOs belong to their context. Programs and immutable buffers belong to the share group and stay worker-owned.
    void import_actor_graphics(const ActorGraphics &ready) {
        if (ready.program.id && programs.try_emplace(ready.key, ready.program).second)
            borrowedPrograms.insert(ready.key);
        for (const auto &buffers : ready.meshes) {
            auto at = meshes.find(buffers.name);
            if (at == meshes.end() || at->second.vbo) continue;
            auto &mesh = at->second;
            mesh.vbo = buffers.vertices;
            mesh.glowVbo = buffers.glow;
            mesh.ebo = buffers.indices;
            mesh.extraVbos = buffers.extras;
            mesh.borrowed = true;
        }
    }

    std::optional<native_render::TrailDust> dust_settings(const std::string &id) const {
        return id == dustTrailId ? std::optional(dust) : std::nullopt;
    }

    std::array<std::array<float, 3>, 2> cosmetic_colors(const std::string &id) const {
        std::array<std::array<float, 3>, 2> out{{{1, .761f, .239f}, {1, .761f, .239f}}};
        if (!metadata.contains("ghostColors") || !metadata["ghostColors"].contains(id)) return out;
        const auto &colors = metadata["ghostColors"][id];
        for (int i = 0; i < 2; i++)
            try {
                const std::string text = colors[i];
                if (text.size() == 7 && text[0] == '#') {
                    const auto hex = std::stoul(text.substr(1), nullptr, 16);
                    for (int k = 0; k < 3; k++)
                        out[i][k] = float((hex >> (16 - 8 * k)) & 255) / 255;
                }
            } catch (...) {
            }
        return out;
    }

    void ghost_cosmetics(const std::string &id) {
        const auto colors = cosmetic_colors(id);
        auto toLinear = [](float c) {
            return c <= .04045f ? c / 12.92f : std::pow((c + .055f) / 1.055f, 2.4f);
        };
        for (int k = 0; k < 3; k++) {
            ghostColor[k] = toLinear(colors[0][k]);
            ghostRim[k] = toLinear(colors[1][k]);
        }
    }

    void trail_cosmetics(const std::string &id) {
        previewTrailVisible = id != "trail-none";
        previewDust = id == dustTrailId;
        previewTrail = cosmetic_colors(id);
    }

    void player_glow(std::optional<native_render::Glow> value) { localGlow = std::move(value); }

    // Settings -> Ghosts & players -> Hop effects: other players' bursts. Off, theirs cost nothing.
    void hop_visibility(bool others) {
        showOtherHops = others;
        if (others) return;
        for (auto &[id, hop] : actorHops)
            if (!own_hops_id(id)) release_hop(hop);
    }

    // Map load (client.cpp, once the map's settings and loadout are in): the layer made, linked and drawn once now when
    // a hop effect can show on this map, so the first hop effect doesn't stall a frame (web main.ts prewarmHopLayer,
    // same rule: other players' / ghosts' while Settings -> Hop effects is on, or your own equipped one). Otherwise the
    // layer stays lazy (claim_hop), and a driver that rejects the shader still only turns hop effects off.
    void prewarm_hop_layer() {
        if (hopLayer || hopLayerFailed || !hopRecipes || (!showOtherHops && !equipped.hop)) return;
        const auto started = std::chrono::steady_clock::now();
        if (!make_hop_layer()) return;
        try {
            hopLayer->prewarm();
        } catch (const std::exception &error) {
            std::cerr << "Bunnyhop native: hop layer warm-up draw, " << error.what() << '\n';
        }
        const auto ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
        std::cerr << "Bunnyhop native: hop layer linked in " << long(ms + .5) << " ms\n";
    }

    // Every live burst, after the bunnies (the main view only: not in reflections or shadows).
    void draw_hop_effects(const native::Matrix &view_projection, const float eye[3]) {
        if (hopLayer) hopLayer->draw(view_projection, eye);
    }

    // Settings -> First person -> Robe sleeves (cl_firstpersonrobe).
    void first_person_robe_visibility(bool show) { showFirstPersonRobe = show; }

    // A seek or a map change: every burst goes.
    void clear_hop_effects() {
        for (auto &[id, hop] : actorHops)
            hop.emitter.reset();
        if (hopLayer) hopLayer->clear();
    }

    void glow_visibility(bool show, bool firstPerson) {
        showGlow = show;
        firstPersonGlow = firstPerson;
    }

    bool designed(const Look &appearance) const {
        return appearance.gemHands || appearance.finish == diamondFinish || appearance.camoKind == diamondCamo
               || appearance.wire.any() || appearance.cast[3] != 0 || !appearance.metalSuffix.empty()
               || appearance.camoKind == rgbCamo || appearance.finish == rgbFinish
               || appearance.camoKind == cubesCamo || appearance.finish == cubesFinish;
    }

    // Some drivers specialize a linked program on the first indexed draw. Prime the real VAO and
    // material off screen, without clearing the caller's framebuffer or advancing weapon animation.
    void prime_weapon(const Entry &entry, bool gun) {
        const auto *clip = entry.clip_or_idle("idle");
        if (!clip) return;
        native_vm::sample_clip(*modelData, entry, *clip, 0, false, layerPose);
        upload_pose(entry.bones);
        BindOptions options;
        options.material = gun ? PlayerMaterial::gun : PlayerMaterial::solid;
        options.detail = true;
        const float eye[3] = {};
        const auto projection = viewmodel_projection(16, 9, 1), model = native::identity();
        options.surface = &entry.meshes.back();
        const bool lod = gun ? equipped.camoKind == cubesCamo || equipped.camoKind == diamondCamo
                                   || !equipped.metalSuffix.empty()
                             : equipped.finish == cubesFinish || equipped.finish == diamondFinish
                                       || equipped.cast[3] != 0;
        for (int pass = 0; pass < (lod ? 2 : 1); ++pass) {
            flatDesigns = pass != 0;
            bind(equipped, projection, model, eye, 0, options);
            for (const auto &part : entry.meshes)
                mesh(part, 1, equipped.wire);
            if (pass) continue;
            draw_lines(entry.meshes, equipped.wire, projection, model);
            const native_vm::ViewmodelLayer layer{&entry, &layerPose, native_vm::identity34, gun, 1, true};
            draw_blocks(entry.meshes.back(), projection, model, eye, gun, 0, &layer);
            draw_stones(entry.meshes.back(), projection, model, eye, 0, &layer, true);
        }
    }

    // All guns can be selected without a map change, including pistols given by a key. Prepare the
    // immutable buffers and initial poses together with the loadout, before the first switch.
    void prepare_weapons() {
        const bool blade = equipped.finish == cubesFinish, gun = equipped.camoKind == cubesCamo;
        const auto *charm = firstPersonCharm ? firstPersonCharm->charm_def() : nullptr;
        if (!designed(equipped) && !(charm && charm->id.starts_with("charm-medal-"))) return;
        const auto knife = "knife:" + equipped.knife + ":" + equipped.glove;
        const auto glove = ":" + equipped.glove;
        const Entry *pistol = nullptr;
        for (const auto &[name, entry] : entries) {
            if (name != knife && !(name.starts_with("gun:") && name.ends_with(glove))) continue;
            if (name.starts_with("gun:usp:")) pistol = &entry;
            for (const auto &part : entry.meshes) {
                upload_mesh(part);
                if (equipped.finish == diamondFinish && part.starts_with("fpknife:") && !meshes.at(part).stones.empty())
                    meshes.at(part).stones.at(bladeBlocks).prepare(*modelData);
                if (equipped.camoKind == diamondCamo && part.starts_with("fpgun:"))
                    meshes.at(part).stones.at(equipped.glove).prepare(*modelData);
                if (blade && part.starts_with("fpknife:"))
                    meshes.at(part).blocks.at(bladeBlocks).boxes.prepare(*modelData);
                if (gun && part.starts_with("fpgun:"))
                    meshes.at(part).blocks.at(equipped.glove).boxes.prepare(*modelData);
            }
            for (const auto &clip : entry.clips)
                if (clip.name.starts_with("draw") || clip.name.starts_with("idle") || clip.name.starts_with("holster"))
                    modelData->poses(clip.offset);
        }
        const bool flat = flatDesigns;
        GLint viewport[4];
        gl.GetIntegerv(GL_VIEWPORT, viewport);
        gl.Viewport(-16, -9, 16, 9);
        prime_weapon(entries.at(knife), false);
        if (pistol) prime_weapon(*pistol, true);
        gl.Viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
        flatDesigns = flat;
    }

    // An outfit and a loadout: its packed text and its continuation (loadout.ts packLoadoutExt: the charm and its
    // options, and what else the bunny wears; empty for none).
    void cosmetics(const std::string &outfit, const std::string &packed, const std::string &continuation) {
        const bool changed =
                packed != previewLoadout || outfit != equipped.outfit || continuation != previewContinuation;
        equipped = look(outfit, packed, continuation);
        if (firstPersonCharm) firstPersonCharm->set_options(continuation);
        if (changed && bones) {
            if (firstPersonCharm && firstPersonCharm->charm_def())
                prepare_charm(entries.at("knife:" + equipped.knife + ":" + equipped.glove));
            if (!previewing) prepare_weapons();
        }
        previewLoadout = packed;
        previewContinuation = continuation;
    }

    void set_sway(float value) {
        if (std::isfinite(value)) swayScale = std::clamp(value, 0.f, 2.f);
    }

    void view_angles(float yaw, float pitch) {
        viewYaw = yaw;
        viewPitch = pitch;
    }

    // Settings, Viewmodel, Inspect: Quiet puts a blade check only you see before the knife's tricks.
    void set_inspect_style(bool quiet) { quietInspect = quiet; }

    // One simulation tick of the player in view: landings and the side move for the movement feel.
    void simulation_tick(const BhState &player, float side_move) {
        firstPerson->simulation_tick(player.grounded != 0, player.velocity[2], side_move);
    }

    void set_bob(float value) {
        if (std::isfinite(value)) bobScale = std::clamp(value, 0.f, 2.f);
    }

    void settings(float field, float x, float y, float z, bool left) {
        if (!std::isfinite(field) || !std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z)) return;
        fov = std::clamp(field, 30.f, 100.f);
        offsetX = std::clamp(x, -10.f, 10.f);
        offsetY = std::clamp(y, -10.f, 10.f);
        offsetZ = std::clamp(z, -10.f, 10.f);
        leftHand = left;
    }

    void reset_presentation() {
        gunFlashStarted = -100;
        actorActions.clear();
        actorAnimationStates.clear();
        firstPerson->reset();
        if (liveHilt) liveHilt->reset();
        if (firstPersonCharm) firstPersonCharm->reset();
        firstPersonWeapon = 0;
        firstPersonEntry.clear();
        clear_hop_effects();
    }

    native_render::InspectCueQueue &inspect_cues() { return inspectCueQueue; }

    const native_render::InspectCueQueue &inspect_cues() const { return inspectCueQueue; }

    // Your inspect key. Returns whether the press is yours only (it starts the quiet check), so it isn't recorded.
    bool inspect_press() { return firstPerson->press_inspect(true, quietInspect); }

    // A replay's or a spectated player's inspect: always the knife's own tricks.
    void remote_inspect_press() { firstPerson->press_inspect(false, quietInspect); }

    void inspect_held(bool held) { firstPerson->hold_inspect(held); }

    void draw_preview(
            int width,
            int height,
            const std::string &kind,
            double seconds = 2,
            uint32_t weapon = 1,
            const std::string &previewAction = "idle",
            float previewSpeed = 0
    ) {
        if (kind == "hilt" || kind == "knife") {
            draw_knife_sample(width, height, kind == "hilt", seconds);
        } else if (kind == "gunside") {
            draw_gun_side(width, height, weapon, seconds);
        } else if (kind == "actor" || kind == "hat" || kind == "ghost" || kind == "back") {
            native_render::Actor actor;
            actor.id = "asset-preview";
            actor.opacity = kind == "ghost" ? .55f : 1.f;
            actor.source = kind == "ghost" ? native_render::GhostSource::pb : native_render::GhostSource::none;
            actor.playerGlow = localGlow;
            actor.frame.velocity[0] = previewSpeed;
            actor.outfit = equipped.outfit;
            actor.loadout = previewLoadout;
            actor.charm = previewContinuation;
            actor.frame.flags = 2;
            actor.frame.weapon = weapon;
            actor.inspect = previewAction == "inspect" && seconds == 0 ? 1 : 0;
            actor.attack = previewAction == "fire" && seconds == 0 ? 1 : 0;
            // "hop": a hop every preview_hop_seconds, for the hop effect.
            constexpr double preview_hop_seconds = .5, preview_frame_seconds = 1. / 60;
            actor.jumped =
                    previewAction == "hop" && std::fmod(seconds + 1e-6, preview_hop_seconds) < preview_frame_seconds;
            actor.frame.view_offset_z = 64;
            // "back": from behind and a little to the left, where a back item shows.
            const float eye[3] = {
                    kind == "hat"    ? 35.f
                    : kind == "back" ? -150.f
                                     : 105.f,
                    kind == "hat"    ? -52.f
                    : kind == "back" ? 75.f
                                     : -160.f,
                    kind == "hat" ? 87.f : 82.f
            };
            constexpr float radians_to_degrees = 57.29578f;
            const float yaw = kind == "back" ? std::atan2(-eye[1], -eye[0]) * radians_to_degrees : 120.f;
            const auto vp = native::camera_matrix(eye, yaw, 9, float(width) / height);
            draw_actor(actor, vp, eye, seconds);
            draw_hop_effects(vp, eye);
        } else {
            const PreviewScope still(previewing);
            BhSnapshot state{};
            state.player.tick = 1;
            draw(width, height, state, weapon, 0, false, 0, 0);
            firstPerson->preview_clip(previewAction, 0);
            gl.Clear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
            state.player.tick = 2;
            draw(width, height, state, weapon, 0, false, 0, seconds);
        }
    }

    // Dedicated menu instance only: real mesh rotation and the gameplay inspect chain.
    void draw_menu_preview(
            int width,
            int height,
            const std::string &kind,
            double seconds,
            float yaw,
            float pitch,
            unsigned presses,
            bool held,
            uint32_t weapon = 17
    ) {
        previewYaw = std::remainder(yaw, 360.f);
        previewPitch = std::clamp(pitch, -45.f, 45.f);
        if (kind == "hilt" || kind == "knife") {
            draw_knife_sample(width, height, kind == "hilt", seconds);
        } else if (kind == "gunside") {
            draw_gun_side(width, height, weapon, seconds);
        } else if (const auto *close = kind == "worn" ? native_worn::close_up(equipped.worn) : nullptr) {
            draw_worn_sample(width, height, *close, seconds);
        } else if (kind == "worn" || kind == "bunny" || kind == "ghost" || kind == "hop") {
            native_render::Actor actor;
            actor.id = "menu-preview";
            // The Hop effect tab: the bunny hops on the spot with its effect.
            constexpr double stage_hop_seconds = .8;
            const long stage_hop = long(seconds / stage_hop_seconds);
            actor.jumped = kind == "hop" && stage_hop != previewStageHop;
            previewStageHop = stage_hop;
            actor.opacity = kind == "ghost" ? .55f : 1.f;
            actor.source = kind == "ghost" ? native_render::GhostSource::pb : native_render::GhostSource::none;
            actor.playerGlow = localGlow;
            actor.outfit = equipped.outfit;
            actor.loadout = previewLoadout;
            actor.charm = previewContinuation;
            actor.frame.flags = 2;
            actor.frame.weapon = 1;
            actor.frame.view_offset_z = 64;
            actor.frame.yaw = previewYaw;
            actor.frame.pitch = previewPitch;
            actor.inspect = presses;
            actor.inspectHeld = held;
            const float eye[3] = {65.f, -100.f, 74.f};
            const auto projection = native::camera_matrix(eye, 120, 9, float(width) / height);
            draw_actor(actor, projection, eye, seconds);
            draw_hop_effects(projection, eye);
            gunFx->clear();
            constexpr unsigned segments = 64;
            constexpr float radius = 28;
            constexpr unsigned trail_segments = 48;
            std::array<native_render::Vec3, trail_segments + 1> path;
            for (unsigned segment = 0; segment < segments; ++segment) {
                const float from = float(segment) * float(native::radians) * 360 / segments;
                const float to = float(segment + 1) * float(native::radians) * 360 / segments;
                const native_render::Vec3 a = {std::cos(from) * radius, std::sin(from) * radius, .5f};
                const native_render::Vec3 b = {std::cos(to) * radius, std::sin(to) * radius, .5f};
                gunFx->ribbon(a, b, .6f, {.55f, .6f, .7f, .3f}, eye);
                if (kind == "ghost" && previewTrailVisible && segment < trail_segments) {
                    if (previewDust) {
                        path[segment] = {a[0], a[1], 6};
                        path[segment + 1] = {b[0], b[1], 6};
                        continue;
                    }
                    const float fraction = float(segment) / trail_segments;
                    auto head = a, tail = b;
                    head[2] = tail[2] = 6;
                    const auto color = native_render::trail_color(previewTrail, fraction, .55f, 200);
                    gunFx->ribbon(head, tail, 2.5f * (.15f + .85f * fraction), color, eye);
                }
            }
            if (kind == "ghost" && previewTrailVisible && previewDust) {
                const auto emit = [this](const native_render::TrailQuad &quad) {
                    gunFx->quad(quad.corners, {quad.color[0], quad.color[1], quad.color[2], 1}, 0, quad.alpha);
                };
                const native_render::TrailShapes::Colors colors{previewTrail[0], previewTrail[1]};
                previewShapes.build(native_render::TrailShape::ribbon, path, eye, colors, .55f, 2.5f, 0, emit, &dust);
            }
            gunFx->draw(projection, eye);
        } else {
            settings(kind == "close" ? 50.f : 65.f, -4.f, 1.5f, 0.f, false);
            const PreviewScope still(previewing);
            for (unsigned n = 0; n < std::min(presses, 4u); n++)
                remote_inspect_press();
            inspect_held(held);
            BhSnapshot state{};
            state.player.tick = uint32_t(seconds * 60) + 1;
            draw(width, height, state, kind == "gun" ? weapon : 1, 0, false, 0, seconds);
        }
        previewYaw = previewPitch = 0;
    }

    static void narrow_preview_lens(native::Matrix &projection) {
        const float zoom = float(1 / std::tan(11 * native::radians)) / (4.f / 3);
        for (int column = 0; column < 4; column++) {
            projection[column * 4] *= zoom;
            projection[column * 4 + 1] *= zoom;
        }
    }

    // One accessory, close on where it is worn.
    void draw_worn_sample(int width, int height, const native_worn::CloseUp &close, double seconds) {
        native_render::Actor actor;
        actor.id = "menu-worn";
        actor.opacity = 1;
        actor.outfit = equipped.outfit;
        actor.loadout = previewLoadout;
        actor.charm = previewContinuation;
        actor.frame.flags = 2;
        actor.frame.weapon = 1;
        actor.frame.view_offset_z = 64;
        actor.frame.yaw = close.yaw_degrees + previewYaw;
        constexpr float view_pitch_degrees = 6.9f, half_view_degrees = 11, fill = .95f;
        const float turn = actor.frame.yaw * float(native::radians), down = view_pitch_degrees * float(native::radians);
        const float distance = close.radius / fill / float(std::tan(half_view_degrees * native::radians));
        const float eye[3] = {
                std::cos(turn) * close.forward,
                std::sin(turn) * close.forward - std::cos(down) * distance,
                close.height + std::sin(down) * distance
        };
        auto projection = native::camera_matrix(eye, 90, view_pitch_degrees, float(width) / height);
        narrow_preview_lens(projection);
        draw_actor(actor, projection, eye, seconds);
    }

    void draw_stones(
            const std::string &part, Matrix vp, Matrix model, const float eye[3], double seconds,
            const native_vm::ViewmodelLayer *layer = nullptr, bool prime = false
    ) {
        const bool gun = layer && layer->gun;
        if (flatDesigns || (gun ? equipped.camoKind != diamondCamo : equipped.finish != diamondFinish)) return;
        auto &sets = meshes.at(part).stones;
        if (sets.empty()) return;
        auto &set = sets.at(gun ? equipped.glove : bladeBlocks);
        if (!layer || previewing) set.prepare(*modelData);
        std::array<float, 3> ambient{};
        if (layer && worldLook.active) {
            ambient = modelLight.light(groundCore, eye_light_key, worldLook.eye.data(), seconds, worldLook.exposure);
            if (!previewing) orient_weapon(vp, model);
        }
        if (layer && leftHand)
            for (size_t i = 4; i < 8; ++i)
                model[i] = -model[i];
        design::StoneMatrices matrices(vp, model, eye);
        float motion = 0;
        if (layer && !prime && firstPerson && !holdWave) {
            const auto &clock = firstPerson->frame_clock();
            const size_t offset = size_t(set.origin[3]) * 12;
            if (offset + 12 <= layerPose.size()) {
                native_vm::Matrix34 bone;
                std::copy_n(layerPose.data() + offset, bone.size(), bone.data());
                motion = stoneMotion[gun].sample(
                        set, multiply(matrices.model, to_matrix(bone)), matrices.view, float(clock.dt),
                        float(clock.landed), stoneRates
                );
            }
        }
        gl.Disable(GL_CULL_FACE);
        stoneProgram->draw(set.stones, matrices, ambient, motion);
        gl.Enable(GL_BLEND);
        gl.BlendFunc(GL_ONE, GL_ONE);
        gl.DepthMask(GL_FALSE);
        glintProgram->draw(set.glints, matrices, ambient, motion);
        gl.DepthMask(GL_TRUE);
        gl.Disable(GL_BLEND);
    }

    void draw_blocks(
            const std::string &part, const Matrix &projection, const Matrix &model, const float eye[3],
            bool gun, double seconds, const native_vm::ViewmodelLayer *layer = nullptr
    ) {
        if (flatDesigns || (gun ? equipped.camoKind != cubesCamo : equipped.finish != cubesFinish)) return;
        const auto &fit = !gun ? bladeBlocks : layer ? equipped.glove : sideBlocks;
        auto &set = meshes.at(part).blocks.at(fit);
        // Standalone loadout studios can visit any item. Live sets were prepared with the loadout.
        if (!layer || previewing) set.boxes.prepare(*modelData);
        std::array<float, 3> ambient{};
        if (layer && worldLook.active)
            ambient = modelLight.light(groundCore, eye_light_key, worldLook.eye.data(), seconds, worldLook.exposure);
        blockProgram->draw(
                set, projection, model, eye, layer && leftHand ? -1.f : 1.f, ambient, layerPose, gun,
                gun && layer && !layer->resting, !gun && equipped.knife == "bunnyfly", designClock.value(seconds),
                !holdWave
        );
    }

    void draw_knife_sample(int width, int height, bool hilt, double seconds) {
        const auto &stage = metadata.at("knifeStages").at(equipped.knife);
        const auto center = stage.at(hilt ? "hiltCenter" : "center").get<std::array<float, 3>>();
        const auto size = stage.at(hilt ? "hiltSize" : "size").get<std::array<float, 3>>();
        const auto &rig = previewKnifeRig;
        layerPose.resize(rig.bones() * 12);
        for (size_t bone = 0; bone < rig.bones(); bone++)
            std::copy(native_vm::identity34.begin(), native_vm::identity34.end(), layerPose.begin() + bone * 12);
        upload_pose(rig.bones());
        BhTransform turn{};
        turn.angles[1] = 90 + previewYaw;
        turn.angles[0] = previewPitch;
        const auto rotation = native::model_matrix(turn);
        const auto moved = native::transform_point(rotation, center);
        BhTransform shift{};
        for (int i = 0; i < 3; i++)
            shift.origin[i] = -moved[i];
        native_vm::Matrix34 inverse;
        std::copy_n(rig.inverse_bind.data() + rig.knife_handle * 12, 12, inverse.data());
        const auto model =
                native::multiply(native::multiply(native::model_matrix(shift), rotation), to_matrix(inverse));
        const float tangent = float(std::tan(11 * native::radians)), aspect = float(width) / height;
        const float distance = std::max(size[2] / tangent, size[1] / (tangent * aspect)) * .675f + size[0] * .5f;
        const float eye[3] = {0, -distance, 0};
        auto projection = native::camera_matrix(eye, 90, 0, aspect);
        narrow_preview_lens(projection);
        BindOptions options;
        options.detail = true;
        const std::string part = "fpknife:" + equipped.knife;
        options.surface = &part;
        bind(equipped, projection, model, eye, seconds, options);
        mesh(part, 1, equipped.wire);
        draw_lines({&part, 1}, equipped.wire, projection, model);
        draw_blocks(part, projection, model, eye, false, seconds);
        draw_stones(part, projection, model, eye, seconds);
    }

    void draw_gun_side(int width, int height, uint32_t weapon, double seconds) {
        if (weapon >= weapons.size() || !metadata.at("gunStages").contains(weapons[weapon])) return;
        const auto &stage = metadata.at("gunStages").at(weapons[weapon]);
        const auto center = stage.at("center").get<std::array<float, 3>>();
        const auto size = stage.at("size").get<std::array<float, 3>>();
        const auto *entry = first_person_entry(weapon);
        if (!entry) return;
        layerPose.resize(entry->bones * 12);
        for (size_t bone = 0; bone < entry->bones; bone++)
            std::copy(native_vm::identity34.begin(), native_vm::identity34.end(), layerPose.begin() + bone * 12);
        upload_pose(entry->bones);
        BhTransform turn{};
        turn.angles[1] = previewYaw - 180.f - float(std::sin(.5 + seconds * .35) * .75 / native::radians);
        turn.angles[0] = previewPitch;
        turn.angles[2] = float(.18 / native::radians);
        const auto rotation = native::model_matrix(turn);
        const auto moved = native::transform_point(rotation, center);
        BhTransform shift{};
        for (int i = 0; i < 3; i++)
            shift.origin[i] = -moved[i];
        const auto model = native::multiply(native::model_matrix(shift), rotation);
        const float tangent = float(std::tan(11 * native::radians)), aspect = float(width) / height;
        const float distance = std::max(size[0] * .58f / (tangent * aspect), size[2] * .9f / tangent) + size[1];
        const float eye[3] = {0, -distance, size[2] * .08f};
        auto projection = native::camera_matrix(eye, 90, std::atan2(eye[2], distance) / native::radians, aspect);
        narrow_preview_lens(projection);
        BindOptions options;
        options.material = PlayerMaterial::gun;
        options.detail = true;
        // The site's standalone GunModel cuts the coat from a single crystal.
        options.flatGem = equipped.camoKind == diamondCamo;
        const std::string part = "fpgun:" + weapons[weapon];
        options.surface = &part;
        bind(equipped, projection, model, eye, seconds, options);
        mesh(part, 1, equipped.wire);
        draw_lines({&part, 1}, equipped.wire, projection, model);
        draw_blocks(part, projection, model, eye, true, seconds);
    }

    void draw_onboarding_preview(int width, int height, const nlohmann::json &stage, double seconds, unsigned signal) {
        native_render::Actor actor;
        actor.id = "onboarding";
        actor.opacity = 1;
        actor.outfit = equipped.outfit;
        actor.loadout = previewLoadout;
        actor.charm = previewContinuation;
        actor.frame.weapon = 1;
        actor.frame.view_offset_z = 64;
        actor.frame.flags = (stage.value("crouched", false) ? 1u : 0u) | (stage.value("grounded", true) ? 2u : 0u);
        actor.jumped = stage.value("jumped", false);
        actor.inspect = signal;
        const auto position = stage.at("position").get<std::array<float, 3>>(),
                   velocity = stage.at("velocity").get<std::array<float, 3>>();
        std::copy(position.begin(), position.end(), actor.frame.position);
        std::copy(velocity.begin(), velocity.end(), actor.frame.velocity);
        actor.frame.yaw = stage.value("yaw", -58.f);
        actor.frame.pitch = stage.value("pitch", 4.f);
        native_actor_anim::Acting acting;
        const auto &a = stage.at("acting");
        acting.chestPitch = a.value("chestPitch", 0.);
        acting.chestYaw = a.value("chestYaw", 0.);
        acting.chestRoll = a.value("chestRoll", 0.);
        acting.headPitch = a.value("headPitch", 0.);
        acting.headYaw = a.value("headYaw", 0.);
        acting.headRoll = a.value("headRoll", 0.);
        acting.earL = a.value("earL", 0.);
        acting.earR = a.value("earR", 0.);
        // Same 28-degree camera and framing as the web intro. Hor+ scaling preserves the vertical field.
        const float aspect = float(width) / height, zoom = std::max(1.f, .8f / aspect),
                    eye[3] = {79 * zoom, -295 * zoom, 122 * zoom};
        const float pitch = float(std::atan2(eye[2] - 68, std::hypot(eye[0], eye[1])) / native::radians);
        auto projection = native::camera_matrix(eye, std::atan2(295., -79.) / native::radians, pitch, aspect);
        const float scale = (1.f / std::tan(14.f * float(native::radians))) / (4.f / 3.f);
        for (int c = 0; c < 4; c++) {
            projection[c * 4] *= scale;
            projection[c * 4 + 1] *= scale;
        }
        draw_actor(actor, projection, eye, seconds, &acting, stage.value("squash", 0.f), stage.value("spin", 0.f));
    }

    void draw_floor(const BhFloorWeapon &weapon, const native::Matrix &projection, const float eye[3], double seconds) {
        if (!weapon.weapon || weapon.weapon >= weapons.size() || weapons[weapon.weapon].empty()
            || weapons[weapon.weapon] == "knife")
            return;
        BhTransform t{};
        std::copy(weapon.position, weapon.position + 3, t.origin);
        std::copy(weapon.angles, weapon.angles + 3, t.angles);
        const auto &plain = look("outfit-cream", "", "");
        BindOptions options;
        options.material = PlayerMaterial::world_gun;
        options.poseTexture = identityBonesTexture;
        bind(plain, projection, native::model_matrix(t), eye, seconds, options);
        gl.Enable(GL_DEPTH_TEST);
        gl.DepthMask(GL_TRUE);
        gl.Disable(GL_BLEND);
        gl.Disable(GL_CULL_FACE);
        mesh("worldgun:" + weapons[weapon.weapon]);
        gl.ActiveTexture(GL_TEXTURE0);
        gl.BindTexture(GL_TEXTURE_2D, bones->current());
    }

    // A world bunny's body axis (the near fade measures to it, the distance contour from its middle) and its distance
    // contour: grazing edges darken and the rim fades from ~250 to ~650 units away, so limbs read at 60-150 px.
    void world_body_uniforms(const PlayerProgram &p, const float position[3]) {
        constexpr float axis_bottom_units = 8, axis_top_units = 60;
        const float bottom[3] = {position[0], position[1], position[2] + axis_bottom_units};
        const float top[3] = {position[0], position[1], position[2] + axis_top_units};
        const auto low = native_render::to_web_space(bottom), high = native_render::to_web_space(top);
        gl.Uniform3fv(p.axisA, 1, low.data());
        gl.Uniform3fv(p.axisB, 1, high.data());
        gl.Uniform1f(p.contour, 1);
    }

    // The website's ghost near fade (player/materials.ts nearFade): hidden within 14 units of the camera, measured to
    // the body's axis, fully shown from 64.
    void ghost_uniforms(const PlayerProgram &p, const native_render::Actor &actor, native_render::GhostSource source) {
        constexpr float hidden_units = 14, shown_units = 64;
        const auto color = source == native_render::GhostSource::pb
                                   ? ghostColor
                                   : native_render::linear_color(native_render::ghost_source_color(source));
        const auto rim = source == native_render::GhostSource::pb ? ghostRim : color;
        gl.Uniform3fv(p.ghost, 1, color.data());
        gl.Uniform3fv(p.ghostRim, 1, rim.data());
        if (actor.near_fade)
            gl.Uniform2f(p.nearFade, hidden_units, shown_units);
        else
            gl.Uniform2f(p.nearFade, 0, 0);
    }

    native_actor_anim::State &actor_state(const std::string &id) {
        auto &state = actorAnimationStates[id];
        if (state) return *state;
        state = std::make_unique<native_actor_anim::State>(*actorAnimationData);
        state->legs.set_ground_probe([this](double x, double y, double z) { return ground_below(x, y, z); });
        return *state;
    }

    double actor_bank(const std::string &id) const {
        const auto found = actorAnimationStates.find(id);
        return found == actorAnimationStates.end() ? 0 : found->second->shown.bank;
    }

    // Where the bunny's feet origin is drawn: between its last two ticks when it's tick-presented, else its frame's.
    std::array<float, 3> actor_origin(const native_render::Actor &actor) const {
        const auto &position = actor.frame.position;
        const auto found = actor.tickBlend ? actorAnimationStates.find(actor.id) : actorAnimationStates.end();
        if (found == actorAnimationStates.end()) return {position[0], position[1], position[2]};
        return found->second->shown.root;
    }

    // The ground under a point for the bunny's planted feet (web legs.ts probeFromTrace): a line straight down through
    // the world, props and brushes.
    std::optional<double> ground_below(double x, double y, double z) const {
        constexpr float probe_depth_units = 48;
        if (!groundCore) return std::nullopt;
        const float from[3] = {float(x), float(y), float(z)};
        const float to[3] = {float(x), float(y), float(z) - probe_depth_units};
        float fraction = 1;
        if (!bh_trace_camera(groundCore, from, to, 0, &fraction) || fraction >= 1) return std::nullopt;
        return z - probe_depth_units * fraction;
    }

    // The website's per-model seed (idle shift, ear twitches) from the outfit, style, colour and hat. A ghost's colour
    // is its tint, which the website passes as a number (0xRRGGBB, written in decimal).
    static double actor_seed(const native_render::Actor &actor, const Look &look) {
        const bool ghost = ghost_source_of(actor) != native_render::GhostSource::none;
        char color[12] = {};
        size_t length = 0;
        if (ghost) {
            uint32_t packed = 0;
            for (float channel : actor.tint)
                packed = packed << 8 | uint32_t(std::lround(std::clamp(channel, 0.f, 1.f) * 255));
            length = size_t(std::to_chars(color, color + sizeof color, packed).ptr - color);
        }
        return native_actor_anim::model_seed(look.outfit, ghost ? "ghost" : "solid", {color, length}, look.hat);
    }

    static native_render::GhostSource ghost_source_of(const native_render::Actor &actor) {
        const bool ghostId = actor.id == "replay" || actor.id.starts_with("ghost-");
        return actor.source == native_render::GhostSource::none && ghostId ? native_render::GhostSource::custom
                                                                           : actor.source;
    }

    void draw_actor(
            const native_render::Actor &actor,
            const native::Matrix &projection,
            const float eye[3],
            double seconds,
            const native_actor_anim::Acting *acting = nullptr,
            float squash = 0,
            float spin = 0
    ) {
        const float actorYaw = pose_actor(actor, seconds, acting);
        if (std::isfinite(actorYaw)) draw_posed_actor(actor, projection, eye, seconds, actorYaw, squash, spin);
    }

    // Avatar pictures (avatar_stage.hpp): what a posed actor is made of, for framing it.
    std::span<const std::string> actor_parts(const native_render::Actor &actor) {
        return parts_for(actor, look(actor.outfit, actor.loadout, actor.charm));
    }

    static constexpr size_t mesh_vertex_floats = vertex_floats;

    // A mesh's vertices, `mesh_vertex_floats` each: position, normal, colour, then four bone ids first. Empty when
    // absent.
    std::vector<float> mesh_vertices(const std::string &name) const {
        const auto at = meshes.find(name);
        if (at == meshes.end()) return {};
        return modelData->mesh(at->second.offset);
    }

    // The website's per-body hat fit (fit_headwear), so framing matches how the headwear is drawn.
    const HeadwearFit &actor_hat_fit(const native_render::Actor &actor) {
        return look(actor.outfit, actor.loadout, actor.charm).fit;
    }

    const std::vector<float> &actor_pose() const { return pose; }

    // Lets the bones ring size itself to what a frame uploads.
    void begin_frame() {
        if (bones) bones->begin_frame();
    }

    void upload_actor_pose(const std::vector<float> &actor_bones) {
        pose = actor_bones;
        bones->upload(pose.data(), pose.size());
    }

    int actor_bone(const std::string &name) const {
        const auto at = std::find(actorNames.begin(), actorNames.end(), name);
        return at == actorNames.end() ? -1 : int(at - actorNames.begin());
    }

    std::span<const float> actor_bind() const { return actorBind; }

    // The world the bunnies' planted feet probe for ground (null: the feet's own plane), and prefers-reduced-motion
    // (the bunnies' and the first-person weapons' motion scale).
    void set_actor_context(BhContext *world, bool reduced_motion) {
        groundCore = world;
        motionScale = native::motion_scale(reduced_motion);
    }

    // The map's fog and light for this frame's world draws (the renderer sets it before them and clears it after).
    struct WorldLook {
        bool active = false;
        native_render::ModelLightMode mode = native_render::ModelLightMode::off;
        std::array<float, 3> fog_color{}, fog_range{0, 1, 0}, eye{};
        // The HDR look's exposure: the viewmodels are drawn after it.
        float exposure = 1;
    };

    void design_time(double seconds, bool potato, bool reduced) {
        designClock.set(seconds, potato, reduced);
        flatDesigns = potato;
        holdWave = potato || reduced;
    }

    void world_look(const WorldLook &look) {
        worldLook = look;
        modelLight.set_mode(look.mode);
    }

    WorldLook worldLook;
    // The first-person hands and weapon, lit at the eye.
    inline static const std::string eye_light_key = "\x01eye";

    // Drops an actor's animation and gesture state, so its next pose starts from scratch.
    void forget_actor(const std::string &id) {
        if (const auto hop = actorHops.find(id); hop != actorHops.end()) {
            release_hop(hop->second);
            actorHops.erase(hop);
        }
        modelLight.forget(id);
        actorAnimationStates.erase(id);
        actorActions.erase(id);
        actorHolds.erase(id);
    }

    // A switchable map light went on or off: hands, weapons and bunnies take their new light at once.
    void relight_models() { modelLight.relight(); }

    // Where an actor's gun muzzle was last drawn (world space), while it holds a gun.
    std::optional<std::array<float, 3>> actor_muzzle(const std::string &id) const {
        const auto found = actorHolds.find(id);
        return found == actorHolds.end() ? std::nullopt : found->second.muzzle;
    }

    // The weapon slot that holds gun `id` ("usp", "awp"), or 0.
    uint32_t gun_slot(const std::string &id) const {
        for (size_t slot = 2; slot < weapons.size(); ++slot)
            if (weapons[slot] == id) return uint32_t(slot);
        return 0;
    }

    // Poses `actor` at `seconds` and uploads its bones without drawing it (avatar_stage.hpp steps a pose this way).
    // Returns the feet's yaw, or NaN when the actor can't be drawn.
    float
    pose_actor(const native_render::Actor &actor, double seconds, const native_actor_anim::Acting *acting = nullptr) {
        constexpr float not_posed = std::numeric_limits<float>::quiet_NaN();
        if (!std::isfinite(actor.opacity) || actor.opacity <= 0) return not_posed;
        for (float v : actor.frame.position)
            if (!std::isfinite(v)) return not_posed;
        for (float v : actor.frame.velocity)
            if (!std::isfinite(v)) return not_posed;
        if (!std::isfinite(actor.frame.yaw) || !std::isfinite(actor.frame.pitch)) return not_posed;
        const auto &l = look(actor.outfit, actor.loadout, actor.charm);
        const auto &frame = actor.frame;
        const auto known = actorActions.find(actor.id);
        const bool posed_this_frame = known != actorActions.end() && known->second.last == seconds;
        const auto pulses = native_render::actor_pulses(actor, posed_this_frame, acting != nullptr);
        float actorYaw = frame.yaw;
        {
            const auto &entry = entries.at("bunny");
            const float speed = std::hypot(frame.velocity[0], frame.velocity[1]);
            const std::string gait = frame.flags & 1      ? "crouch"
                                     : !(frame.flags & 2) ? (frame.velocity[2] > 0 ? "air" : "fall")
                                     : speed > 5          ? "run"
                                                          : "idle";
            const double phase = seconds * (gait == "run" ? std::clamp(speed / 250.f, .1f, 3.f) : 1);
            const auto *c = clip(entry, gait + ":0");
            if (!c) return not_posed;
            sample(entry, *c, phase, true);
            if (std::isfinite(frame.pitch) && std::abs(frame.pitch) > .01) {
                basePose = pose;
                const auto *tilt = clip(entry, gait + (frame.pitch < 0 ? ":-60" : ":60"));
                sample(entry, *tilt, phase, true);
                const float amount = std::min(std::abs(frame.pitch) / 60.f, 1.f);
                for (size_t i = 0; i < pose.size(); i++)
                    pose[i] = basePose[i] + (pose[i] - basePose[i]) * amount;
            }
            if (actorAnimationData) {
                auto &state = actor_state(actor.id);
                native_actor_anim::Input input;
                std::copy(frame.position, frame.position + 3, input.position.begin());
                std::copy(frame.velocity, frame.velocity + 3, input.velocity.begin());
                input.yaw = frame.yaw;
                input.pitch = frame.pitch;
                input.ducking = bool(frame.flags & 1);
                input.grounded = bool(frame.flags & 2);
                input.ladder = bool(frame.flags & 4);
                input.water = int(actor.waterLevel);
                input.sidemove = actor.sidemove;
                input.jumped = actor.jumped;
                input.knife_in_hand = !actor.emptyHand && !holds_gun(actor);
                input.arms_busy = known != actorActions.end() && known->second.gesture.active();
                state.hood(l.hoodDown, l.bodyLook == "bunny");
                state.set_seed(actor_seed(actor, l));
                state.motion = motionScale;
                state.pose(input, seconds, pulses.snapped, pulses.swing, pose, acting);
                if (actor.tickBlend && !acting) state.present(*actor.tickBlend, pose);
                actorYaw = float(state.shown.feet_yaw);
            }
            actor_actions(actor, pulses, l, seconds, actorYaw, acting);
        }
        return actorYaw;
    }

    // Draws `actor` in the pose the last pose_actor call uploaded.
    void draw_posed_actor(
            const native_render::Actor &actor,
            const native::Matrix &projection,
            const float eye[3],
            double seconds,
            float actorYaw,
            float squash = 0,
            float spin = 0
    ) {
        const auto &l = look(actor.outfit, actor.loadout, actor.charm);
        BhTransform t{};
        const auto origin = actor_origin(actor);
        std::copy(origin.begin(), origin.end(), t.origin);
        t.angles[1] = actorYaw + spin;
        t.angles[2] = float(actor_bank(actor.id));
        auto model = actor_model(t);
        for (int r = 0; r < 3; r++) {
            model[r] *= 1 - squash * .5f;
            model[4 + r] *= 1 - squash * .5f;
            model[8 + r] *= 1 + squash;
        }
        const auto source = ghost_source_of(actor);
        BindOptions options;
        options.material = source == native_render::GhostSource::none ? PlayerMaterial::solid : PlayerMaterial::ghost;
        options.opacity = std::clamp(actor.opacity, 0.f, 1.f);
        options.glow = actor.playerGlow ? &*actor.playerGlow : nullptr;
        const auto &actorProgram = bind(l, projection, model, eye, seconds, options);
        const auto &motion = actorActions[actor.id].accessory;
        const float capy[4] = {motion.alert, motion.squash, motion.lean, float(seconds)};
        gl.Uniform4fv(actorProgram.capybara, 1, capy);
        gl.Uniform1f(actorProgram.propellerAngle, float(motion.angle));
        const auto &tail = actorActions[actor.id].ponytail;
        const float ponytail[4] = {float(tail.pitch), float(tail.side), l.hairLength, l.back.ponytail_rest};
        gl.Uniform4fv(actorProgram.ponytail, 1, ponytail);
        if (l.sprungHair) {
            const auto &hair = actorActions[actor.id].hair;
            const float sway[4] = {float(hair.loose[0]), float(hair.loose[1]), float(hair.loose[2]), l.sprungLength};
            const float flex[4] = {float(hair.stiff[0]), float(hair.stiff[1]), float(hair.stiff[2]), l.hairRests};
            gl.Uniform4fv(actorProgram.hairSway, 1, sway);
            gl.Uniform4fv(actorProgram.hairFlex, 1, flex);
        }
        if (l.back.kind != native_back::Kind::none) back_motion_uniforms(actorProgram, &actorActions[actor.id].back);
        world_body_uniforms(actorProgram, origin.data());
        constexpr float chest_units = 40;
        const float chest[3] = {origin[0], origin[1], origin[2] + chest_units};
        const bool solid = source == native_render::GhostSource::none;
        world_light_uniforms(actorProgram, actor.id, chest, seconds, 1, solid);
        if (source != native_render::GhostSource::none) ghost_uniforms(actorProgram, actor, source);
        const auto visibleParts = parts_for(actor, l);
        // PlayerModel.setAway compares distance times tan(fov / 2) so zooming restores the chain.
        const std::string *hidden = nullptr;
        if (l.wornItem && l.worn == "wear-chain" && !(actor.playerGlow && actor.playerGlow->enabled)) {
            const float distance = std::hypot(eye[0] - origin[0], eye[1] - origin[1], eye[2] - origin[2]);
            const float cot = std::hypot(projection[1], projection[5], projection[9]);
            if (distance > chainAway * cot) hidden = &l.wornItem->mesh;
        }
        const auto wire = solid ? l.wire : design::WireLook{};
        gl.Enable(GL_DEPTH_TEST);
        gl.Disable(GL_CULL_FACE);
        gl.DepthFunc(GL_LEQUAL);
        if (showGlow && actor.playerGlow && actor.playerGlow->enabled && actor.opacity >= .999f) {
            const float distance = std::hypot(std::hypot(eye[0] - origin[0], eye[1] - origin[1]), eye[2] - origin[2]);
            gl.Uniform2f(actorProgram.glowNearFade, 14, 60);
            gl.Uniform1f(actorProgram.glowDistance, native_render::glow_distance(distance));
            const float top[3] = {origin[0], origin[1], origin[2] + 64};
            const auto feet = native_render::to_web_space(origin.data()), head = native_render::to_web_space(top);
            gl.Uniform3fv(actorProgram.glowAxisA, 1, feet.data());
            gl.Uniform3fv(actorProgram.glowAxisB, 1, head.data());
            draw_glow(visibleParts, actorProgram, actor.playerGlow->aura && distance < 650, 1, wire);
        }
        if (actor.opacity < 1) {
            gl.ColorMask(GL_FALSE, GL_FALSE, GL_FALSE, GL_FALSE);
            gl.Disable(GL_BLEND);
            gl.DepthMask(GL_TRUE);
            for (const auto &part : visibleParts)
                if (!hidden || part != *hidden) mesh(part, 1, wire);
            gl.ColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
            gl.Enable(GL_BLEND);
            gl.BlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
            gl.DepthMask(GL_FALSE);
        } else {
            gl.Disable(GL_BLEND);
            gl.DepthMask(GL_TRUE);
        }
        for (const auto &part : visibleParts)
            if (!hidden || part != *hidden) mesh(part, 1, wire);
        draw_lines(visibleParts, wire, projection, model);
        gl.DepthMask(GL_TRUE);
        gl.Disable(GL_BLEND);
    }

    void
    draw(int width,
         int height,
         const BhSnapshot &snapshot,
         uint32_t active,
         uint32_t flags,
         bool shot,
         uint32_t mode,
         double seconds,
         const BhWeaponReport *report = nullptr,
         bool presentationEvent = false) {
        if (active >= weapons.size() || !active) return;
        const Entry *entry = first_person_entry(active);
        if (!entry) return;
        if (report) gunSilenced = report->silencer != 0;
        auto input = first_person_input(snapshot, active, seconds, report, *entry);
        input.flags = flags;
        input.shot = shot;
        input.attack_mode = mode;
        input.presentation_event = presentationEvent;
        const auto &out = firstPerson->frame(input, inspectCueQueue);
        step_first_person_robe(snapshot, seconds);
        if (active == 1) step_live_hilt(snapshot);
        const auto &velocity = snapshot.player.velocity;
        firstPersonVelocity = {velocity[0], velocity[1], velocity[2]};
        if (shot && active > 1) gunFlashStarted = seconds;
        gl.Enable(GL_DEPTH_TEST);
        gl.DepthMask(GL_TRUE);
        gl.Disable(GL_BLEND);
        gl.Disable(GL_CULL_FACE);
        for (size_t i = 0; i < out.count; i++)
            draw_layer(out.layers[i], width, height, seconds, i + 1 == out.count && active > 1);
    }

private:
    // Holds the weapon still for one preview draw.
    struct PreviewScope {
        bool &flag;

        explicit PreviewScope(bool &value) : flag(value) { flag = true; }

        ~PreviewScope() { flag = false; }
    };

    bool gunSilenced = false;
    std::string firstPersonKnife, firstPersonGlove;

    // The rig entry of the weapon in hand, its name rebuilt only when the weapon or the loadout changes.
    const Entry *first_person_entry(uint32_t active) {
        if (active != firstPersonWeapon || firstPersonKnife != equipped.knife || firstPersonGlove != equipped.glove) {
            firstPersonWeapon = active;
            firstPersonKnife = equipped.knife;
            firstPersonGlove = equipped.glove;
            firstPersonEntry = active == 1 ? "knife:" + equipped.knife + ":" + equipped.glove
                                           : "gun:" + weapons[active] + ":" + equipped.glove;
        }
        const auto at = entries.find(firstPersonEntry);
        return at == entries.end() ? nullptr : &at->second;
    }

    native_vm::FirstPersonInput first_person_input(
            const BhSnapshot &snapshot,
            uint32_t active,
            double seconds,
            const BhWeaponReport *report,
            const Entry &entry
    ) const {
        native_vm::FirstPersonInput in;
        in.seconds = seconds;
        in.weapon = active;
        in.entry = &entry;
        in.entry_name = firstPersonEntry;
        in.item = active == 1 ? std::string_view(equipped.knife) : std::string_view(weapons[active]);
        in.tick = snapshot.player.tick;
        if (report) {
            in.has_report = true;
            in.silenced = report->silencer != 0;
            in.rounds = report->clip;
            in.reload_ticks = report->reload_ticks;
        }
        const auto &player = snapshot.player;
        in.movement.velocity = {player.velocity[0], player.velocity[1], player.velocity[2]};
        in.movement.grounded = player.grounded != 0;
        in.movement.view_offset_z = player.view_offset_z;
        in.movement.yaw = viewYaw;
        in.movement.pitch = viewPitch;
        in.feel = !previewing;
        in.bob = bobScale;
        in.sway = swayScale;
        in.motion = motionScale;
        in.quiet_inspect = quietInspect;
        return in;
    }

    // The viewmodel camera: its own FOV (horizontal at 4:3, Hor+), narrowed by a gun shot's kick.
    native::Matrix viewmodel_projection(int width, int height, double fov_scale) const {
        constexpr double four_by_three_height = .75;
        constexpr float depth_scale = -1.00376f, depth_offset = -1.50282f;
        const double half_horizontal = fov * native::radians * .5;
        const double vertical = 2 * std::atan(std::tan(half_horizontal) * four_by_three_height) * fov_scale;
        const float cot = float(1 / std::tan(vertical * .5));
        const native::Matrix perspective = {
                cot / (float(width) / height), 0, 0, 0, 0, cot, 0, 0, 0, 0, depth_scale, -1, 0, 0, depth_offset, 0
        };
        const native::Matrix source_view = {0, 0, -1, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1};
        return native::multiply(perspective, source_view);
    }

    // The layer's 3x4 with the viewmodel offset (CS:GO viewmodel_offset_x / y / z in view space, x outward for either
    // hand), as the website's root matrix.
    native_vm::Matrix34 placed(const native_vm::Matrix34 &view) const {
        auto out = view;
        out[3] += offsetY;
        out[7] += leftHand ? offsetX : -offsetX;
        out[11] += offsetZ;
        return out;
    }

    static native::Matrix to_matrix(const native_vm::Matrix34 &m) {
        return {m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, m[3], m[7], m[11], 1};
    }

    void upload_pose(size_t bone_count) {
        bones->upload(layerPose.data(), bone_count * BonesRing<Gl>::floats_per_bone);
    }

    void draw_layer(const native_vm::ViewmodelLayer &layer, int width, int height, double seconds, bool flash) {
        layerPose.assign(layer.pose->begin(), layer.pose->end());
        if (!layer.gun && spinner.spins(equipped.knife))
            native_render::turn_spinner(layerPose, spinner, native_render::whirl_idle_degrees(spinner, seconds));
        upload_pose(layer.entry->bones);
        gl.Clear(GL_DEPTH_BUFFER_BIT);
        const auto projection = viewmodel_projection(width, height, layer.fov_scale);
        const auto view = placed(layer.view);
        BhTransform turn{};
        turn.angles[1] = previewYaw;
        turn.angles[0] = previewPitch;
        const float eye[3] = {};
        BindOptions options;
        options.surface = &layer.entry->meshes.back();
        options.material = layer.gun ? PlayerMaterial::gun : PlayerMaterial::solid;
        // First-person detail shading (finishes/detail.ts VM_DETAIL), as the website's viewmodels compile.
        options.detail = true;
        options.mirror = leftHand ? -1.f : 1.f;
        options.glow = firstPersonGlow && localGlow ? &*localGlow : nullptr;
        const auto model = native::multiply(native::model_matrix(turn), to_matrix(view));
        const auto &handsProgram = bind(equipped, projection, model, eye, seconds, options);
        world_light_uniforms(handsProgram, eye_light_key, worldLook.eye.data(), seconds, worldLook.exposure, true);
        gl.FrontFace(leftHand ? GL_CW : GL_CCW);
        for (const auto &part : layer.entry->meshes)
            mesh(part, 1, equipped.wire);
        if (showGlow && firstPersonGlow && localGlow && localGlow->enabled)
            draw_glow(layer.entry->meshes, handsProgram, localGlow->aura, .2f, equipped.wire);
        draw_lines(layer.entry->meshes, equipped.wire, projection, model, options.mirror);
        draw_blocks(layer.entry->meshes.back(), projection, model, eye, layer.gun, seconds, &layer);
        draw_stones(layer.entry->meshes.back(), projection, model, eye, seconds, &layer);
        if (first_person_robe_worn()) draw_first_person_robe(projection, model, seconds, options);
        if (!layer.gun) draw_live_hilt(projection, model, seconds);
        if (!layer.gun) draw_first_person_charm(layer, projection, native::model_matrix(turn), seconds, options);
        gl.FrontFace(GL_CCW);
        if (flash) draw_muzzle_flash(projection, view, seconds);
    }

    // The Robe's sleeves on the forearms (viewmodel/robe-sleeves.ts): one more mesh on the hands' skeleton, in the
    // solid material, only while the Robe is worn and Settings -> First person -> Robe sleeves is on.
    bool first_person_robe_worn() const {
        return showFirstPersonRobe && !equipped.wire.sleeves && equipped.back.kind == native_back::Kind::robe
               && meshes.count(first_person_robe);
    }

    void draw_first_person_robe(
            const native::Matrix &projection, const native::Matrix &model, double seconds, BindOptions options
    ) {
        const float eye[3] = {};
        options.material = PlayerMaterial::solid;
        options.glow = nullptr;
        const auto &program = bind(equipped, projection, model, eye, seconds, options);
        world_light_uniforms(program, eye_light_key, worldLook.eye.data(), seconds, worldLook.exposure, true);
        const auto &uniform = metadata.at("backs").at("firstPersonRobe");
        const float robe[4] = {
                float(equipped.back.options.robe_pattern),
                uniform.at(1).get<float>(),
                uniform.at(2).get<float>(),
                uniform.at(3).get<float>()
        };
        gl.Uniform4fv(program.robe, 1, robe);
        const auto lag = firstPersonSleeves.uniform();
        gl.Uniform4fv(program.robeLeft, 1, lag.data());
        gl.Uniform4fv(program.robeRight, 1, lag.data());
        mesh(first_person_robe);
    }

    // The sleeves' lag behind the view's turns and strafes, once per drawn frame.
    void step_first_person_robe(const BhSnapshot &snapshot, double seconds) {
        if (!first_person_robe_worn()) {
            firstPersonSleeves = {};
            return;
        }
        const double dt =
                firstPersonSleevesAt < 0 || seconds < firstPersonSleevesAt ? 0 : seconds - firstPersonSleevesAt;
        firstPersonSleevesAt = seconds;
        const auto &v = snapshot.player.velocity;
        constexpr double sway_cap = 1.5;
        firstPersonSleeves.update(
                dt, {v[0], v[1], v[2]}, viewYaw, std::min(double(swayScale), sway_cap) * motionScale, leftHand
        );
    }

    // A living hilt follows the knife in hand: set with the loadout, stepped on the viewmodel's own clock and input.
    void step_live_hilt(const BhSnapshot &snapshot) {
        if (!liveHilt) return;
        liveHilt->set(equipped.hiltId, equipped.knife);
        if (!liveHilt->active()) return;
        const auto &clock = firstPerson->frame_clock();
        const auto &player = snapshot.player;
        native_hilt::FrameInput in;
        in.dt = clock.dt;
        in.clock = clock.clock;
        in.play.velocity = {player.velocity[0], player.velocity[1], player.velocity[2]};
        in.play.grounded = player.grounded != 0;
        in.play.landed = clock.landed;
        in.play.yaw_degrees = viewYaw;
        in.inspecting = firstPerson->inspecting();
        // Potato and reduced motion hold the still pose (index.ts: cosmeticsStill or a motion scale under 1).
        in.still = cosmeticsTier == 0 || motionScale < 1;
        in.mirrored = leftHand;
        liveHilt->update(in);
    }

    void draw_live_hilt(const native::Matrix &projection, const native::Matrix &model, double seconds) {
        if (!liveHilt || !liveHilt->active()) return;
        native_hilt::DrawInput in;
        in.projection = projection;
        in.model = model;
        const size_t knife = size_t(previewKnifeRig.knife_handle) * 12;
        if (knife + 12 <= layerPose.size())
            std::copy(layerPose.begin() + long(knife), layerPose.begin() + long(knife + 12), in.knife_skin.begin());
        in.mirror = leftHand ? -1.f : 1.f;
        in.cosmetics_tier = cosmeticsTier;
        in.reflection_unit = reflection_unit;
        if (worldLook.active)
            in.map_light =
                    modelLight.light(groundCore, eye_light_key, worldLook.eye.data(), seconds, worldLook.exposure);
        liveHilt->draw(in);
    }

    // The knife's idle at rest (its first frame: the website's rest pose for a charm's fit), or none.
    std::span<const float> rest_skins(const Entry &entry) const {
        const Clip *idle = clip(entry, "idle");
        if (!idle) return {};
        return {modelData->poses(idle->offset), entry.bones * 12};
    }

    std::optional<native_charm::MeshView> charm_mesh_view(const std::string &name) const {
        const auto found = meshes.find(name);
        if (found == meshes.end()) return std::nullopt;
        const auto &m = found->second;
        native_charm::MeshView view;
        view.vertices = modelData->mesh(m.offset);
        view.stride = vertex_floats;
        view.indices.resize(m.indices);
        if (m.indices) std::memcpy(view.indices.data(), modelData->mesh(m.indexOffset).data(), m.indices * 4);
        return view;
    }

    // Fit the cord and upload its hardware with the loadout. A gun-to-knife switch must only
    // step the six bones, even on the first frame the medal comes into view.
    void prepare_charm(const Entry &entry) {
        firstPersonCharm->hold(
                equipped.knife,
                equipped.hiltId,
                equipped.glove,
                rest_skins(entry),
                previewKnifeRig.bind,
                previewKnifeRig.knife_handle,
                previewKnifeBones,
                [&](const std::string &name) { return charm_mesh_view(name); },
                [&](const std::string &hilt, const std::string &knife) {
                    return liveHilt ? liveHilt->lit_corners(hilt, knife) : std::vector<float>{};
                }
        );
        upload_mesh(firstPersonCharm->charm_def()->mesh);
        if (!firstPersonCharm->mount_mesh().empty()) upload_mesh(firstPersonCharm->mount_mesh());
    }

    // The charm swung from the knife as drawn this frame, then drawn in the knife's material on its own six bones.
    void draw_first_person_charm(
            const native_vm::ViewmodelLayer &layer,
            const native::Matrix &projection,
            const native::Matrix &turn,
            double seconds,
            BindOptions options
    ) {
        if (!firstPersonCharm || !firstPersonCharm->charm_def()) return;
        step_first_person_charm(layer);
        if (!firstPersonCharm->shown()) return;
        options.mirror = 1;
        options.offset = {};
        options.glow = nullptr;
        options.poseTexture = charm_bones_texture();
        const float eye[3] = {};
        const auto &program = bind(equipped, projection, turn, eye, seconds, options);
        world_light_uniforms(program, eye_light_key, worldLook.eye.data(), seconds, worldLook.exposure, true);
        mesh(firstPersonCharm->charm_def()->mesh);
        if (!firstPersonCharm->mount_mesh().empty()) mesh(firstPersonCharm->mount_mesh());
        gl.ActiveTexture(GL_TEXTURE0);
        gl.BindTexture(GL_TEXTURE_2D, bones->current());
    }

    void step_first_person_charm(const native_vm::ViewmodelLayer &layer) {
        const auto &skins = *layer.pose;
        const auto &bind = previewKnifeRig.bind;
        const size_t bones = std::min(skins.size(), bind.size()) / 12;
        charmModelBones.resize(bones * 12);
        // The website's charm reads the posed bones in model space: skinning matrix times bind.
        for (size_t b = 0; b < bones; b++) {
            const auto world = native_charm::rig_detail::concat(skins.data() + b * 12, bind.data() + b * 12);
            std::copy(world.begin(), world.end(), charmModelBones.begin() + long(b * 12));
        }
        const auto &clock = firstPerson->frame_clock();
        native_charm::Frame f;
        f.dt = clock.dt;
        f.clock = clock.clock;
        f.velocity = firstPersonVelocity;
        f.yaw = viewYaw;
        f.pitch = viewPitch;
        f.bones = &charmModelBones;
        std::copy(layer.view.begin(), layer.view.end(), f.view.begin());
        f.offset = {offsetY, leftHand ? offsetX : -offsetX, offsetZ};
        f.left = leftHand;
        f.knife_bone = previewKnifeRig.knife_handle;
        firstPersonCharm->update(f);
    }

    // The charm's bones as the player programs read them: three rows of a 3x4 per bone.
    GLuint charm_bones_texture() {
        const auto &bones = firstPersonCharm->bones();
        std::array<float, native_charm::bone_count * 12> rows{};
        for (size_t b = 0; b < native_charm::bone_count; b++)
            for (size_t r = 0; r < 3; r++)
                for (size_t c = 0; c < 4; c++)
                    rows[b * 12 + r * 4 + c] = bones[b * 16 + c * 4 + r];
        gl.ActiveTexture(GL_TEXTURE0);
        gl.BindTexture(GL_TEXTURE_2D, charmBonesTexture);
        gl.TexImage2D(
                GL_TEXTURE_2D, 0, GL_RGBA32F, 3, GLsizei(native_charm::bone_count), 0, GL_RGBA, GL_FLOAT, rows.data()
        );
        return charmBonesTexture;
    }

    // The shot's muzzle flash at the muzzle of the gun just drawn (its silencer's tip while it's on).
    void draw_muzzle_flash(const native::Matrix &projection, const native_vm::Matrix34 &view, double seconds) {
        constexpr double flash_seconds = .055;
        const double flashAge = seconds - gunFlashStarted;
        const auto &gun = weapons[firstPersonWeapon];
        if (flashAge < 0 || flashAge >= flash_seconds || !metadata.contains("gunMuzzles")
            || !metadata["gunMuzzles"].contains(gun))
            return;
        const auto &info = metadata["gunMuzzles"][gun];
        const bool quiet = gunSilenced && info.contains("silPoint");
        const auto &point = info[quiet ? "silPoint" : "point"];
        const size_t bone = size_t(info[quiet ? "silPart" : "part"].get<unsigned>()) * 12;
        if (bone + 11 >= layerPose.size()) return;
        std::array<float, 3> local{};
        for (int r = 0; r < 3; r++)
            local[r] = layerPose[bone + r * 4] * point[0].get<float>()
                       + layerPose[bone + r * 4 + 1] * point[1].get<float>()
                       + layerPose[bone + r * 4 + 2] * point[2].get<float>() + layerPose[bone + r * 4 + 3];
        local[1] *= leftHand ? -1.f : 1.f;
        native_render::Vec3 muzzle{};
        for (int r = 0; r < 3; r++)
            muzzle[r] =
                    view[r * 4] * local[0] + view[r * 4 + 1] * local[1] + view[r * 4 + 2] * local[2] + view[r * 4 + 3];
        const float fade = float(1 - flashAge / flash_seconds);
        gunFx->clear();
        gunFx->billboard(
                muzzle,
                quiet ? 1.2f : 2.2f,
                quiet ? std::array<float, 4>{.6f, .65f, .7f, fade * .25f}
                      : std::array<float, 4>{1, .64f, .15f, fade * .95f},
                {0, 1, 0},
                {0, 0, 1}
        );
        const float eye[3] = {};
        gunFx->draw(projection, eye);
    }
};
