#pragma once
#include "renderer.hpp"
#include "ui_sheet.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

// Everything the game draws over the world, in screen pixels: rounded shapes, hairline borders, gradients, soft
// shadows, rings, pictures, sparks, glows and text are one shader and one instanced draw, in the order they were added.
namespace native {

// A letter of a line that has been laid out.
struct UiPlacedLetter {
    uint32_t cell;
    float x;
    // Where the letter starts on the line and how far it goes, for colours that run along it.
    float along;
    float advance;
};

enum class UiPicture : uint8_t { marks, avatars, medals };

namespace ui_detail {
enum class Kind : uint8_t {
    solid,
    shape,
    shadow,
    letter,
    letter_shadow,
    marks,
    avatar,
    ring,
    medal,
    shard,
    glow,
    rays
};

struct Instance {
    std::array<float, 4> box;
    std::array<float, 4> extra;
    std::array<uint32_t, 4> ink;
    uint32_t edge;
    uint32_t kind;
    std::array<float, 4> clip;
    std::array<float, 2> fade;
};

static_assert(sizeof(Instance) == 80);

// A large shape is drawn in parts: its rim with rounded corners, line and soft edges, its middle as a plain box. A
// shadow leaves its middle out. On a panel that fills the screen the shader's work is then along the edges only.
enum class Part : uint8_t { whole, top, right, bottom, left };

inline constexpr std::array rim_parts = {Part::top, Part::right, Part::bottom, Part::left};

inline uint32_t pack(const UiColor &color, float opacity = 1) {
    const auto byte = [](float value) {
        return uint32_t(std::clamp(value, 0.f, 1.f) * 255 + .5f);
    };
    return byte(color[0]) | byte(color[1]) << 8 | byte(color[2]) << 16 | byte(color[3] * opacity) << 24;
}

inline constexpr const char *vertex_shader = R"(#version 330 core
layout(location=0) in vec4 box;
layout(location=1) in vec4 extra;
layout(location=2) in vec4 ink0;
layout(location=3) in vec4 ink1;
layout(location=4) in vec4 ink2;
layout(location=5) in vec4 ink3;
layout(location=6) in vec4 edge;
layout(location=7) in vec4 kind;
layout(location=8) in vec4 clip;
layout(location=9) in vec2 fade;
uniform vec3 viewport;
flat out vec4 part_box;
flat out vec4 part_extra;
flat out vec4 part_edge;
flat out vec4 part_clip;
flat out vec3 part_kind;
out vec4 ink;
out vec2 at;
out vec2 uv;
// The rim between two boxes: the whole width at the top and bottom, what is left at the sides.
vec4 rim(vec4 outer, vec4 inner, int part) {
    if (part == 1) return vec4(outer.xyz, inner.y);
    if (part == 2) return vec4(inner.z, inner.y, outer.z, inner.w);
    if (part == 3) return vec4(outer.x, inner.w, outer.zw);
    return vec4(outer.x, inner.y, inner.x, inner.w);
}
vec4 grown(vec4 area, float by) {
    return area + vec4(-by, -by, by, by);
}
void main() {
    // The two triangles share the first and third corner.
    int corner = int[4](1, 0, 2, 3)[gl_VertexID];
    vec2 side = vec2(corner == 1 || corner == 2, corner >= 2);
    int shape = int(kind.x + .5);
    if (shape == 0) {
        at = corner == 0 ? box.xy : corner == 1 ? box.zw : corner == 2 ? extra.xy : extra.zw;
        uv = vec2(0);
    } else if (shape == 8 || shape == 9) {
        // Turned about its middle: extra has the cosine and sine, then a medal's cell or a shard's half size.
        vec2 half_size = shape == 8 ? (box.zw - box.xy) * .5 : extra.zw + 1.;
        vec2 from = (side * 2. - 1.) * half_size;
        at = (box.xy + box.zw) * .5 + vec2(from.x * extra.x - from.y * extra.y, from.x * extra.y + from.y * extra.x);
        uv = shape == 8 ? (vec2(mod(extra.z, 3.), floor(extra.z / 3.)) + side) / vec2(3., 2.) : from;
    } else {
        vec4 area = box;
        int part = int(kind.y + .5);
        if (shape == 1) {
            area = grown(box, 1.);
            if (part > 0) area = rim(area, grown(box, -extra.z), part);
        } else if (shape == 2) {
            vec4 hole = grown(box, -extra.w);
            area = grown(box, extra.y * 2.5 - extra.x) + vec4(0, extra.z, 0, extra.z);
            area = rim(vec4(min(area.xy, hole.xy), max(area.zw, hole.zw)), hole, part);
        } else if (shape == 7) {
            area = grown(box, 1.);
        }
        at = mix(area.xy, area.zw, side);
        uv = mix(extra.xy, extra.zw, side);
    }
    ink = corner == 0 ? ink0 : corner == 1 ? ink1 : corner == 2 ? ink2 : ink3;
    part_box = box;
    part_extra = extra;
    part_edge = edge;
    part_clip = clip;
    part_kind = vec3(kind.x, fade);
    gl_Position = vec4(at.x / viewport.x * 2. - 1., 1. - at.y / viewport.y * 2., 0, 1);
})";

// Colours leave the shader premultiplied. Gradients and shadows get half a step of noise, which hides their bands.
inline constexpr const char *fragment_shader = R"(#version 330 core
flat in vec4 part_box;
flat in vec4 part_extra;
flat in vec4 part_edge;
flat in vec4 part_clip;
flat in vec3 part_kind;
in vec4 ink;
in vec2 at;
in vec2 uv;
uniform sampler2D letters;
uniform sampler2D marks;
uniform sampler2D avatars;
uniform sampler2D medals;
out vec4 color;
float rounded(vec2 point, vec2 half_size, float radius) {
    vec2 q = abs(point) - half_size + radius;
    return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - radius;
}
vec2 normal_sum(vec2 x) {
    vec2 s = sign(x), a = abs(x);
    vec2 t = 1. + (.278393 + (.230389 + (.000972 + .078108 * a) * a) * a) * a;
    t *= t;
    return s - s / (t * t);
}
float noise() {
    return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
}
void main() {
    int shape = int(part_kind.x + .5);
    float cover = 1.;
    if (part_clip.x > -9e4) {
        vec2 low = clamp(at - part_clip.xy + .5, 0., 1.), high = clamp(part_clip.zw - at + .5, 0., 1.);
        cover = low.x * low.y * high.x * high.y;
        if (part_kind.y > 0.) cover *= smoothstep(0., part_kind.y, at.y - part_clip.y);
        if (part_kind.z > 0.) cover *= smoothstep(0., part_kind.z, part_clip.w - at.y);
        if (cover <= 0.) discard;
    }
    if (shape == 3) {
        cover *= textureLod(letters, uv, 0.).r;
        color = vec4(ink.rgb, 1.) * (ink.a * cover);
    } else if (shape == 4) {
        cover *= textureLod(letters, uv, 0.).g;
        color = vec4(ink.rgb, 1.) * (ink.a * cover);
    } else if (shape == 0) {
        color = vec4(ink.rgb, 1.) * (ink.a * cover);
    } else if (shape == 1) {
        vec2 half_size = (part_box.zw - part_box.xy) * .5;
        float edge = rounded(at - part_box.xy - half_size, half_size, part_extra.x);
        float inside = clamp(.5 - edge, 0., 1.);
        if (part_extra.w > 0.) cover *= smoothstep(0., part_extra.w, min(at.x - part_box.x, part_box.z - at.x));
        float within = part_extra.y > 0. ? clamp(.5 - edge - part_extra.y, 0., 1.) : 1.;
        vec4 fill = vec4(ink.rgb, 1.) * ink.a;
        // The line lies on the fill, so a faint one tints the panel instead of cutting a hole in it.
        vec4 line = vec4(part_edge.rgb, 1.) * part_edge.a;
        line += fill * (1. - line.a);
        color = mix(line, fill, within) * (inside * cover);
        color.rgb += noise() / 255. * color.a;
    } else if (shape == 2) {
        // A blurred box, exact apart from its corner radius, which the blur hides.
        float inset = part_extra.x, drop = part_extra.z;
        vec4 blurred = part_box + vec4(inset, inset + drop, -inset, drop - inset);
        vec2 low = normal_sum((at - blurred.xy) / (part_extra.y * 1.41421356));
        vec2 high = normal_sum((at - blurred.zw) / (part_extra.y * 1.41421356));
        vec2 sum = (low - high) * .5;
        vec2 half_size = (part_box.zw - part_box.xy) * .5;
        float edge = rounded(at - part_box.xy - half_size, half_size, part_edge.r * 255.);
        cover *= clamp(.5 + edge, 0., 1.);
        float alpha = (ink.a * sum.x * sum.y + noise() / 255.) * cover;
        color = vec4(ink.rgb, 1.) * max(alpha, 0.);
    } else if (shape == 5) {
        vec4 picture = textureLod(marks, uv, 0.) * ink;
        color = vec4(picture.rgb, 1.) * (picture.a * cover);
    } else if (shape == 6) {
        vec2 half_size = (part_box.zw - part_box.xy) * .5;
        float edge = rounded(at - part_box.xy - half_size, half_size, part_edge.r * 255.);
        vec4 picture = texture(avatars, uv) * ink;
        color = vec4(picture.rgb, 1.) * (picture.a * cover * clamp(.5 - edge, 0., 1.));
    } else if (shape == 8) {
        // The sheet's colours are already multiplied by their opacity.
        color = texture(medals, uv) * (ink.a * cover);
    } else if (shape == 9) {
        float edge = (dot(abs(uv), 1. / part_extra.zw) - 1.) / length(1. / part_extra.zw);
        color = vec4(ink.rgb, 1.) * (ink.a * cover * clamp(.5 - edge, 0., 1.));
    } else if (shape == 10) {
        // From the middle's colour over another one at extra.x to nothing at the rim.
        float out_from = length((at - (part_box.xy + part_box.zw) * .5) / (part_box.zw - part_box.xy)) * 2.;
        vec4 middle = vec4(part_edge.rgb, 1.) * part_edge.a, second = vec4(ink.rgb, 1.) * ink.a;
        float stop = part_extra.x;
        color = out_from < stop ? mix(middle, second, out_from / stop)
                                : second * max(0., 1. - (out_from - stop) / max(1. - stop, .001));
        color = max(color + noise() / 255. * step(.001, color.a), 0.) * cover;
    } else if (shape == 11) {
        // Beams of light: extra is the first one's angle, how far apart they are, how wide, and where they start to fade.
        vec2 from = at - (part_box.xy + part_box.zw) * .5;
        float radius = length(from), reach = (part_box.z - part_box.x) * .5;
        float beam = mod(atan(from.x, -from.y) - part_extra.x, part_extra.y);
        float side = clamp(min(beam, part_extra.z - beam) * radius + .5, 0., 1.);
        float fade = 1. - clamp((radius / reach - part_extra.w) / (.95 - part_extra.w), 0., 1.);
        color = vec4(ink.rgb, 1.) * (ink.a * cover * side * fade);
    } else {
        // A ring from the top, clockwise: extra is radius, thickness, start and end in turns.
        vec2 from = at - (part_box.xy + part_box.zw) * .5;
        float outside = abs(length(from) - part_extra.x) - part_extra.y * .5;
        float turn = fract(atan(from.x, -from.y) / 6.28318531 - part_extra.z);
        float sweep = part_extra.w - part_extra.z;
        float pixels = 6.28318531 * max(part_extra.x, 1.);
        float ends = sweep >= 1. ? 1. : clamp(min(turn, sweep - turn) * pixels + .5, 0., 1.);
        color = vec4(ink.rgb, 1.) * (ink.a * cover * ends * clamp(.5 - outside, 0., 1.));
    }
})";
}  // namespace ui_detail

class UiCanvas {
public:
    explicit UiCanvas(Gl &gl) : gl_(gl), sheet_(gl) {
        using ui_detail::Instance;
        program_ = link_program(gl, ui_detail::vertex_shader, ui_detail::fragment_shader);
        viewport_location_ = gl.GetUniformLocation(program_, "viewport");
        const std::array<const char *, 4> samplers = {"letters", "marks", "avatars", "medals"};
        gl.UseProgram(program_);
        for (size_t i = 0; i < samplers.size(); ++i)
            gl.Uniform1i(gl.GetUniformLocation(program_, samplers[i]), GLint(i));
        gl.GenVertexArrays(1, &vertex_array_);
        gl.BindVertexArray(vertex_array_);
        gl.GenBuffers(1, &buffer_);
        gl.BindBuffer(GL_ARRAY_BUFFER, buffer_);
        const auto floats = [&](GLuint location, GLint count, size_t offset) {
            attribute(location, count, GL_FLOAT, GL_FALSE, offset);
        };
        floats(0, 4, offsetof(Instance, box));
        floats(1, 4, offsetof(Instance, extra));
        for (GLuint corner = 0; corner < 4; ++corner)
            attribute(2 + corner, 4, GL_UNSIGNED_BYTE, GL_TRUE, offsetof(Instance, ink) + corner * sizeof(uint32_t));
        attribute(6, 4, GL_UNSIGNED_BYTE, GL_TRUE, offsetof(Instance, edge));
        attribute(7, 4, GL_UNSIGNED_BYTE, GL_FALSE, offsetof(Instance, kind));
        floats(8, 4, offsetof(Instance, clip));
        floats(9, 2, offsetof(Instance, fade));
        instances_.reserve(16 * 1024);
        clips_.reserve(16);
        poses_.reserve(16);
    }

    ~UiCanvas() {
        gl_.DeleteBuffers(1, &buffer_);
        gl_.DeleteVertexArrays(1, &vertex_array_);
        gl_.DeleteProgram(program_);
    }

    UiCanvas(const UiCanvas &) = delete;
    UiCanvas &operator=(const UiCanvas &) = delete;

    // Starts a picture of this size in pixels.
    void begin(int width, int height) {
        width_ = width;
        height_ = height;
        instances_.clear();
        clips_.clear();
        set_clip({});
        poses_.clear();
        placed_ = {};
    }

    // Until the matching pop_pose(), everything is drawn in this pose, inside the pose it sits in.
    void push_pose(const UiPose &pose) {
        poses_.push_back(placed_);
        Placement next;
        const float across = pose.scale * pose.wide, down = pose.scale * pose.tall;
        next.scale = placed_.scale * pose.scale;
        next.across = placed_.across * across;
        next.down = placed_.down * down;
        next.x = placed_.x + placed_.across * (pose.pivot_x * (1 - across) + pose.x);
        next.y = placed_.y + placed_.down * (pose.pivot_y * (1 - down) + pose.y);
        next.opacity = placed_.opacity * std::clamp(pose.opacity, 0.f, 1.f);
        placed_ = next;
    }

    void pop_pose() {
        if (poses_.empty()) return;
        placed_ = poses_.back();
        poses_.pop_back();
    }

    // Until the matching pop_clip(), nothing is drawn outside `box` or outside the clip it sits in.
    void push_clip(const UiRect &box, float fade_top = 0, float fade_bottom = 0) {
        clips_.push_back(clip_);
        const UiRect placed = moved(box);
        const float left = std::max(placed.x, clip_.box.x), top = std::max(placed.y, clip_.box.y);
        const float right = std::min(placed.right(), clip_.box.right());
        const float bottom = std::min(placed.bottom(), clip_.box.bottom());
        set_clip({{left, top, std::max(0.f, right - left), std::max(0.f, bottom - top)}, fade_top, fade_bottom});
    }

    void pop_clip() {
        if (clips_.empty()) return;
        set_clip(clips_.back());
        clips_.pop_back();
    }

    // Four corners in order round the shape, each with its colour. Its edges fall on whole pixels.
    void solid(const std::array<std::array<float, 2>, 4> &points, const std::array<UiColor, 4> &colors) {
        add_solid({moved(points[0]), moved(points[1]), moved(points[2]), moved(points[3])}, colors);
    }

    void rect(const UiRect &box, const UiColor &color) {
        if (color[3] <= 0 || hidden(box)) return;
        solid({{{box.x, box.y}, {box.right(), box.y}, {box.right(), box.bottom()}, {box.x, box.bottom()}}},
              {color, color, color, color});
    }

    // Colours for the corners from the top left, clockwise.
    void gradient(const UiRect &box, const std::array<UiColor, 4> &colors, float radius = 0) {
        if (hidden(box)) return;
        auto *instance = add(ui_detail::Kind::shape);
        if (!instance) return;
        set_box(*instance, snapped(box));
        instance->extra = {radius * placed_.scale, 0, 0, 0};
        for (size_t i = 0; i < colors.size(); ++i)
            instance->ink[i] = ui_detail::pack(colors[i], placed_.opacity);
    }

    // A band that fades out over `ends` at its left and right.
    void band(const UiRect &box, const UiColor &color, float ends) {
        if (color[3] <= 0 || hidden(box)) return;
        auto *instance = add(ui_detail::Kind::shape);
        if (!instance) return;
        set_box(*instance, snapped(box));
        instance->extra = {0, 0, 0, ends * placed_.across};
        instance->ink.fill(ui_detail::pack(color, placed_.opacity));
    }

    void shape(const UiShape &shape) {
        if (hidden(shape.box) || (shape.fill[3] <= 0 && (shape.border <= 0 || shape.border_color[3] <= 0))) return;
        const UiRect box = snapped(shape.box);
        const float radius = std::min({shape.radius * placed_.scale, box.width / 2, box.height / 2});
        const float border = shape.border > 0 ? std::max(1.f, std::round(shape.border)) : 0;
        if (radius <= 0 && border <= 0 && on_pixels()) {
            add_box(box, shape.fill);
            return;
        }
        const float rim = std::ceil(std::max(radius, border)) + 1;
        const UiRect middle = box.inset(rim);
        if (std::min(middle.width, middle.height) <= 0 || middle.width * middle.height < smallest_middle_pixels) {
            add_shape(shape, box, radius, border, rim, ui_detail::Part::whole);
            return;
        }
        for (const auto part : ui_detail::rim_parts)
            add_shape(shape, box, radius, border, rim, part);
        if (shape.fill[3] > 0) add_box(middle, shape.fill);
    }

    // The shadow of a box with rounded corners.
    void shadow(const UiRect &box, float radius, const UiShadow &shadow) {
        if (shadow.color[3] <= 0 || box.width <= 0 || box.height <= 0) return;
        // How far a rounded corner stands in from the box's corner, as a part of its radius.
        constexpr float corner_depth = .3f;
        const UiRect placed = snapped(box);
        const float round = std::min({radius * placed_.scale, placed.width / 2, placed.height / 2});
        const float blur = std::max(shadow.blur * placed_.scale, .5f);
        for (const auto part : ui_detail::rim_parts) {
            auto *instance = add(ui_detail::Kind::shadow, part);
            if (!instance) return;
            set_box(*instance, placed);
            instance->extra = {
                    shadow.inset * placed_.scale, blur, shadow.drop * placed_.scale, std::ceil(round * corner_depth) + 1
            };
            instance->ink.fill(ui_detail::pack(shadow.color, placed_.opacity));
            instance->edge = uint32_t(std::clamp(round, 0.f, 255.f) + .5f);
        }
    }

    // An arc from the top, clockwise; `from` and `to` in turns.
    void ring(float x, float y, float radius, float thickness, float from, float to, const UiColor &color) {
        if (to <= from) return;
        auto *instance = add(ui_detail::Kind::ring);
        if (!instance) return;
        const float reach = radius + thickness;
        set_box(*instance, moved(UiRect{x - reach, y - reach, 2 * reach, 2 * reach}));
        instance->extra = {radius * placed_.scale, thickness * placed_.scale, from, to};
        instance->ink.fill(ui_detail::pack(color, placed_.opacity));
    }

    // A drawing from the medal sheet, turned clockwise about the middle of its box.
    void medal(const UiRect &box, unsigned cell, float radians, float opacity) {
        if (opacity <= 0) return;
        const UiRect placed = moved(box);
        if (outside_clip(turned_bounds(placed, placed.width, placed.height))) return;
        auto *instance = add(ui_detail::Kind::medal);
        if (!instance) return;
        set_box(*instance, placed);
        instance->extra = {std::cos(radians), std::sin(radians), float(cell), 0};
        instance->ink.fill(ui_detail::pack({1, 1, 1, opacity}, placed_.opacity));
    }

    // A pointed splinter: `length` from tip to tip, turned clockwise about its middle.
    void shard(float x, float y, float length, float width, float radians, const UiColor &color) {
        if (color[3] <= 0) return;
        const auto [centre_x, centre_y] = moved(std::array<float, 2>{x, y});
        const UiRect middle{centre_x, centre_y, 0, 0};
        const float half_length = length / 2 * placed_.scale, half_width = width / 2 * placed_.scale;
        if (outside_clip(turned_bounds(middle, 2 * half_length, 2 * half_length))) return;
        auto *instance = add(ui_detail::Kind::shard);
        if (!instance) return;
        set_box(*instance, middle);
        instance->extra = {std::cos(radians), std::sin(radians), std::max(half_length, .5f), std::max(half_width, .5f)};
        instance->ink.fill(ui_detail::pack(color, placed_.opacity));
    }

    // Light around a point: `middle` there, `second` at `stop` (0 to 1) of the way out, nothing at the box's edge.
    void glow(const UiRect &box, const UiColor &middle, const UiColor &second, float stop) {
        if (hidden(box)) return;
        auto *instance = add(ui_detail::Kind::glow);
        if (!instance) return;
        set_box(*instance, moved(box));
        instance->extra = {std::clamp(stop, .001f, 1.f), 0, 0, 0};
        instance->ink.fill(ui_detail::pack(second, placed_.opacity));
        instance->edge = ui_detail::pack(middle, placed_.opacity);
    }

    // Beams of light around a point, `width` radians wide and `apart` radians from each other.
    void rays(const UiRect &box, float radians, float apart, float width, const UiColor &color) {
        constexpr float fades_from = .15f;
        if (hidden(box)) return;
        auto *instance = add(ui_detail::Kind::rays);
        if (!instance) return;
        set_box(*instance, moved(box));
        instance->extra = {radians, apart, width, fades_from};
        instance->ink.fill(ui_detail::pack(color, placed_.opacity));
    }

    // Part of a picture sheet; `uv` is {left, top, right, bottom} from 0 to 1.
    void
    picture(UiPicture sheet, const UiRect &box, const std::array<float, 4> &uv, const UiColor &ink, float radius = 0) {
        if (ink[3] <= 0 || hidden(box)) return;
        const bool avatar = sheet == UiPicture::avatars;
        auto *instance = add(avatar ? ui_detail::Kind::avatar : ui_detail::Kind::marks);
        if (!instance) return;
        set_box(*instance, avatar ? snapped(box) : moved(box));
        instance->extra = uv;
        instance->ink.fill(ui_detail::pack(ink, placed_.opacity));
        instance->edge = uint32_t(std::clamp(radius * placed_.scale, 0.f, 255.f) + .5f);
    }

    // A colour as letters take it, in the pose of the moment.
    uint32_t ink(const UiColor &color) const { return ui_detail::pack(color, placed_.opacity); }

    // A letter whose cell sits at a whole pixel, its colour running from `left` to `right`.
    void letter(const UiCell &cell, float x, float y, uint32_t left, uint32_t right) {
        if (!cell.width) return;
        const UiRect box = moved({x + float(cell.left), y + float(cell.top), float(cell.width), float(cell.height)});
        if (outside_clip(box)) return;
        auto *instance = add(ui_detail::Kind::letter);
        if (!instance) return;
        set_box(*instance, box);
        instance->extra = texels(cell.x, cell.y, cell.width, cell.height);
        instance->ink = {left, right, right, left};
    }

    // A whole line in one colour.
    void letters(std::span<const UiPlacedLetter> line, float x, float y, uint32_t ink) {
        const float left = x * placed_.across + placed_.x, across = placed_.across, down = placed_.down;
        for (const auto &letter : line) {
            const UiCell &cell = sheet_.cell(letter.cell);
            const float from_x = left + (letter.x + float(cell.left)) * across;
            const float from_y = (y + float(cell.top)) * down + placed_.y;
            const UiRect box{from_x, from_y, float(cell.width) * across, float(cell.height) * down};
            if (!cell.width || outside_clip(box)) continue;
            auto *instance = add(ui_detail::Kind::letter);
            if (!instance) return;
            set_box(*instance, box);
            instance->extra = texels(cell.x, cell.y, cell.width, cell.height);
            instance->ink = {ink, ink, ink, ink};
        }
    }

    void letter_shadow(const UiCell &cell, float x, float y, uint32_t ink) {
        constexpr int margin = ui_sheet_margin;
        if (!cell.width) return;
        const UiRect box =
                moved({x + float(cell.left - margin),
                       y + float(cell.top - margin),
                       float(cell.width + 2 * margin),
                       float(cell.height + 2 * margin)});
        if (outside_clip(box)) return;
        auto *instance = add(ui_detail::Kind::letter_shadow);
        if (!instance) return;
        set_box(*instance, box);
        instance->extra = texels(cell.x - margin, cell.y - margin, cell.width + 2 * margin, cell.height + 2 * margin);
        instance->ink.fill(ink);
    }

    UiSheet &sheet() { return sheet_; }

    void set_picture(UiPicture sheet, GLuint texture) { pictures_[size_t(sheet)] = texture; }

    size_t instance_count() const { return instances_.size(); }

    // Draws what was added so far and leaves the canvas ready for more.
    void flush() {
        if (instances_.empty()) return;
        gl_.Disable(GL_DEPTH_TEST);
        gl_.DepthMask(GL_FALSE);
        gl_.Disable(GL_CULL_FACE);
        gl_.Enable(GL_BLEND);
        gl_.BlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
        gl_.UseProgram(program_);
        gl_.Uniform3f(viewport_location_, float(width_), float(height_), 0);
        for (size_t i = pictures_.size(); i-- > 0;) {
            gl_.ActiveTexture(GLenum(GL_TEXTURE1 + i));
            gl_.BindTexture(GL_TEXTURE_2D, pictures_[i]);
        }
        gl_.ActiveTexture(GL_TEXTURE0);
        gl_.BindTexture(GL_TEXTURE_2D, sheet_.texture());
        gl_.BindVertexArray(vertex_array_);
        gl_.BindBuffer(GL_ARRAY_BUFFER, buffer_);
        const auto bytes = GLsizeiptr(instances_.size() * sizeof(ui_detail::Instance));
        gl_.BufferData(GL_ARRAY_BUFFER, bytes, instances_.data(), GL_STREAM_DRAW);
        gl_.DrawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, GLsizei(instances_.size()));
        // The world is drawn with straight alpha.
        gl_.BlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
        gl_.DepthMask(GL_TRUE);
        gl_.Enable(GL_DEPTH_TEST);
        instances_.clear();
    }

private:
    Gl &gl_;
    UiSheet sheet_;
    GLuint program_ = 0;
    GLuint vertex_array_ = 0;
    GLuint buffer_ = 0;
    GLint viewport_location_ = -1;
    std::array<GLuint, 3> pictures_{};
    std::vector<ui_detail::Instance> instances_;
    std::vector<UiClip> clips_;
    UiClip clip_;
    std::array<float, 4> clip_edges_{};

    // Where drawing lands: scaled, then shifted.
    struct Placement {
        // For lengths that have no direction, such as a radius.
        float scale = 1;
        float across = 1;
        float down = 1;
        float x = 0;
        float y = 0;
        float opacity = 1;
    };

    std::vector<Placement> poses_;
    Placement placed_;
    int width_ = 0;
    int height_ = 0;

    void set_clip(const UiClip &clip) {
        clip_ = clip;
        clip_edges_ = {clip.box.x, clip.box.y, clip.box.right(), clip.box.bottom()};
    }

    void attribute(GLuint location, GLint count, GLenum type, GLboolean normalized, size_t offset) {
        gl_.EnableVertexAttribArray(location);
        gl_.VertexAttribPointer(
                location,
                count,
                type,
                normalized,
                GLsizei(sizeof(ui_detail::Instance)),
                reinterpret_cast<const void *>(offset)
        );
        gl_.VertexAttribDivisor(location, 1);
    }

    // A middle with fewer pixels isn't worth drawing by itself.
    static constexpr float smallest_middle_pixels = 128 * 128;

    void
    add_shape(const UiShape &shape, const UiRect &box, float radius, float border, float rim, ui_detail::Part part) {
        auto *instance = add(ui_detail::Kind::shape, part);
        if (!instance) return;
        set_box(*instance, box);
        instance->extra = {radius, border, rim, 0};
        instance->ink.fill(ui_detail::pack(shape.fill, placed_.opacity));
        instance->edge = ui_detail::pack(shape.border_color, placed_.opacity);
    }

    void add_solid(const std::array<std::array<float, 2>, 4> &placed, const std::array<UiColor, 4> &colors) {
        auto *instance = add(ui_detail::Kind::solid);
        if (!instance) return;
        instance->box = {placed[0][0], placed[0][1], placed[1][0], placed[1][1]};
        instance->extra = {placed[2][0], placed[2][1], placed[3][0], placed[3][1]};
        for (size_t i = 0; i < colors.size(); ++i)
            instance->ink[i] = ui_detail::pack(colors[i], placed_.opacity);
    }

    void add_box(const UiRect &box, const UiColor &color) {
        add_solid(
                {{{box.x, box.y}, {box.right(), box.y}, {box.right(), box.bottom()}, {box.x, box.bottom()}}},
                {color, color, color, color}
        );
    }

    // In a pose that keeps whole pixels whole, a plain box needs no soft edges.
    bool on_pixels() const {
        return placed_.across == 1 && placed_.down == 1 && placed_.x == std::floor(placed_.x)
               && placed_.y == std::floor(placed_.y);
    }

    ui_detail::Instance *add(ui_detail::Kind kind, ui_detail::Part part = ui_detail::Part::whole) {
        if (placed_.opacity <= 0) return nullptr;
        auto &instance = instances_.emplace_back();
        instance.edge = 0;
        instance.kind = uint32_t(kind) | uint32_t(part) << 8;
        instance.clip = clip_edges_;
        instance.fade = {clip_.fade_top, clip_.fade_bottom};
        return &instance;
    }

    std::array<float, 2> moved(const std::array<float, 2> &point) const {
        return {point[0] * placed_.across + placed_.x, point[1] * placed_.down + placed_.y};
    }

    UiRect moved(const UiRect &box) const {
        return {box.x * placed_.across + placed_.x,
                box.y * placed_.down + placed_.y,
                box.width * placed_.across,
                box.height * placed_.down};
    }

    // On whole pixels, so hairlines stay one pixel wide; a pose then moves the shape as one with its text.
    UiRect snapped(const UiRect &box) const {
        const float left = std::round(box.x), top = std::round(box.y);
        return moved(
                {left,
                 top,
                 std::max(1.f, std::round(box.right()) - left),
                 std::max(1.f, std::round(box.bottom()) - top)}
        );
    }

    // Wholly outside the clip: a long list only sends the rows that show.
    bool hidden(const UiRect &box) const { return outside_clip(moved(box)); }

    bool outside_clip(const UiRect &placed) const {
        return placed.right() <= clip_edges_[0] || placed.x >= clip_edges_[2] || placed.bottom() <= clip_edges_[1]
               || placed.y >= clip_edges_[3];
    }

    // What a turned thing can cover, whatever its angle.
    static UiRect turned_bounds(const UiRect &box, float width, float height) {
        const float reach = std::hypot(width, height) / 2;
        return {box.x + box.width / 2 - reach, box.y + box.height / 2 - reach, 2 * reach, 2 * reach};
    }

    static void set_box(ui_detail::Instance &instance, const UiRect &box) {
        instance.box = {box.x, box.y, box.right(), box.bottom()};
    }

    std::array<float, 4> texels(int x, int y, int width, int height) const {
        constexpr float across = 1.f / float(UiSheet::width_px);
        const float down = sheet_.texel_height();
        return {float(x) * across, float(y) * down, float(x + width) * across, float(y + height) * down};
    }
};

}  // namespace native
