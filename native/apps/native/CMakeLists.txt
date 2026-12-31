cmake_minimum_required(VERSION 3.24)
project(bunnyhop_native VERSION 0.1.0 LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
# Keep diagnostics on native code, including Objective-C++ platform adapters.
if(MSVC)
    # Sources and string literals are UTF-8 (HUD text uses "·" and "…").
    # /bigobj: client.cpp and the larger test units pass MSVC's default limit of 65,279 sections per object.
    add_compile_options(/W4 /utf-8 /bigobj)
elseif(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
    add_compile_options(-Wall -Wextra)
endif()
if(WIN32)
    # Windows headers pulled in by SDL/cURL must not replace C++ min/max calls.
    add_compile_definitions(NOMINMAX)
endif()
option(BUNNYHOP_BUILD_CLIENT "Build the SDL3/OpenGL desktop client" ON)
option(BUNNYHOP_TEST_GTK "Run GTK lifecycle tests under Xvfb and D-Bus" OFF)
# Lets the updater use a loopback HTTP server and a trust file from the environment, for the end-to-end update test.
# package.ts refuses to make a release package from a binary built this way.
option(BUNNYHOP_UPDATE_TEST_HOOKS "Build the update end-to-end test hooks into the client" OFF)
get_filename_component(BUNNYHOP_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../.." ABSOLUTE)
find_program(CARGO_EXECUTABLE cargo REQUIRED)
# Keep release executables free of local checkout / Cargo-cache paths. Preserve
# caller flags, using Cargo's separator form so paths containing spaces work.
string(ASCII 31 BUNNYHOP_FLAG_SEPARATOR)
if(DEFINED ENV{CARGO_ENCODED_RUSTFLAGS})
    set(BUNNYHOP_RUST_FLAGS "$ENV{CARGO_ENCODED_RUSTFLAGS}")
else()
    separate_arguments(BUNNYHOP_CALLER_RUST_FLAGS NATIVE_COMMAND "$ENV{RUSTFLAGS}")
    list(JOIN BUNNYHOP_CALLER_RUST_FLAGS "${BUNNYHOP_FLAG_SEPARATOR}" BUNNYHOP_RUST_FLAGS)
endif()
set(BUNNYHOP_USER_HOME "$ENV{HOME}")
if(NOT BUNNYHOP_USER_HOME)
    set(BUNNYHOP_USER_HOME "$ENV{USERPROFILE}")
endif()
set(BUNNYHOP_CARGO_HOME "$ENV{CARGO_HOME}")
if(NOT BUNNYHOP_CARGO_HOME AND BUNNYHOP_USER_HOME)
    set(BUNNYHOP_CARGO_HOME "${BUNNYHOP_USER_HOME}/.cargo")
endif()
set(BUNNYHOP_REMAPS)
if(BUNNYHOP_USER_HOME)
    list(APPEND BUNNYHOP_REMAPS "${BUNNYHOP_USER_HOME}=/build-user")
endif()
if(BUNNYHOP_CARGO_HOME)
    list(APPEND BUNNYHOP_REMAPS "${BUNNYHOP_CARGO_HOME}=/rust-cargo")
endif()
list(APPEND BUNNYHOP_REMAPS "${BUNNYHOP_ROOT}=/bunnyhop-native")
foreach(BUNNYHOP_REMAP IN LISTS BUNNYHOP_REMAPS)
    if(BUNNYHOP_RUST_FLAGS)
        string(APPEND BUNNYHOP_RUST_FLAGS "${BUNNYHOP_FLAG_SEPARATOR}")
    endif()
    string(APPEND BUNNYHOP_RUST_FLAGS "--remap-path-prefix=${BUNNYHOP_REMAP}")
    if(MSVC)
        add_compile_options("/pathmap:${BUNNYHOP_REMAP}")
    elseif(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        add_compile_options("-ffile-prefix-map=${BUNNYHOP_REMAP}")
    endif()
endforeach()
set(RUST_TARGET_DIR "${BUNNYHOP_ROOT}/target" CACHE PATH "Cargo build output directory")
set(RUST_LIBRARY "${RUST_TARGET_DIR}/release/${CMAKE_STATIC_LIBRARY_PREFIX}bunnyhop_native_bridge${CMAKE_STATIC_LIBRARY_SUFFIX}")
file(GLOB_RECURSE RUST_SOURCES CONFIGURE_DEPENDS
    "${BUNNYHOP_ROOT}/crates/*.rs" "${BUNNYHOP_ROOT}/crates/*/Cargo.toml")
add_custom_command(OUTPUT "${RUST_LIBRARY}"
    COMMAND "${CMAKE_COMMAND}" -E env "CARGO_TARGET_DIR=${RUST_TARGET_DIR}"
        "CARGO_ENCODED_RUSTFLAGS=${BUNNYHOP_RUST_FLAGS}"
        "${CARGO_EXECUTABLE}" build --manifest-path "${BUNNYHOP_ROOT}/Cargo.toml"
        --release --locked -p bunnyhop-native-bridge --lib
    DEPENDS ${RUST_SOURCES} "${BUNNYHOP_ROOT}/Cargo.toml" "${BUNNYHOP_ROOT}/Cargo.lock"
    WORKING_DIRECTORY "${BUNNYHOP_ROOT}"
    COMMENT "Building the shared bunnyhop Rust simulation and native ABI"
    VERBATIM)
add_custom_target(bunnyhop_rust DEPENDS "${RUST_LIBRARY}")
add_library(bunnyhop_core_native STATIC IMPORTED GLOBAL)
set_target_properties(bunnyhop_core_native PROPERTIES IMPORTED_LOCATION "${RUST_LIBRARY}")
add_dependencies(bunnyhop_core_native bunnyhop_rust)
target_include_directories(bunnyhop_core_native INTERFACE "${CMAKE_CURRENT_SOURCE_DIR}/include")
if(APPLE)
    target_link_libraries(bunnyhop_core_native INTERFACE "-framework Security" "-framework CoreFoundation" iconv resolv)
elseif(UNIX)
    find_package(Threads REQUIRED)
    target_link_libraries(bunnyhop_core_native INTERFACE Threads::Threads ${CMAKE_DL_LIBS} m)
elseif(WIN32)
    target_link_libraries(bunnyhop_core_native INTERFACE ws2_32 userenv bcrypt ntdll)
endif()
add_executable(bunnyhop-native-runner src/runner.cpp)
target_link_libraries(bunnyhop-native-runner PRIVATE bunnyhop_core_native)
include(CTest)
if(BUILD_TESTING)
    add_executable(bunnyhop-native-run-session-tests
        src/run_session_tests.cpp src/run_session.cpp src/ghost_slots.cpp src/replay_player.cpp src/practice_controller.cpp)
    target_include_directories(bunnyhop-native-run-session-tests PRIVATE vendor src)
    target_link_libraries(bunnyhop-native-run-session-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_run_session COMMAND bunnyhop-native-run-session-tests)
    add_executable(bunnyhop-native-run-length-tests src/run_length_tests.cpp)
    target_include_directories(bunnyhop-native-run-length-tests PRIVATE vendor src)
    target_link_libraries(bunnyhop-native-run-length-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_run_length COMMAND bunnyhop-native-run-length-tests)
    add_executable(bunnyhop-native-pending-uploads-tests src/pending_uploads_tests.cpp)
    target_include_directories(bunnyhop-native-pending-uploads-tests PRIVATE vendor src)
    target_link_libraries(bunnyhop-native-pending-uploads-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_pending_uploads COMMAND bunnyhop-native-pending-uploads-tests)
    add_executable(bunnyhop-native-run-diagnostics-tests
        src/run_diagnostics_tests.cpp src/run_session.cpp src/preferences.cpp)
    target_include_directories(bunnyhop-native-run-diagnostics-tests PRIVATE vendor src)
    target_link_libraries(bunnyhop-native-run-diagnostics-tests PRIVATE bunnyhop_core_native Threads::Threads)
    add_test(NAME native_run_diagnostics COMMAND bunnyhop-native-run-diagnostics-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/run_diagnostics_vectors.json")
    add_executable(bunnyhop-native-paint-tests src/paint_tests.cpp)
    target_include_directories(bunnyhop-native-paint-tests PRIVATE vendor src)
    target_link_libraries(bunnyhop-native-paint-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_paint COMMAND bunnyhop-native-paint-tests)
    add_executable(bunnyhop-native-preferences-tests src/preferences_tests.cpp src/preferences.cpp)
    target_include_directories(bunnyhop-native-preferences-tests PRIVATE vendor src)
    target_link_libraries(bunnyhop-native-preferences-tests PRIVATE bunnyhop_core_native)
    target_compile_options(bunnyhop-native-preferences-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_preferences COMMAND bunnyhop-native-preferences-tests)
    # The code is formatted with clang-format 21; older versions reject or reinterpret .clang-format keys.
    find_program(NATIVE_CLANG_FORMAT NAMES clang-format-21 clang-format
        HINTS /Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin)
    set(NATIVE_CLANG_FORMAT_MAJOR 0)
    if(NATIVE_CLANG_FORMAT)
        execute_process(COMMAND "${NATIVE_CLANG_FORMAT}" --version OUTPUT_VARIABLE NATIVE_CLANG_FORMAT_VERSION)
        if(NATIVE_CLANG_FORMAT_VERSION MATCHES "version ([0-9]+)")
            set(NATIVE_CLANG_FORMAT_MAJOR "${CMAKE_MATCH_1}")
        endif()
    endif()
    if(NATIVE_CLANG_FORMAT_MAJOR GREATER_EQUAL 21)
        add_test(NAME native_format
            COMMAND "${CMAKE_COMMAND}" -DCLANG_FORMAT=${NATIVE_CLANG_FORMAT}
                -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/CheckFormat.cmake")
    else()
        message(STATUS "Format check skipped: it needs clang-format 21")
    endif()
endif()
if(BUNNYHOP_BUILD_CLIENT)
    find_package(SDL3 3.4 CONFIG REQUIRED)
    find_package(OpenGL REQUIRED)
    find_package(CURL REQUIRED)
    find_package(ZLIB REQUIRED)
    find_package(Threads REQUIRED)
    if(BUILD_TESTING)
        add_executable(bunnyhop-native-bones-ring-tests src/bones_ring_tests.cpp)
        target_link_libraries(bunnyhop-native-bones-ring-tests PRIVATE SDL3::Headers)
        target_compile_options(bunnyhop-native-bones-ring-tests PRIVATE
            $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_bones_ring COMMAND bunnyhop-native-bones-ring-tests)
        add_executable(bunnyhop-native-lightmap-textures-tests src/lightmap_textures_tests.cpp)
        target_include_directories(bunnyhop-native-lightmap-textures-tests PRIVATE include)
        target_link_libraries(bunnyhop-native-lightmap-textures-tests PRIVATE SDL3::Headers)
        target_compile_options(bunnyhop-native-lightmap-textures-tests PRIVATE
            $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_lightmap_textures COMMAND bunnyhop-native-lightmap-textures-tests)
        add_executable(bunnyhop-native-keyboard-event-tests src/keyboard_event_tests.cpp)
        target_include_directories(bunnyhop-native-keyboard-event-tests PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-keyboard-event-tests PRIVATE SDL3::SDL3)
        add_test(NAME native_keyboard_events COMMAND bunnyhop-native-keyboard-event-tests)
    endif()
    if(BUILD_TESTING)
        add_executable(bunnyhop-native-paint-render-smoke src/paint_render_smoke.cpp)
        target_include_directories(bunnyhop-native-paint-render-smoke PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-paint-render-smoke PRIVATE
            bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
        add_test(NAME native_paint_render COMMAND bunnyhop-native-paint-render-smoke)
        set_tests_properties(native_paint_render PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 30)
    endif()
    if(BUILD_TESTING)
        add_executable(bunnyhop-native-hud-render-smoke src/hud_render_smoke.cpp)
        target_include_directories(bunnyhop-native-hud-render-smoke PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-hud-render-smoke PRIVATE
            bunnyhop_core_native bunnyhop-native-text SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
        add_test(NAME native_hud_render COMMAND bunnyhop-native-hud-render-smoke
            "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
        set_tests_properties(native_hud_render PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 30)
    endif()
    add_executable(bunnyhop-native
        src/client.cpp
        src/input_backend.cpp
        src/game_session.cpp
        src/video_controller.cpp
        src/video_queue.cpp
        src/video_worker.cpp
        src/video_capture.cpp
        src/hud_frame.cpp
        src/hud_editor.cpp
        src/room_bridge.cpp
        src/runtime_smoke.cpp
        src/client_smoke.cpp
        src/budget_script.cpp
        src/process_memory.cpp
        src/room_smoke.cpp
        src/practice_controller.cpp
        src/tutorial_runner.cpp
        src/ghost_slots.cpp
        src/replay_player.cpp
        src/run_session.cpp
        src/options.cpp
        src/startup.cpp
        src/preferences.cpp
        src/replay_library.cpp
        src/native_log.cpp
        src/log_scrub.cpp
        src/crash_note.cpp
        src/online.cpp
        src/sky_image.cpp
        src/sky_library.cpp
        src/audio_pack.cpp
        src/map_audio.cpp
        src/map_audio_load.cpp
        src/map_audio_scene.cpp
        src/map_audio_levels.cpp
        src/map_audio_format.cpp
        src/video_export.cpp
        src/video_codecs.cpp
        src/avatar_picture.cpp
        src/webp_lossless.cpp
    )
    if(APPLE)
        target_sources(bunnyhop-native PRIVATE src/raw_mouse_macos.cpp)
        target_link_libraries(bunnyhop-native PRIVATE "-framework IOKit" "-framework CoreFoundation")
    elseif(CMAKE_SYSTEM_NAME STREQUAL "Linux")
        target_sources(bunnyhop-native PRIVATE src/raw_mouse_linux.cpp)
    endif()
    if(BUILD_TESTING)
        add_executable(bunnyhop-native-raw-mouse-tests src/raw_mouse_tests.cpp src/input_backend.cpp)
        target_include_directories(bunnyhop-native-raw-mouse-tests PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-raw-mouse-tests PRIVATE SDL3::SDL3 Threads::Threads)
        if(APPLE)
            target_sources(bunnyhop-native-raw-mouse-tests PRIVATE src/raw_mouse_macos.cpp)
            target_link_libraries(bunnyhop-native-raw-mouse-tests PRIVATE "-framework IOKit" "-framework CoreFoundation")
        elseif(CMAKE_SYSTEM_NAME STREQUAL "Linux")
            target_sources(bunnyhop-native-raw-mouse-tests PRIVATE src/raw_mouse_linux.cpp)
        endif()
        add_test(NAME native_raw_mouse COMMAND bunnyhop-native-raw-mouse-tests)
        set_tests_properties(native_raw_mouse PROPERTIES TIMEOUT 30)
    endif()
    add_executable(bunnyhop-native-export-previews EXCLUDE_FROM_ALL src/export_previews.cpp)
    add_executable(bunnyhop-native-perf-smoke EXCLUDE_FROM_ALL src/native_perf_smoke.cpp)
    target_include_directories(bunnyhop-native-perf-smoke PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-perf-smoke PRIVATE
        bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB Threads::Threads)
    add_executable(bunnyhop-native-loadout-preview-smoke EXCLUDE_FROM_ALL src/loadout_preview_smoke.cpp)
    target_include_directories(bunnyhop-native-loadout-preview-smoke PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-loadout-preview-smoke PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    target_include_directories(bunnyhop-native-export-previews PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-export-previews PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    add_library(bunnyhop-native-text STATIC src/text_raster.cpp)
    target_include_directories(bunnyhop-native-text PUBLIC src)
    if(APPLE)
        target_link_libraries(bunnyhop-native-text PUBLIC "-framework CoreText" "-framework CoreGraphics" "-framework CoreFoundation")
    elseif(WIN32)
        target_link_libraries(bunnyhop-native-text PUBLIC dwrite d2d1 windowscodecs ole32)
    else()
        find_package(PkgConfig REQUIRED)
        pkg_check_modules(NATIVE_TEXT REQUIRED IMPORTED_TARGET pangocairo)
        target_link_libraries(bunnyhop-native-text PUBLIC PkgConfig::NATIVE_TEXT)
    endif()
    target_link_libraries(bunnyhop-native PRIVATE bunnyhop-native-text)
    if(BUILD_TESTING)
        # The interface kit (font, canvas, text, motion) without a window.
        add_executable(bunnyhop-native-ui-kit-tests src/ui_kit_tests.cpp)
        target_include_directories(bunnyhop-native-ui-kit-tests PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-ui-kit-tests PRIVATE
            bunnyhop_core_native bunnyhop-native-text SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
        target_compile_options(bunnyhop-native-ui-kit-tests PRIVATE
            $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_ui_kit COMMAND bunnyhop-native-ui-kit-tests
            "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
        set_tests_properties(native_ui_kit PROPERTIES TIMEOUT 60)
    endif()
    if(BUILD_TESTING)
        add_executable(bunnyhop-native-text-tests src/text_raster_tests.cpp)
        target_link_libraries(bunnyhop-native-text-tests PRIVATE bunnyhop-native-text)
        target_compile_options(bunnyhop-native-text-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_unicode_text COMMAND bunnyhop-native-text-tests)
    endif()
    # Official repository artwork only. Embed the PNG for SDL windows, including
    # standalone development builds; package.ts ships the original OS formats.
    set(BUNNYHOP_ICON_DIR "${CMAKE_CURRENT_SOURCE_DIR}/assets")
    set(BUNNYHOP_ICON_FILES icon-512.png icon.ico icon.icns)
    set(BUNNYHOP_ICON_HASHES
        0928771b96674a5a8e8416b0d317e758d29d0678235af7cc83004b7286a1fd90
        411a6c35de903e46ff8affbaac46fcd7ac5485ea6bd320ebb99698bd146eb750
        02bc66a4000888e462e5f1005898296c846921d71c69b0a2ec5887ba30ba4367)
    foreach(INDEX RANGE 0 2)
        list(GET BUNNYHOP_ICON_FILES ${INDEX} ICON_FILE)
        list(GET BUNNYHOP_ICON_HASHES ${INDEX} ICON_HASH)
        file(SHA256 "${BUNNYHOP_ICON_DIR}/${ICON_FILE}" ACTUAL_ICON_HASH)
        if(NOT ACTUAL_ICON_HASH STREQUAL ICON_HASH)
            message(FATAL_ERROR "Official app icon hash mismatch: ${ICON_FILE}")
        endif()
        set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${BUNNYHOP_ICON_DIR}/${ICON_FILE}")
    endforeach()
    file(READ "${BUNNYHOP_ICON_DIR}/icon-512.png" BUNNYHOP_ICON_HEX HEX)
    string(REGEX REPLACE "(..)" "0x\\1," BUNNYHOP_ICON_BYTES "${BUNNYHOP_ICON_HEX}")
    file(MAKE_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/generated")
    configure_file(packaging/app_icon.hpp.in generated/app_icon.hpp @ONLY)
    set(BUNNYHOP_UPDATE_TRUST "${CMAKE_CURRENT_SOURCE_DIR}/packaging/release-keys.json" CACHE FILEPATH "Pinned release keys and manifest URL")
    file(READ "${BUNNYHOP_UPDATE_TRUST}" BUNNYHOP_UPDATE_CONFIG)
    string(FIND "${BUNNYHOP_UPDATE_CONFIG}" ")UPDATES\"" BUNNYHOP_UPDATE_DELIMITER)
    if(NOT BUNNYHOP_UPDATE_DELIMITER EQUAL -1)
        message(FATAL_ERROR "Invalid update configuration delimiter")
    endif()
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${BUNNYHOP_UPDATE_TRUST}")
    configure_file(packaging/update_config.hpp.in generated/update_config.hpp @ONLY)
    target_include_directories(bunnyhop-native PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated")
    target_include_directories(bunnyhop-native PRIVATE vendor)
    target_link_libraries(bunnyhop-native PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL CURL::libcurl Threads::Threads ZLIB::ZLIB)
    # Voice chat: libopus, the voice engine and the system microphone permission.
    include(cmake/Opus.cmake)
    set(BUNNYHOP_VOICE_SOURCES src/voice_codec.cpp src/voice_engine.cpp src/voice_chat.cpp)
    if(APPLE)
        enable_language(OBJCXX)
        list(APPEND BUNNYHOP_VOICE_SOURCES src/mic_permission_macos.mm)
        set_source_files_properties(src/mic_permission_macos.mm PROPERTIES COMPILE_OPTIONS "-fobjc-arc")
        set(BUNNYHOP_VOICE_LIBRARIES bunnyhop_opus "-framework AVFoundation" "-framework Foundation")
    else()
        list(APPEND BUNNYHOP_VOICE_SOURCES src/mic_permission.cpp)
        set(BUNNYHOP_VOICE_LIBRARIES bunnyhop_opus)
    endif()
    target_sources(bunnyhop-native PRIVATE ${BUNNYHOP_VOICE_SOURCES})
    target_link_libraries(bunnyhop-native PRIVATE ${BUNNYHOP_VOICE_LIBRARIES})
    if(BUILD_TESTING)
        add_executable(bunnyhop-native-voice-tests src/voice_tests.cpp ${BUNNYHOP_VOICE_SOURCES})
        target_include_directories(bunnyhop-native-voice-tests PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-voice-tests PRIVATE ${BUNNYHOP_VOICE_LIBRARIES} SDL3::SDL3 Threads::Threads)
        target_compile_options(bunnyhop-native-voice-tests PRIVATE
            $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_voice COMMAND bunnyhop-native-voice-tests
            "${CMAKE_CURRENT_SOURCE_DIR}/src/voice_wire_vectors.json")
        set_tests_properties(native_voice PROPERTIES TIMEOUT 60)
        # The local interoperability proof's stand-in for the client (tools/voice-local.ts).
        add_executable(bunnyhop-native-voice-harness EXCLUDE_FROM_ALL src/voice_harness.cpp ${BUNNYHOP_VOICE_SOURCES})
        target_include_directories(bunnyhop-native-voice-harness PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-voice-harness PRIVATE ${BUNNYHOP_VOICE_LIBRARIES} SDL3::SDL3 Threads::Threads)
    endif()
    if(APPLE)
        enable_language(OBJCXX)
        target_sources(bunnyhop-native PRIVATE src/menu_webview_macos.mm)
        set_source_files_properties(src/menu_webview_macos.mm PROPERTIES COMPILE_OPTIONS "-fobjc-arc")
        target_link_libraries(bunnyhop-native PRIVATE "-framework Cocoa" "-framework WebKit")
        if(BUILD_TESTING)
            add_executable(bunnyhop-native-menu-focus-tests src/menu_webview_focus_tests.mm src/menu_webview_macos.mm)
            target_include_directories(bunnyhop-native-menu-focus-tests PRIVATE vendor src)
            target_link_libraries(bunnyhop-native-menu-focus-tests PRIVATE
                SDL3::SDL3 "-framework Cocoa" "-framework WebKit")
            set_source_files_properties(src/menu_webview_focus_tests.mm PROPERTIES COMPILE_OPTIONS "-fobjc-arc;-UNDEBUG")
            add_test(NAME native_menu_focus COMMAND bunnyhop-native-menu-focus-tests)
            set_tests_properties(native_menu_focus PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 60)
        endif()
    elseif(WIN32)
        enable_language(RC)
        file(TO_CMAKE_PATH "${BUNNYHOP_ICON_DIR}/icon.ico" BUNNYHOP_WINDOWS_ICON)
        # The release version, for the version resource (Properties > Details). Local builds keep 0.0.0.
        set(BUNNYHOP_PACKAGE_VERSION "0.0.0" CACHE STRING "Release version written to the Windows version resource")
        if(NOT BUNNYHOP_PACKAGE_VERSION MATCHES "^([0-9]+)\\.([0-9]+)\\.([0-9]+)")
            message(FATAL_ERROR "BUNNYHOP_PACKAGE_VERSION must start with MAJOR.MINOR.PATCH")
        endif()
        set(BUNNYHOP_RC_VERSION "${CMAKE_MATCH_1},${CMAKE_MATCH_2},${CMAKE_MATCH_3},0")
        configure_file(packaging/windows/app.rc.in generated/app.rc @ONLY)
        target_sources(bunnyhop-native PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated/app.rc"
            src/display_scaling_windows.cpp src/low_latency_windows.cpp src/anti_lag_windows.cpp
            src/play_priority_windows.cpp src/window_frame_windows.cpp src/console_windows.cpp
            packaging/windows/bunnyhop-native.manifest)
        # A windowed program, so no terminal opens with the game (console_host.hpp brings one back when it's wanted).
        # main() stays the entry point rather than WinMain.
        set_target_properties(bunnyhop-native PROPERTIES WIN32_EXECUTABLE TRUE)
        if(MSVC)
            # Leave room for platform/driver calls as well as the client's own bounded frames.
            target_link_options(bunnyhop-native PRIVATE /ENTRY:mainCRTStartup /STACK:8388608)
        endif()
        # AMD's Anti-Lag 2 header relies on MSVC extensions (a pure virtual destructor with a body, static_cast from
        # void* to a function pointer). Build it only when this compiler takes it; otherwise there is no Anti-Lag 2.
        include(CheckCXXSourceCompiles)
        set(CMAKE_REQUIRED_INCLUDES "${CMAKE_CURRENT_SOURCE_DIR}/vendor")
        set(CMAKE_REQUIRED_FLAGS "/permissive")
        check_cxx_source_compiles("
            #include <windows.h>
            #include <d3d11.h>
            #include \"amd/ffx_antilag2_dx11.h\"
            int main() { AMD::AntiLag2DX11::Context c = {}; return AMD::AntiLag2DX11::Initialize(&c) == S_OK; }
        " BUNNYHOP_ANTI_LAG_COMPILES)
        unset(CMAKE_REQUIRED_INCLUDES)
        unset(CMAKE_REQUIRED_FLAGS)
        set_source_files_properties(src/anti_lag_windows.cpp PROPERTIES COMPILE_OPTIONS "/permissive")
        if(BUNNYHOP_ANTI_LAG_COMPILES)
            set_source_files_properties(src/anti_lag_windows.cpp PROPERTIES COMPILE_DEFINITIONS BUNNYHOP_ANTI_LAG)
        endif()
        target_link_libraries(bunnyhop-native PRIVATE d3d11 dxgi winmm avrt dwmapi)
        include(packaging/WebView2.cmake)
        bunnyhop_windows_menu(bunnyhop-native)
    elseif(UNIX)
        find_package(PkgConfig QUIET)
        if(PkgConfig_FOUND)
            pkg_check_modules(WEBKITGTK QUIET IMPORTED_TARGET webkit2gtk-4.1>=2.40 gtk+-3.0)
        endif()
        if(WEBKITGTK_FOUND)
            target_sources(bunnyhop-native PRIVATE src/menu_webview_gtk.cpp)
            target_link_libraries(bunnyhop-native PRIVATE PkgConfig::WEBKITGTK)
            if(BUILD_TESTING)
                add_executable(bunnyhop-native-menu-gl-tests src/menu_gl_context_tests.cpp)
                target_include_directories(bunnyhop-native-menu-gl-tests PRIVATE
                    $<TARGET_PROPERTY:SDL3::SDL3,INTERFACE_INCLUDE_DIRECTORIES>)
                add_test(NAME native_menu_gl_boundaries COMMAND bunnyhop-native-menu-gl-tests)
                add_executable(bunnyhop-native-menu-gtk-tests src/menu_webview_gtk_tests.cpp src/menu_webview_gtk.cpp)
                target_include_directories(bunnyhop-native-menu-gtk-tests PRIVATE vendor)
                target_link_libraries(bunnyhop-native-menu-gtk-tests PRIVATE SDL3::SDL3 OpenGL::GL PkgConfig::WEBKITGTK)
                if(BUNNYHOP_TEST_GTK)
                    find_program(XVFB_RUN xvfb-run REQUIRED)
                    find_program(DBUS_RUN_SESSION dbus-run-session REQUIRED)
                    add_test(NAME native_menu_gtk_lifecycle COMMAND "${CMAKE_COMMAND}" -E env
                        SDL_VIDEO_DRIVER=x11 LIBGL_ALWAYS_SOFTWARE=1
                        "${XVFB_RUN}" -a "${DBUS_RUN_SESSION}" --
                        $<TARGET_FILE:bunnyhop-native-menu-gtk-tests> "${CMAKE_CURRENT_BINARY_DIR}/gtk-boundary.png")
                    set_tests_properties(native_menu_gtk_lifecycle PROPERTIES TIMEOUT 60)
                endif()
            endif()
        else()
            message(STATUS "WebKitGTK 4.1 not installed: native game available with --map/--online-map; menus disabled")
            target_sources(bunnyhop-native PRIVATE src/menu_webview_stub.cpp)
        endif()
    else()
        target_sources(bunnyhop-native PRIVATE src/menu_webview_stub.cpp)
    endif()
    if(BUILD_TESTING)
        add_executable(bunnyhop-native-menu-gamepad-tests src/menu_gamepad_tests.cpp)
        target_include_directories(bunnyhop-native-menu-gamepad-tests PRIVATE vendor)
        target_link_libraries(bunnyhop-native-menu-gamepad-tests PRIVATE SDL3::SDL3)
        target_compile_options(bunnyhop-native-menu-gamepad-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_menu_gamepad COMMAND bunnyhop-native-menu-gamepad-tests)
        set_tests_properties(native_menu_gamepad PROPERTIES ENVIRONMENT "SDL_VIDEO_DRIVER=dummy")
        add_executable(bunnyhop-native-app-icon-tests src/app_icon_tests.cpp)
        target_include_directories(bunnyhop-native-app-icon-tests PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated")
        target_link_libraries(bunnyhop-native-app-icon-tests PRIVATE SDL3::SDL3)
        add_test(NAME native_app_icon COMMAND bunnyhop-native-app-icon-tests)
        set_tests_properties(native_app_icon PROPERTIES ENVIRONMENT "SDL_VIDEO_DRIVER=dummy")
        add_executable(bunnyhop-native-client-tests src/client_boundary_tests.cpp src/audio_pack.cpp)
        target_include_directories(bunnyhop-native-client-tests PRIVATE vendor include src)
        target_link_libraries(bunnyhop-native-client-tests PRIVATE SDL3::SDL3)
        target_compile_options(bunnyhop-native-client-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_client_boundaries COMMAND bunnyhop-native-client-tests)
        add_executable(bunnyhop-native-sky-tests src/sky_tests.cpp src/sky_image.cpp src/sky_library.cpp src/online.cpp)
        target_include_directories(bunnyhop-native-sky-tests PRIVATE vendor include src)
        target_link_libraries(bunnyhop-native-sky-tests PRIVATE bunnyhop_core_native CURL::libcurl SDL3::SDL3)
        target_compile_options(bunnyhop-native-sky-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_sky COMMAND bunnyhop-native-sky-tests)
        add_executable(bunnyhop-native-online-tests src/online_tests.cpp src/online.cpp)
        target_include_directories(bunnyhop-native-online-tests PRIVATE vendor)
        target_link_libraries(bunnyhop-native-online-tests PRIVATE bunnyhop_core_native CURL::libcurl)
        add_test(NAME native_online_boundaries COMMAND bunnyhop-native-online-tests)
        add_executable(bunnyhop-native-log-tests src/native_log_tests.cpp src/native_log.cpp src/log_scrub.cpp src/crash_note.cpp)
        target_include_directories(bunnyhop-native-log-tests PRIVATE vendor)
        target_link_libraries(bunnyhop-native-log-tests PRIVATE SDL3::SDL3 Threads::Threads)
        add_test(NAME native_log COMMAND bunnyhop-native-log-tests)
        set_tests_properties(native_log PROPERTIES TIMEOUT 60)
        add_executable(bunnyhop-native-menu-state-tests src/menu_state_tests.cpp)
        target_include_directories(bunnyhop-native-menu-state-tests PRIVATE vendor)
        add_test(NAME native_menu_state COMMAND bunnyhop-native-menu-state-tests)
        add_executable(bunnyhop-native-map-load-tests src/map_load_tests.cpp src/online.cpp src/native_log.cpp src/log_scrub.cpp)
        target_include_directories(bunnyhop-native-map-load-tests PRIVATE vendor)
        target_link_libraries(bunnyhop-native-map-load-tests PRIVATE bunnyhop_core_native CURL::libcurl Threads::Threads)
        add_test(NAME native_map_cache_recovery COMMAND bunnyhop-native-map-load-tests)
        add_test(NAME native_room_map_reconnect COMMAND bunnyhop-native-map-load-tests room)
        set_tests_properties(native_map_cache_recovery native_room_map_reconnect PROPERTIES TIMEOUT 15)
    endif()
    target_compile_definitions(bunnyhop-native PRIVATE
        BUNNYHOP_MENU_HTML="target/native-menu/menu.html"
        BUNNYHOP_NATIVE_MANIFEST="target/native-menu/native-manifest.json"
        BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
    if(BUNNYHOP_UPDATE_TEST_HOOKS)
        target_compile_definitions(bunnyhop-native PRIVATE BUNNYHOP_UPDATE_TEST_HOOKS)
    endif()
    # Explicit framebuffer check of the home backdrop over a local BSP: run on a
    # desktop or under Xvfb/Mesa, not in ordinary headless CTest. No network,
    # menu or gameplay context.
    add_executable(bunnyhop-native-menu-backdrop-smoke src/menu_backdrop_smoke.cpp src/process_memory.cpp)
    target_include_directories(bunnyhop-native-menu-backdrop-smoke PRIVATE vendor include)
    target_link_libraries(bunnyhop-native-menu-backdrop-smoke PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    target_compile_definitions(bunnyhop-native-menu-backdrop-smoke PRIVATE
        BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
    add_executable(bunnyhop-native-render-smoke src/render_smoke.cpp src/sky_image.cpp)
    # Avatar pictures through the menu's render service, into files: `ASSETS JOBS.json OUTPUT_DIR`.
    add_executable(bunnyhop-native-avatar-smoke EXCLUDE_FROM_ALL
        src/avatar_smoke.cpp src/avatar_picture.cpp src/webp_lossless.cpp)
    target_include_directories(bunnyhop-native-avatar-smoke PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-avatar-smoke PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB Threads::Threads)
    add_executable(bunnyhop-native-actor-motion-smoke EXCLUDE_FROM_ALL src/actor_motion_smoke.cpp)
    target_include_directories(bunnyhop-native-actor-motion-smoke PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-actor-motion-smoke PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    add_executable(bunnyhop-native-floor-pose-smoke EXCLUDE_FROM_ALL src/floor_pose_smoke.cpp)
    target_include_directories(bunnyhop-native-floor-pose-smoke PRIVATE vendor)
    target_link_libraries(bunnyhop-native-floor-pose-smoke PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    target_compile_definitions(bunnyhop-native-floor-pose-smoke PRIVATE BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
    add_executable(bunnyhop-native-gameplay-benchmark src/gameplay_benchmark.cpp src/run_session.cpp)
    target_include_directories(bunnyhop-native-gameplay-benchmark PRIVATE vendor)
    target_link_libraries(bunnyhop-native-gameplay-benchmark PRIVATE
        bunnyhop_core_native bunnyhop-native-text SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    target_compile_definitions(bunnyhop-native-gameplay-benchmark PRIVATE
        BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
    if(WIN32)
        target_sources(bunnyhop-native-gameplay-benchmark PRIVATE
            src/low_latency_windows.cpp src/anti_lag_windows.cpp src/play_priority_windows.cpp
            src/window_frame_windows.cpp)
        target_link_libraries(bunnyhop-native-gameplay-benchmark PRIVATE d3d11 dxgi winmm avrt dwmapi psapi)
    endif()
    add_executable(bunnyhop-native-hud-stage EXCLUDE_FROM_ALL src/hud_stage.cpp)
    target_include_directories(bunnyhop-native-hud-stage PRIVATE vendor)
    target_link_libraries(bunnyhop-native-hud-stage PRIVATE
        bunnyhop_core_native bunnyhop-native-text SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    if(APPLE)
        add_executable(bunnyhop-native-load-benchmark EXCLUDE_FROM_ALL src/load_benchmark.cpp)
        target_include_directories(bunnyhop-native-load-benchmark PRIVATE vendor)
        target_link_libraries(bunnyhop-native-load-benchmark PRIVATE
            bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB Threads::Threads)
        target_compile_definitions(bunnyhop-native-load-benchmark PRIVATE
            BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
        target_compile_options(bunnyhop-native-load-benchmark PRIVATE -ffp-contract=off -Wno-deprecated-declarations)
    endif()
    add_executable(bunnyhop-native-render-benchmark src/render_benchmark.cpp src/sky_image.cpp)
    target_include_directories(bunnyhop-native-render-benchmark PRIVATE vendor)
    target_link_libraries(bunnyhop-native-render-benchmark PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    target_compile_definitions(bunnyhop-native-render-benchmark PRIVATE BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
    target_include_directories(bunnyhop-native-render-smoke PRIVATE vendor)
    target_link_libraries(bunnyhop-native-render-smoke PRIVATE bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    target_compile_definitions(bunnyhop-native-render-smoke PRIVATE
        BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
    find_program(BUN_EXECUTABLE bun)
    if(BUN_EXECUTABLE)
        add_custom_target(bunnyhop-native-menu
            COMMAND "${BUN_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/build-menu.ts"
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}"
            COMMENT "Building menus and account UI (no web game renderer)")
    endif()
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native PRIVATE -ffp-contract=off)
        target_compile_options(bunnyhop-native-render-smoke PRIVATE -ffp-contract=off)
        target_compile_options(bunnyhop-native-render-benchmark PRIVATE -ffp-contract=off)
        target_compile_options(bunnyhop-native-gameplay-benchmark PRIVATE -ffp-contract=off)
    endif()
endif()
if(BUILD_TESTING)
    find_package(Threads REQUIRED)
    add_executable(bunnyhop-native-room-stack-tests src/room_stack_tests.cpp)
    target_include_directories(bunnyhop-native-room-stack-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-room-stack-tests PRIVATE Threads::Threads)
    target_compile_options(bunnyhop-native-room-stack-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_room_stack COMMAND bunnyhop-native-room-stack-tests)
    set_tests_properties(native_room_stack PROPERTIES TIMEOUT 30)
    foreach(parity_test IN ITEMS scene_draw_list graphics_settings zone_effects native_chat render_math water_capture texture_bleed room_state menu_reload gl_error_check gameplay data_location sniper_zoom music_envelope weapon_menu ghost_trails actor_ticks actor_posture hair_motion activity cosmetics window_settings window_modes display_modes hud_theme scoreboard_view chat_view menu_view toasts_view band_view voice_view result_card replay_controls ghost_compare)
        add_executable(bunnyhop-native-${parity_test}-tests src/${parity_test}_tests.cpp)
        target_include_directories(bunnyhop-native-${parity_test}-tests PRIVATE include vendor src)
        target_compile_options(bunnyhop-native-${parity_test}-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_${parity_test}_parity COMMAND bunnyhop-native-${parity_test}-tests)
    endforeach()
    # Avatar pictures: the WebP the server reads (round-tripped through libwebp's dwebp when it's installed),
    # backdrops, request parsing and the pose scripts.
    add_executable(bunnyhop-native-webp-tests src/webp_lossless_tests.cpp src/webp_lossless.cpp)
    target_compile_options(bunnyhop-native-webp-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    find_program(DWEBP_EXECUTABLE dwebp)
    if(DWEBP_EXECUTABLE)
        add_test(NAME native_webp_lossless COMMAND bunnyhop-native-webp-tests "${DWEBP_EXECUTABLE}")
    else()
        add_test(NAME native_webp_lossless COMMAND bunnyhop-native-webp-tests)
    endif()
    add_executable(bunnyhop-native-avatar-tests src/avatar_tests.cpp src/avatar_picture.cpp src/webp_lossless.cpp)
    target_include_directories(bunnyhop-native-avatar-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-avatar-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    find_package(ZLIB REQUIRED)
    target_link_libraries(bunnyhop-native-avatar-tests PRIVATE ZLIB::ZLIB)
    add_test(NAME native_avatar COMMAND bunnyhop-native-avatar-tests "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
    # hud_theme.hpp inflates gzip data; Windows finds zlib.h only through the vcpkg target.
    find_package(ZLIB REQUIRED)
    target_link_libraries(bunnyhop-native-hud_theme-tests PRIVATE ZLIB::ZLIB)
    target_link_libraries(bunnyhop-native-scoreboard_view-tests PRIVATE ZLIB::ZLIB)
    target_link_libraries(bunnyhop-native-chat_view-tests PRIVATE ZLIB::ZLIB)
    target_link_libraries(bunnyhop-native-menu_view-tests PRIVATE ZLIB::ZLIB)
    target_link_libraries(bunnyhop-native-toasts_view-tests PRIVATE ZLIB::ZLIB)
    target_link_libraries(bunnyhop-native-band_view-tests PRIVATE ZLIB::ZLIB)
    target_link_libraries(bunnyhop-native-voice_view-tests PRIVATE ZLIB::ZLIB)
    target_link_libraries(bunnyhop-native-result_card-tests PRIVATE ZLIB::ZLIB)
    # Supporter name fonts: the exported sheet, read and laid out as the HUD draws names.
    add_executable(bunnyhop-native-name-font-tests src/name_font_sheet_tests.cpp)
    target_include_directories(bunnyhop-native-name-font-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-name-font-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    target_link_libraries(bunnyhop-native-name-font-tests PRIVATE ZLIB::ZLIB)
    add_test(NAME native_name_fonts COMMAND bunnyhop-native-name-font-tests "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
    add_executable(bunnyhop-native-grapheme-tests src/grapheme_tests.cpp)
    target_include_directories(bunnyhop-native-grapheme-tests PRIVATE src)
    target_compile_options(bunnyhop-native-grapheme-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_unicode_graphemes COMMAND bunnyhop-native-grapheme-tests "${CMAKE_CURRENT_SOURCE_DIR}/vendor/unicode/GraphemeBreakTest-17.0.0.txt")
    if(BUNNYHOP_BUILD_CLIENT)
        add_executable(bunnyhop-native-mouse-rate-tests src/mouse_rate_tests.cpp)
        target_include_directories(bunnyhop-native-mouse-rate-tests PRIVATE include src)
        target_link_libraries(bunnyhop-native-mouse-rate-tests PRIVATE SDL3::SDL3)
        target_compile_options(bunnyhop-native-mouse-rate-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_mouse_rate COMMAND bunnyhop-native-mouse-rate-tests)
        set_tests_properties(native_mouse_rate PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 30)
        add_executable(bunnyhop-native-window-sdl-tests src/window_sdl_tests.cpp)
        if(WIN32)
            target_sources(bunnyhop-native-window-sdl-tests PRIVATE
                src/display_scaling_windows.cpp src/window_frame_windows.cpp)
            target_link_libraries(bunnyhop-native-window-sdl-tests PRIVATE dwmapi)
        endif()
        target_include_directories(bunnyhop-native-window-sdl-tests PRIVATE vendor src)
        target_link_libraries(bunnyhop-native-window-sdl-tests PRIVATE SDL3::SDL3)
        target_compile_options(bunnyhop-native-window-sdl-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_window_sdl COMMAND bunnyhop-native-window-sdl-tests)
        set_tests_properties(native_window_sdl PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 20)
        add_executable(bunnyhop-native-file-dialog-tests src/file_dialogs_tests.cpp)
        target_include_directories(bunnyhop-native-file-dialog-tests PRIVATE vendor src)
        target_link_libraries(bunnyhop-native-file-dialog-tests PRIVATE SDL3::SDL3)
        target_compile_options(bunnyhop-native-file-dialog-tests PRIVATE
            $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_file_dialogs COMMAND bunnyhop-native-file-dialog-tests)
        set_tests_properties(native_file_dialogs PROPERTIES TIMEOUT 20)
        # Display recovery around the window mode driver; SDL only for its headers.
        add_executable(bunnyhop-native-display-check-tests src/display_check_tests.cpp)
        target_include_directories(bunnyhop-native-display-check-tests PRIVATE vendor src)
        target_link_libraries(bunnyhop-native-display-check-tests PRIVATE SDL3::SDL3)
        target_compile_options(bunnyhop-native-display-check-tests PRIVATE
            $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        add_test(NAME native_display_check COMMAND bunnyhop-native-display-check-tests)
        add_executable(bunnyhop-native-video-tests
            src/video_export_tests.cpp src/video_export.cpp src/video_codecs.cpp src/audio_pack.cpp)
        target_include_directories(bunnyhop-native-video-tests PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-video-tests PRIVATE bunnyhop_core_native SDL3::SDL3 Threads::Threads)
        add_test(NAME native_video_export COMMAND bunnyhop-native-video-tests "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
        set_tests_properties(native_video_export PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 240)
        add_executable(bunnyhop-native-update-tests src/native_update_tests.cpp)
        target_include_directories(bunnyhop-native-update-tests PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-update-tests PRIVATE bunnyhop_core_native SDL3::SDL3 CURL::libcurl Threads::Threads)
        # The tests serve signed releases from a loopback server.
        target_compile_definitions(bunnyhop-native-update-tests PRIVATE BUNNYHOP_UPDATE_TEST_HOOKS)
        add_executable(bunnyhop-native-update-install-tests src/update_install_tests.cpp)
        target_include_directories(bunnyhop-native-update-install-tests PRIVATE include vendor src)
        target_link_libraries(bunnyhop-native-update-install-tests PRIVATE bunnyhop_core_native Threads::Threads)
        add_test(NAME native_update_install COMMAND bunnyhop-native-update-install-tests)
        set_tests_properties(native_update_install PROPERTIES TIMEOUT 60)
        foreach(target bunnyhop-native-video-tests bunnyhop-native-update-tests bunnyhop-native-update-install-tests)
            target_compile_options(${target} PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
        endforeach()
    endif()
    add_executable(bunnyhop-native-camera-tests src/replay_camera_tests.cpp)
    target_include_directories(bunnyhop-native-camera-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-camera-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-eye-clearance-tests src/eye_clearance_tests.cpp)
    target_include_directories(bunnyhop-native-eye-clearance-tests PRIVATE include vendor src)
    add_test(NAME native_eye_clearance COMMAND bunnyhop-native-eye-clearance-tests)
    # cl_smoothstairs against the website's vectors, vendored with its source (apps/web/src/viewer).
    add_executable(bunnyhop-native-stair-smooth-tests src/stair_smooth_tests.cpp)
    target_include_directories(bunnyhop-native-stair-smooth-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-stair-smooth-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_stair_smooth COMMAND bunnyhop-native-stair-smooth-tests
        "${BUNNYHOP_ROOT}/apps/web/src/viewer/stair-smooth-vectors.json")
    # The same smoothing for replays and exports: seeks, scrubs, loops and exports against the website's vectors.
    add_executable(bunnyhop-native-replay-stairs-tests src/replay_stairs_tests.cpp)
    target_include_directories(bunnyhop-native-replay-stairs-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-replay-stairs-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_replay_stairs COMMAND bunnyhop-native-replay-stairs-tests
        "${BUNNYHOP_ROOT}/apps/web/src/viewer/stair-replay-vectors.json")
    add_executable(bunnyhop-native-room-race-tests src/room_race_tests.cpp)
    target_include_directories(bunnyhop-native-room-race-tests PRIVATE vendor)
    target_link_libraries(bunnyhop-native-room-race-tests PRIVATE ZLIB::ZLIB)
    add_test(NAME native_room_race COMMAND bunnyhop-native-room-race-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/room_race_vectors.json")
    # The finish card's medal moment against the website's (regenerate with tools/medal-plan/generate-vectors.ts).
    add_executable(bunnyhop-native-medal-plan-tests src/medal_plan_tests.cpp)
    target_include_directories(bunnyhop-native-medal-plan-tests PRIVATE vendor)
    target_link_libraries(bunnyhop-native-medal-plan-tests PRIVATE ZLIB::ZLIB)
    target_compile_options(bunnyhop-native-medal-plan-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_medal_plan COMMAND bunnyhop-native-medal-plan-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/medal_plan_vectors.json")
    add_executable(bunnyhop-native-room-modes-tests src/room_modes_tests.cpp)
    target_include_directories(bunnyhop-native-room-modes-tests PRIVATE vendor)
    add_executable(bunnyhop-native-latest-worker-tests src/latest_worker_tests.cpp)
    target_include_directories(bunnyhop-native-latest-worker-tests PRIVATE src)
    target_link_libraries(bunnyhop-native-latest-worker-tests PRIVATE Threads::Threads)
    target_compile_options(bunnyhop-native-latest-worker-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_latest_worker COMMAND bunnyhop-native-latest-worker-tests)
    add_test(NAME native_room_modes COMMAND bunnyhop-native-room-modes-tests)
    add_executable(bunnyhop-native-room-pose-tests src/room_pose_tests.cpp)
    target_include_directories(bunnyhop-native-room-pose-tests PRIVATE include vendor)
    add_test(NAME native_room_pose COMMAND bunnyhop-native-room-pose-tests)
    add_executable(bunnyhop-native-tutorial-tests src/tutorial_tests.cpp)
    target_include_directories(bunnyhop-native-tutorial-tests PRIVATE include vendor)
    find_program(BUN_EXECUTABLE bun)
    if(BUN_EXECUTABLE)
        set(CAMERA_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/camera-oracle.json")
        add_test(NAME native_camera_oracle COMMAND "${BUN_EXECUTABLE}" apps/native/src/replay_camera_oracle.ts "${CAMERA_ORACLE}")
        set_tests_properties(native_camera_oracle PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP camera_oracle TIMEOUT 60)
        add_test(NAME native_camera COMMAND bunnyhop-native-camera-tests "${CAMERA_ORACLE}")
        set_tests_properties(native_camera PROPERTIES FIXTURES_REQUIRED camera_oracle)
        if(BUNNYHOP_BUILD_CLIENT)
            set(UPDATE_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/update-oracle.json")
            add_test(NAME native_update_oracle COMMAND "${BUN_EXECUTABLE}" apps/native/src/update_oracle.ts "${UPDATE_ORACLE}")
            set_tests_properties(native_update_oracle PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP update_oracle TIMEOUT 60)
            add_test(NAME native_update COMMAND bunnyhop-native-update-tests "${UPDATE_ORACLE}")
            set_tests_properties(native_update PROPERTIES FIXTURES_REQUIRED update_oracle)
        endif()
        set(TUTORIAL_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/tutorial-oracle.json")
        add_test(NAME native_tutorial_oracle COMMAND "${BUN_EXECUTABLE}" apps/native/src/tutorial_oracle.ts "${TUTORIAL_ORACLE}")
        set_tests_properties(native_tutorial_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP tutorial_oracle TIMEOUT 120)
        add_test(NAME native_tutorial COMMAND bunnyhop-native-tutorial-tests "${TUTORIAL_ORACLE}")
        set_tests_properties(native_tutorial PROPERTIES FIXTURES_REQUIRED tutorial_oracle)
        # The jump-stats port is compared against the web reference the same way: the oracle runs
        # the TypeScript over a fixed tick stream, the test replays it through the C++.
        set(SSJ_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/ssj-oracle.json")
        add_test(NAME native_ssj_oracle COMMAND "${BUN_EXECUTABLE}" apps/native/src/ssj_oracle.ts "${SSJ_ORACLE}")
        set_tests_properties(native_ssj_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP ssj_oracle TIMEOUT 120)
        add_test(NAME native_ssj COMMAND bunnyhop-native-ssj-tests "${SSJ_ORACLE}")
        set_tests_properties(native_ssj PROPERTIES FIXTURES_REQUIRED ssj_oracle)
        set(JHUD_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/jhud-oracle.json")
        add_test(NAME native_jhud_oracle COMMAND "${BUN_EXECUTABLE}" apps/native/src/jhud_oracle.ts "${JHUD_ORACLE}")
        set_tests_properties(native_jhud_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP jhud_oracle TIMEOUT 120)
        add_test(NAME native_jhud COMMAND bunnyhop-native-jhud-tests "${JHUD_ORACLE}")
        set_tests_properties(native_jhud PROPERTIES FIXTURES_REQUIRED jhud_oracle)
        set(CLOSEST_POS_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/closest-pos-oracle.json")
        add_test(NAME native_closest_pos_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/closest_pos_oracle.ts "${CLOSEST_POS_ORACLE}")
        set_tests_properties(native_closest_pos_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP closest_pos_oracle TIMEOUT 120)
        add_test(NAME native_closest_pos COMMAND bunnyhop-native-closest-pos-tests "${CLOSEST_POS_ORACLE}")
        set_tests_properties(native_closest_pos PROPERTIES FIXTURES_REQUIRED closest_pos_oracle)
        set(CP_STORE_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/cp-store-oracle.json")
        add_test(NAME native_cp_store_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/cp-store-oracle.ts "${CP_STORE_ORACLE}")
        set_tests_properties(native_cp_store_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP cp_store_oracle TIMEOUT 120)
        add_test(NAME native_cp_store COMMAND bunnyhop-native-cp-store-tests "${CP_STORE_ORACLE}")
        set_tests_properties(native_cp_store PROPERTIES FIXTURES_REQUIRED cp_store_oracle)
        set(PONYTAIL_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/ponytail-oracle.json")
        add_test(NAME native_ponytail_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/ponytail-oracle.ts "${PONYTAIL_ORACLE}")
        set_tests_properties(native_ponytail_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP ponytail_oracle TIMEOUT 60)
        add_test(NAME native_ponytail COMMAND bunnyhop-native-ponytail-tests "${PONYTAIL_ORACLE}")
        set_tests_properties(native_ponytail PROPERTIES FIXTURES_REQUIRED ponytail_oracle)
        set(BACK_SLOT_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/back-slot-oracle.json")
        add_test(NAME native_back_slot_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/back-slot-oracle.ts "${BACK_SLOT_ORACLE}")
        set_tests_properties(native_back_slot_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP back_slot_oracle TIMEOUT 60)
        add_test(NAME native_back_slot COMMAND bunnyhop-native-back-slot-tests "${BACK_SLOT_ORACLE}")
        set_tests_properties(native_back_slot PROPERTIES FIXTURES_REQUIRED back_slot_oracle)
        set(LIVE_HILTS_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/live-hilts-oracle.json")
        add_test(NAME native_live_hilts_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/live-hilts-oracle.ts "${LIVE_HILTS_ORACLE}")
        set_tests_properties(native_live_hilts_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP live_hilts_oracle TIMEOUT 60)
        add_test(NAME native_design_assets
            COMMAND "${BUN_EXECUTABLE}" test apps/native/src/design-assets.test.ts)
        set_tests_properties(native_design_assets PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}" TIMEOUT 60)
        add_test(NAME native_live_hilt_paths
            COMMAND "${BUN_EXECUTABLE}" test apps/native/src/live-hilt-modules.test.ts)
        set_tests_properties(native_live_hilt_paths PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}" TIMEOUT 60)
        add_test(NAME native_live_hilts COMMAND bunnyhop-native-live-hilts-tests "${LIVE_HILTS_ORACLE}")
        set_tests_properties(native_live_hilts PROPERTIES FIXTURES_REQUIRED live_hilts_oracle)
        set(CHARMS_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/charms-oracle.json")
        add_test(NAME native_charms_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/charms-oracle.ts "${CHARMS_ORACLE}")
        set_tests_properties(native_charms_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP charms_oracle TIMEOUT 120)
        add_test(NAME native_charms COMMAND bunnyhop-native-charms-tests "${CHARMS_ORACLE}")
        set_tests_properties(native_charms PROPERTIES FIXTURES_REQUIRED charms_oracle)
        set(WORN_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/worn-oracle.json")
        add_test(NAME native_worn_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/worn-oracle.ts "${WORN_ORACLE}")
        set_tests_properties(native_worn_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP worn_oracle TIMEOUT 60)
        add_test(NAME native_worn COMMAND bunnyhop-native-worn-tests "${WORN_ORACLE}")
        set_tests_properties(native_worn PROPERTIES FIXTURES_REQUIRED worn_oracle)
        set(HOP_EFFECTS_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/hop-effects-oracle.json")
        add_test(NAME native_hop_effects_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/hop-effects-oracle.ts "${HOP_EFFECTS_ORACLE}")
        set_tests_properties(native_hop_effects_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP hop_effects_oracle TIMEOUT 60)
        add_test(NAME native_hop_effects COMMAND bunnyhop-native-hop-effects-tests "${HOP_EFFECTS_ORACLE}"
            "${CMAKE_CURRENT_BINARY_DIR}/hop-fx.json")
        set_tests_properties(native_hop_effects PROPERTIES FIXTURES_REQUIRED hop_effects_oracle)
        set(GUN_HOLD_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/gun-hold-oracle.json")
        add_test(NAME native_gun_hold_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/gun-hold-oracle.ts "${GUN_HOLD_ORACLE}")
        set_tests_properties(native_gun_hold_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP gun_hold_oracle TIMEOUT 120)
        add_test(NAME native_gun_hold COMMAND bunnyhop-native-gun-hold-tests "${GUN_HOLD_ORACLE}")
        set_tests_properties(native_gun_hold PROPERTIES FIXTURES_REQUIRED gun_hold_oracle)
        set(VIEWMODEL_FEEL_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/viewmodel-feel-oracle.json")
        add_test(NAME native_viewmodel_feel_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/viewmodel-feel-oracle.ts "${VIEWMODEL_FEEL_ORACLE}")
        set_tests_properties(native_viewmodel_feel_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP viewmodel_feel_oracle TIMEOUT 120)
        add_test(NAME native_viewmodel_feel COMMAND bunnyhop-native-viewmodel-feel-tests "${VIEWMODEL_FEEL_ORACLE}")
        set_tests_properties(native_viewmodel_feel PROPERTIES FIXTURES_REQUIRED viewmodel_feel_oracle)
        set(VIEWMODEL_POSE_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/viewmodel-pose-oracle.json")
        add_test(NAME native_viewmodel_pose_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/viewmodel-pose-oracle.ts "${VIEWMODEL_POSE_ORACLE}")
        set_tests_properties(native_viewmodel_pose_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP viewmodel_pose_oracle TIMEOUT 120)
        add_test(NAME native_viewmodel_pose COMMAND bunnyhop-native-viewmodel-pose-tests "${VIEWMODEL_POSE_ORACLE}")
        set_tests_properties(native_viewmodel_pose PROPERTIES FIXTURES_REQUIRED viewmodel_pose_oracle)
        set(KNIFE_PLAY_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/knife-play-oracle.json")
        add_test(NAME native_knife_play_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/knife-play-oracle.ts "${KNIFE_PLAY_ORACLE}")
        set_tests_properties(native_knife_play_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP knife_play_oracle TIMEOUT 120)
        add_test(NAME native_knife_play COMMAND bunnyhop-native-knife-play-tests "${KNIFE_PLAY_ORACLE}")
        set_tests_properties(native_knife_play PROPERTIES FIXTURES_REQUIRED knife_play_oracle)
        set(GUN_RECOIL_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/gun-recoil-oracle.json")
        add_test(NAME native_gun_recoil_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/gun-recoil-oracle.ts "${GUN_RECOIL_ORACLE}")
        set_tests_properties(native_gun_recoil_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP gun_recoil_oracle TIMEOUT 120)
        add_test(NAME native_gun_recoil COMMAND bunnyhop-native-gun-recoil-tests "${GUN_RECOIL_ORACLE}")
        set_tests_properties(native_gun_recoil PROPERTIES FIXTURES_REQUIRED gun_recoil_oracle)
        set(MAP_PROPS_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/map-props-oracle.json")
        add_test(NAME native_map_props_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/map-props-oracle.ts "${MAP_PROPS_ORACLE}")
        set_tests_properties(native_map_props_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP map_props_oracle TIMEOUT 120)
        add_test(NAME native_map_props COMMAND bunnyhop-native-map-props-tests "${MAP_PROPS_ORACLE}"
            "${CMAKE_CURRENT_SOURCE_DIR}/src/map_props_vectors.json")
        set_tests_properties(native_map_props PROPERTIES FIXTURES_REQUIRED map_props_oracle)
    endif()
    add_executable(bunnyhop-native-strafe-trainer-gauge-tests src/strafe_trainer_gauge_tests.cpp)
    target_include_directories(bunnyhop-native-strafe-trainer-gauge-tests PRIVATE vendor src include)
    add_test(NAME native_strafe_trainer_gauge COMMAND bunnyhop-native-strafe-trainer-gauge-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/gauge_bfur_wr.bin")
    add_executable(bunnyhop-native-spectate-input-tests src/spectate_input_tests.cpp)
    target_include_directories(bunnyhop-native-spectate-input-tests PRIVATE vendor src include)
    add_test(NAME native_spectate_input COMMAND bunnyhop-native-spectate-input-tests)
    add_executable(bunnyhop-native-hud-items-tests src/hud_items_tests.cpp)
    target_include_directories(bunnyhop-native-hud-items-tests PRIVATE vendor src include)
    add_test(NAME native_hud_items COMMAND bunnyhop-native-hud-items-tests)
    add_executable(bunnyhop-native-key-sounds-tests src/key_sounds_tests.cpp)
    target_include_directories(bunnyhop-native-key-sounds-tests PRIVATE vendor src include)
    add_test(NAME native_key_sounds COMMAND bunnyhop-native-key-sounds-tests)
    add_executable(bunnyhop-native-map-effects-tests src/native_map_effects_tests.cpp)
    target_include_directories(bunnyhop-native-map-effects-tests PRIVATE vendor src include)
    add_test(NAME native_map_effects COMMAND bunnyhop-native-map-effects-tests)
    add_executable(bunnyhop-native-crash-particles-tests src/crash_particles_tests.cpp)
    target_include_directories(bunnyhop-native-crash-particles-tests PRIVATE vendor src)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-crash-particles-tests PRIVATE -ffp-contract=off)
    endif()
    if(BUN_EXECUTABLE)
        set(CRASH_PARTICLES_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/crash-particles-oracle.json")
        add_test(NAME native_crash_particles_oracle
            COMMAND "${BUN_EXECUTABLE}" apps/native/src/crash-particles-oracle.ts "${CRASH_PARTICLES_ORACLE}")
        set_tests_properties(native_crash_particles_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP crash_particles_oracle TIMEOUT 120)
        add_test(NAME native_crash_particles COMMAND bunnyhop-native-crash-particles-tests "${CRASH_PARTICLES_ORACLE}")
        set_tests_properties(native_crash_particles PROPERTIES FIXTURES_REQUIRED crash_particles_oracle)
    endif()
    add_executable(bunnyhop-native-first-person-tests src/first_person_weapons_tests.cpp)
    target_include_directories(bunnyhop-native-first-person-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-first-person-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_first_person_weapons COMMAND bunnyhop-native-first-person-tests)
    add_executable(bunnyhop-native-viewmodel-pose-tests src/viewmodel_pose_tests.cpp)
    target_include_directories(bunnyhop-native-viewmodel-pose-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-viewmodel-pose-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-knife-play-tests src/knife_play_tests.cpp)
    target_include_directories(bunnyhop-native-knife-play-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-knife-play-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-viewmodel-feel-tests src/viewmodel_feel_tests.cpp)
    target_include_directories(bunnyhop-native-viewmodel-feel-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-viewmodel-feel-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-gun-recoil-tests src/gun_recoil_tests.cpp)
    target_include_directories(bunnyhop-native-gun-recoil-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-gun-recoil-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-gun-hold-tests src/gun_hold_tests.cpp)
    target_include_directories(bunnyhop-native-gun-hold-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-gun-hold-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-knife-pool-tests src/knife_pool_tests.cpp)
    target_include_directories(bunnyhop-native-knife-pool-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-knife-pool-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_knife_pool COMMAND bunnyhop-native-knife-pool-tests)
    add_executable(bunnyhop-native-knife-spinner-tests src/knife_spinner_tests.cpp)
    target_include_directories(bunnyhop-native-knife-spinner-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-knife-spinner-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_knife_spinner COMMAND bunnyhop-native-knife-spinner-tests)
    add_executable(bunnyhop-native-inspect-cues-tests src/inspect_cues_tests.cpp)
    target_include_directories(bunnyhop-native-inspect-cues-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-inspect-cues-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_inspect_cues COMMAND bunnyhop-native-inspect-cues-tests)
    add_executable(bunnyhop-native-back-slot-tests src/back_slot_tests.cpp)
    target_include_directories(bunnyhop-native-back-slot-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-back-slot-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-live-hilts-tests src/live_hilts_tests.cpp)
    target_include_directories(bunnyhop-native-live-hilts-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-live-hilts-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-charms-tests src/charms_tests.cpp)
    target_include_directories(bunnyhop-native-charms-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-charms-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-worn-tests src/worn_tests.cpp)
    target_include_directories(bunnyhop-native-worn-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-worn-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-hop-effects-tests src/hop_effects_tests.cpp)
    target_include_directories(bunnyhop-native-hop-effects-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-hop-effects-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-ponytail-tests src/ponytail_tests.cpp)
    target_include_directories(bunnyhop-native-ponytail-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-ponytail-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_executable(bunnyhop-native-ssj-tests src/ssj_tests.cpp)
    target_include_directories(bunnyhop-native-ssj-tests PRIVATE vendor src)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        # The port reproduces SourcePawn's 32-bit arithmetic; contracting a multiply and an add
        # into an FMA would quietly compute it at a different width.
        target_compile_options(bunnyhop-native-ssj-tests PRIVATE -ffp-contract=off)
    endif()
    add_executable(bunnyhop-native-jhud-tests src/jhud_tests.cpp)
    target_include_directories(bunnyhop-native-jhud-tests PRIVATE include vendor src)
    add_executable(bunnyhop-native-closest-pos-tests src/closest_pos_tests.cpp)
    target_include_directories(bunnyhop-native-closest-pos-tests PRIVATE include vendor src)
    # Kept checkpoints against the website's practice-mode/cp-store.ts (src/cp-store-oracle.ts).
    add_executable(bunnyhop-native-cp-store-tests src/cp_store_tests.cpp)
    target_include_directories(bunnyhop-native-cp-store-tests PRIVATE include vendor src)
    # Animated map props and moving textures against the website's bone setup, sequenceAt and texture-scroll.ts.
    add_executable(bunnyhop-native-map-props-tests src/map_props_tests.cpp)
    target_include_directories(bunnyhop-native-map-props-tests PRIVATE include vendor src)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        # The same exact arithmetic as the website: nothing may contract it into an FMA.
        target_compile_options(bunnyhop-native-jhud-tests PRIVATE -ffp-contract=off)
        target_compile_options(bunnyhop-native-closest-pos-tests PRIVATE -ffp-contract=off)
        target_compile_options(bunnyhop-native-map-props-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_runner_help COMMAND bunnyhop-native-runner --help)
    # Decoding and pack scanning need no SDL, so these run everywhere.
    add_executable(bunnyhop-native-map-audio-identity src/map_audio_identity.cpp)
    target_include_directories(bunnyhop-native-map-audio-identity PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-map-audio-identity PRIVATE bunnyhop_core_native)
    set(MAP_AUDIO_ORACLE "${BUNNYHOP_ROOT}/target/map-audio-oracle")
    add_test(NAME native_map_audio_oracle
        COMMAND "${BUN_EXECUTABLE}" apps/native/src/map_audio_oracle.ts "${MAP_AUDIO_ORACLE}")
    set_tests_properties(native_map_audio_oracle PROPERTIES
        WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP map_audio_oracle TIMEOUT 120)
    add_executable(bunnyhop-native-map-audio-tests src/map_audio_tests.cpp
        src/map_audio_scene.cpp src/map_audio_levels.cpp src/map_audio_format.cpp src/audio_pack.cpp)
    target_include_directories(bunnyhop-native-map-audio-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-map-audio-tests PRIVATE bunnyhop_core_native Threads::Threads)
    add_test(NAME native_map_audio COMMAND bunnyhop-native-map-audio-tests "${MAP_AUDIO_ORACLE}")
    set_tests_properties(native_map_audio PROPERTIES FIXTURES_REQUIRED map_audio_oracle)
    find_package(CURL REQUIRED)
    add_executable(bunnyhop-native-map-audio-load-tests src/map_audio_load_tests.cpp
        src/map_audio_load.cpp src/map_audio_scene.cpp src/map_audio_levels.cpp
        src/map_audio_format.cpp src/audio_pack.cpp src/online.cpp)
    target_include_directories(bunnyhop-native-map-audio-load-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-map-audio-load-tests PRIVATE
        bunnyhop_core_native Threads::Threads CURL::libcurl)
    add_test(NAME native_map_audio_allow_list COMMAND bunnyhop-native-map-audio-load-tests "${MAP_AUDIO_ORACLE}")
    set_tests_properties(native_map_audio_allow_list PROPERTIES FIXTURES_REQUIRED map_audio_oracle)
    add_executable(bunnyhop-native-audio-tests src/audio_pack_tests.cpp src/audio_pack.cpp)
    target_include_directories(bunnyhop-native-audio-tests PRIVATE vendor src)
    add_test(NAME native_audio_pack COMMAND bunnyhop-native-audio-tests)
    add_executable(bunnyhop-native-audio-voice-tests src/audio_voice_tests.cpp)
    target_include_directories(bunnyhop-native-audio-voice-tests PRIVATE src)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        # The client is built this way; the comparison holds for the arithmetic it ships with.
        target_compile_options(bunnyhop-native-audio-voice-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_audio_voice COMMAND bunnyhop-native-audio-voice-tests)
    add_executable(bunnyhop-native-run-cues-tests src/run_cues_tests.cpp)
    target_include_directories(bunnyhop-native-run-cues-tests PRIVATE vendor src)
    add_test(NAME native_run_cues COMMAND bunnyhop-native-run-cues-tests)
    add_executable(bunnyhop-native-audio-cue-mix-tests src/audio_cue_mix_tests.cpp)
    target_include_directories(bunnyhop-native-audio-cue-mix-tests PRIVATE vendor src)
    add_test(NAME native_audio_cue_mix
        COMMAND bunnyhop-native-audio-cue-mix-tests "${BUNNYHOP_ROOT}/target/native-assets")
    add_executable(bunnyhop-native-input-tests src/native_input_tests.cpp)
    target_include_directories(bunnyhop-native-input-tests PRIVATE include vendor)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-input-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_input COMMAND bunnyhop-native-input-tests)
    add_executable(bunnyhop-native-timed-input-tests src/timed_input_tests.cpp)
    target_include_directories(bunnyhop-native-timed-input-tests PRIVATE include vendor src)
    add_test(NAME native_timed_input COMMAND bunnyhop-native-timed-input-tests)
    add_executable(bunnyhop-native-frame-loop-tests src/frame_loop_tests.cpp)
    target_include_directories(bunnyhop-native-frame-loop-tests PRIVATE include vendor src)
    find_package(Threads REQUIRED)
    target_link_libraries(bunnyhop-native-frame-loop-tests PRIVATE Threads::Threads)
    add_test(NAME native_frame_loop COMMAND bunnyhop-native-frame-loop-tests)
    add_executable(bunnyhop-native-still-encoder-tests src/still_encoder_tests.cpp)
    target_include_directories(bunnyhop-native-still-encoder-tests PRIVATE include vendor src)
    find_package(ZLIB REQUIRED)
    target_link_libraries(bunnyhop-native-still-encoder-tests PRIVATE ZLIB::ZLIB Threads::Threads)
    add_test(NAME native_still_encoder COMMAND bunnyhop-native-still-encoder-tests)
    # Golden HUD vectors run the upstream TypeScript; regenerate with tools/movement-hud/generate-vectors.ts.
    add_executable(bunnyhop-native-movement-hud-parity-tests src/movement_hud_parity_tests.cpp)
    target_include_directories(bunnyhop-native-movement-hud-parity-tests PRIVATE include vendor src)
    find_package(ZLIB REQUIRED)
    target_link_libraries(bunnyhop-native-movement-hud-parity-tests PRIVATE ZLIB::ZLIB)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-movement-hud-parity-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_movement_hud_parity COMMAND bunnyhop-native-movement-hud-parity-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/movement_hud_vectors.json.gz")
    # Gain log windows from the website's GainLogTracker; regenerate with tools/movement-hud/gain-log-vectors.ts.
    add_executable(bunnyhop-native-gain-logs-tests src/gain_logs_tests.cpp)
    target_include_directories(bunnyhop-native-gain-logs-tests PRIVATE include vendor src)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-gain-logs-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_gain_logs COMMAND bunnyhop-native-gain-logs-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/gain_log_vectors.json")
    add_executable(bunnyhop-native-paint-store-tests src/paint_store_tests.cpp)
    target_include_directories(bunnyhop-native-paint-store-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-paint-store-tests PRIVATE bunnyhop_core_native Threads::Threads)
    target_compile_options(bunnyhop-native-paint-store-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_paint_store COMMAND bunnyhop-native-paint-store-tests)
    add_executable(bunnyhop-native-tas-clock-tests src/tas_clock_tests.cpp)
    target_include_directories(bunnyhop-native-tas-clock-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-tas-clock-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_tas_clock COMMAND bunnyhop-native-tas-clock-tests)
    add_executable(bunnyhop-native-practice-timescale-tests src/practice_timescale_tests.cpp)
    target_include_directories(bunnyhop-native-practice-timescale-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-practice-timescale-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_practice_timescale COMMAND bunnyhop-native-practice-timescale-tests)
    add_executable(bunnyhop-native-kept-checkpoints-tests src/kept_checkpoints_tests.cpp)
    target_include_directories(bunnyhop-native-kept-checkpoints-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-kept-checkpoints-tests PRIVATE bunnyhop_core_native Threads::Threads)
    add_test(NAME native_kept_checkpoints COMMAND bunnyhop-native-kept-checkpoints-tests)
    add_executable(bunnyhop-native-practice-segmented-tests src/practice_segmented_tests.cpp)
    target_include_directories(bunnyhop-native-practice-segmented-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-practice-segmented-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_practice_segmented COMMAND bunnyhop-native-practice-segmented-tests)
    # Snow and rain against the website's precipitation.ts (vectors: src/precipitation-oracle.ts).
    add_executable(bunnyhop-native-precipitation-tests src/precipitation_tests.cpp)
    target_include_directories(bunnyhop-native-precipitation-tests PRIVATE include vendor src)
    add_test(NAME native_precipitation COMMAND bunnyhop-native-precipitation-tests)
    # Golden vectors from the web's TimedInput; regenerate with native/tools/timed-input/generate-vectors.ts.
    add_executable(bunnyhop-native-timed-input-parity-tests src/timed_input_parity_tests.cpp)
    target_include_directories(bunnyhop-native-timed-input-parity-tests PRIVATE include vendor src)
    add_test(NAME native_timed_input_parity COMMAND bunnyhop-native-timed-input-parity-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/timed_input_vectors.json")
    add_test(NAME native_timed_press_parity COMMAND bunnyhop-native-timed-input-parity-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/timed_press_vectors.json")
    add_executable(bunnyhop-native-map-light-tests src/map_light_tests.cpp)
    target_include_directories(bunnyhop-native-map-light-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-map-light-tests PRIVATE bunnyhop_core_native)
    target_compile_options(bunnyhop-native-map-light-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_map_light COMMAND bunnyhop-native-map-light-tests)
    add_executable(bunnyhop-native-brush-fades-tests src/brush_fades_tests.cpp)
    target_include_directories(bunnyhop-native-brush-fades-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-brush-fades-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_brush_fades COMMAND bunnyhop-native-brush-fades-tests)
    add_executable(bunnyhop-native-player-program-key-tests src/player_program_key_tests.cpp)
    target_compile_options(bunnyhop-native-player-program-key-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_player_program_key COMMAND bunnyhop-native-player-program-key-tests)
    add_executable(bunnyhop-native-trail-shapes-tests src/trail_shapes_tests.cpp)
    target_include_directories(bunnyhop-native-trail-shapes-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-trail-shapes-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_trail_shapes COMMAND bunnyhop-native-trail-shapes-tests)
    add_test(NAME native_diamond_dust COMMAND bunnyhop-native-trail-shapes-tests
        "${BUNNYHOP_ROOT}/target/native-assets/viewmodels.json")
    add_executable(bunnyhop-native-world-cells-tests src/world_cells_tests.cpp)
    target_include_directories(bunnyhop-native-world-cells-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-world-cells-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_world_cells COMMAND bunnyhop-native-world-cells-tests)
    # The Bar look, in the same golden file as the rest of the movement HUD.
    add_executable(bunnyhop-native-strafe-trainer-bar-tests src/strafe_trainer_bar_tests.cpp)
    target_include_directories(bunnyhop-native-strafe-trainer-bar-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-strafe-trainer-bar-tests PRIVATE ZLIB::ZLIB)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-strafe-trainer-bar-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_strafe_trainer_bar COMMAND bunnyhop-native-strafe-trainer-bar-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/movement_hud_vectors.json.gz")
    # Golden vectors from the web's WRelease; regenerate with native/tools/w-release/generate-vectors.ts.
    add_executable(bunnyhop-native-w-release-parity-tests src/w_release_parity_tests.cpp)
    target_include_directories(bunnyhop-native-w-release-parity-tests PRIVATE include vendor src)
    add_test(NAME native_w_release_parity COMMAND bunnyhop-native-w-release-parity-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/src/w_release_vectors.json")
    # Turn-bind admission oracle for the optional server cross-check
    # (crates/native-bridge/tools/check-native-turn-admission.ts); built, not run by CTest.
    add_executable(bunnyhop-native-input-turn-oracle src/native_input_turn_oracle.cpp)
    target_include_directories(bunnyhop-native-input-turn-oracle PRIVATE include)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-input-turn-oracle PRIVATE -ffp-contract=off)
    endif()
    # Discord RPC: framing, Join secrets, privacy rules, and a fake Discord socket.
    add_executable(bunnyhop-native-discord-tests src/discord_rpc_tests.cpp)
    target_include_directories(bunnyhop-native-discord-tests PRIVATE vendor src)
    add_test(NAME native_discord COMMAND bunnyhop-native-discord-tests)
    # Home backdrop camera: the web attract TourDirector, without GL or a map.
    add_executable(bunnyhop-native-menu-tour-tests src/menu_tour_tests.cpp)
    target_include_directories(bunnyhop-native-menu-tour-tests PRIVATE vendor src)
    add_test(NAME native_menu_tour COMMAND bunnyhop-native-menu-tour-tests)
endif()

if(BUILD_TESTING AND BUNNYHOP_BUILD_CLIENT)
    add_executable(bunnyhop-native-audio-runtime-tests src/audio_runtime_tests.cpp src/audio_pack.cpp)
    target_include_directories(bunnyhop-native-audio-runtime-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-audio-runtime-tests PRIVATE SDL3::SDL3 Threads::Threads)
    target_compile_options(bunnyhop-native-audio-runtime-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_audio_runtime COMMAND bunnyhop-native-audio-runtime-tests "${BUNNYHOP_ROOT}/target/native-assets")
    add_executable(bunnyhop-native-music-tests src/music_tests.cpp src/audio_pack.cpp)
    target_include_directories(bunnyhop-native-music-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-music-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    target_link_libraries(bunnyhop-native-music-tests PRIVATE SDL3::SDL3 Threads::Threads)
    add_test(NAME native_music COMMAND bunnyhop-native-music-tests "${CMAKE_CURRENT_SOURCE_DIR}/assets/music")
    set_tests_properties(native_music PROPERTIES TIMEOUT 90)
endif()

if(BUILD_TESTING)
    find_package(ZLIB REQUIRED)
    add_executable(bunnyhop-native-v29-input-tests src/v29_input_tests.cpp src/replay_library.cpp)
    target_include_directories(bunnyhop-native-v29-input-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-v29-input-tests PRIVATE bunnyhop_core_native ZLIB::ZLIB)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-v29-input-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_v29_input COMMAND bunnyhop-native-v29-input-tests)
    # Freecam: a mid-run stretch records the same commands and states as letting go of every key.
    add_executable(bunnyhop-native-freecam-tests src/freecam_tests.cpp)
    target_include_directories(bunnyhop-native-freecam-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-freecam-tests PRIVATE bunnyhop_core_native)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(bunnyhop-native-freecam-tests PRIVATE -ffp-contract=off)
    endif()
    add_test(NAME native_freecam COMMAND bunnyhop-native-freecam-tests)
    add_executable(bunnyhop-native-stage-zones-tests src/stage_zones_tests.cpp)
    target_include_directories(bunnyhop-native-stage-zones-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-stage-zones-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_stage_zones COMMAND bunnyhop-native-stage-zones-tests)
    add_executable(bunnyhop-native-spectate-tests src/spectate_tests.cpp)
    target_include_directories(bunnyhop-native-spectate-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-spectate-tests PRIVATE bunnyhop_core_native ZLIB::ZLIB)
    add_test(NAME native_spectate COMMAND bunnyhop-native-spectate-tests)
    add_executable(bunnyhop-native-copy-start-tests src/copy_start_tests.cpp)
    target_include_directories(bunnyhop-native-copy-start-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-copy-start-tests PRIVATE bunnyhop_core_native)
    set(COPY_START_FIXTURES "${CMAKE_CURRENT_BINARY_DIR}/copy-start")
    find_program(COPY_START_BUN bun REQUIRED)
    add_test(NAME native_copy_start_map COMMAND "${COPY_START_BUN}" apps/native/src/copy-start-oracle.ts
        "${COPY_START_FIXTURES}" --map)
    set_tests_properties(native_copy_start_map PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}"
        FIXTURES_SETUP copy_start_map)
    add_test(NAME native_copy_start_fixtures COMMAND bunnyhop-native-copy-start-tests --generate "${COPY_START_FIXTURES}")
    set_tests_properties(native_copy_start_fixtures PROPERTIES FIXTURES_REQUIRED copy_start_map FIXTURES_SETUP copy_start_fixtures)
    add_test(NAME native_copy_start_oracle COMMAND "${COPY_START_BUN}" apps/native/src/copy-start-oracle.ts "${COPY_START_FIXTURES}")
    set_tests_properties(native_copy_start_oracle PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}"
        FIXTURES_REQUIRED copy_start_fixtures FIXTURES_SETUP copy_start_oracle)
    add_test(NAME native_copy_start COMMAND bunnyhop-native-copy-start-tests --check "${COPY_START_FIXTURES}")
    set_tests_properties(native_copy_start PROPERTIES FIXTURES_REQUIRED copy_start_oracle FIXTURES_SETUP copy_start_native)
    add_test(NAME native_copy_start_verifier COMMAND "${COPY_START_BUN}" apps/native/src/copy-start-oracle.ts
        "${COPY_START_FIXTURES}" --verify-copied)
    set_tests_properties(native_copy_start_verifier PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}"
        FIXTURES_REQUIRED copy_start_native)
    add_executable(bunnyhop-native-numbered-menus-tests src/numbered_menus_tests.cpp)
    target_include_directories(bunnyhop-native-numbered-menus-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-numbered-menus-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_numbered_menus COMMAND bunnyhop-native-numbered-menus-tests)
    add_executable(bunnyhop-native-look-menu-tests src/look_menu_tests.cpp)
    target_include_directories(bunnyhop-native-look-menu-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-look-menu-tests PRIVATE SDL3::SDL3)
    add_test(NAME native_look_menu COMMAND bunnyhop-native-look-menu-tests)
    add_executable(bunnyhop-native-runtime-tests src/runtime_tests.cpp)
    target_include_directories(bunnyhop-native-runtime-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-runtime-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_runtime COMMAND bunnyhop-native-runtime-tests)
    set_tests_properties(native_runtime PROPERTIES TIMEOUT 20)
    add_executable(bunnyhop-native-run-guard-tests src/run_guard_tests.cpp)
    target_include_directories(bunnyhop-native-run-guard-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-run-guard-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_run_guard COMMAND bunnyhop-native-run-guard-tests)
endif()

if(BUILD_TESTING)
    # Offline PB integration accepts an explicit local BSP/replay fixture; it
    # never downloads content or mutates the player's replay archive.
    add_executable(bunnyhop-native-menu-pb-tests src/menu_pb_tests.cpp)
    target_include_directories(bunnyhop-native-menu-pb-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-menu-pb-tests PRIVATE bunnyhop_core_native)
endif()

# The resource export supplies the SHA-verified hosted rig. Source-only builds can run
# the other tests first; release prebuilt/package validation requires this asset pair.
if(BUILD_TESTING)
    add_executable(bunnyhop-native-actor-animation-tests src/actor_anim_tests.cpp)
    target_include_directories(bunnyhop-native-actor-animation-tests PRIVATE vendor)
    add_test(NAME native_actor_animation_web_oracle COMMAND bunnyhop-native-actor-animation-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets"
        "${CMAKE_CURRENT_SOURCE_DIR}/src/actor_anim_fixture.json")
    set_tests_properties(native_actor_animation_web_oracle PROPERTIES SKIP_RETURN_CODE 77)
endif()

# The whole third-person bunny (animation, bank, legs, ears) against the website's own model.
if(BUILD_TESTING)
    add_executable(bunnyhop-native-actor-pose-tests src/actor_pose_tests.cpp)
    target_include_directories(bunnyhop-native-actor-pose-tests PRIVATE vendor)
    find_program(ACTOR_POSE_BUN bun)
    if(ACTOR_POSE_BUN)
        set(ACTOR_POSE_ASSETS "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
        set(ACTOR_POSE_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/actor-pose-oracle.json")
        add_test(NAME native_actor_pose_oracle COMMAND "${ACTOR_POSE_BUN}" apps/native/src/actor-pose-oracle.ts
            "${ACTOR_POSE_ASSETS}" "${ACTOR_POSE_ORACLE}")
        set_tests_properties(native_actor_pose_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP actor_pose_oracle TIMEOUT 120)
        add_test(NAME native_actor_pose_web COMMAND bunnyhop-native-actor-pose-tests
            "${ACTOR_POSE_ASSETS}" "${ACTOR_POSE_ORACLE}")
        set_tests_properties(native_actor_pose_web PROPERTIES
            FIXTURES_REQUIRED actor_pose_oracle SKIP_RETURN_CODE 77 TIMEOUT 60)
    endif()
endif()

# The water and ladders ghosts and other players swim and climb from: a synthetic BSP, then the website's own code on
# the BSPs in native/maps (skipped without any).
if(BUILD_TESTING)
    add_executable(bunnyhop-native-map-volumes-tests src/map_volumes_tests.cpp)
    target_include_directories(bunnyhop-native-map-volumes-tests PRIVATE vendor src)
    target_compile_options(bunnyhop-native-map-volumes-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_map_volumes COMMAND bunnyhop-native-map-volumes-tests)
    find_program(MAP_VOLUMES_BUN bun)
    if(MAP_VOLUMES_BUN)
        set(MAP_VOLUMES_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/map-volumes-oracle.json")
        add_test(NAME native_map_volumes_oracle COMMAND "${MAP_VOLUMES_BUN}" apps/native/src/map-volumes-oracle.ts
            "${BUNNYHOP_ROOT}/maps" "${MAP_VOLUMES_ORACLE}")
        set_tests_properties(native_map_volumes_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP map_volumes_oracle TIMEOUT 120)
        add_test(NAME native_map_volumes_web COMMAND bunnyhop-native-map-volumes-tests "${MAP_VOLUMES_ORACLE}")
        set_tests_properties(native_map_volumes_web PROPERTIES
            FIXTURES_REQUIRED map_volumes_oracle SKIP_RETURN_CODE 77 TIMEOUT 120)
    endif()
endif()

# A replay seek pre-rolls the cameras and the bunny from the replay's own frames before the cut.
if(BUILD_TESTING)
    add_executable(bunnyhop-native-replay-preroll-tests src/replay_preroll_tests.cpp src/replay_player.cpp)
    target_include_directories(bunnyhop-native-replay-preroll-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-replay-preroll-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_replay_preroll COMMAND bunnyhop-native-replay-preroll-tests
        "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
    set_tests_properties(native_replay_preroll PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 60)
endif()

if(BUILD_TESTING)
    add_executable(bunnyhop-native-run-vault-tests src/run_vault_tests.cpp)
    target_include_directories(bunnyhop-native-run-vault-tests PRIVATE vendor)
    target_compile_options(bunnyhop-native-run-vault-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    add_test(NAME native_run_vault COMMAND bunnyhop-native-run-vault-tests)
endif()

# Compare the pose-aware gesture port against the actual web TpInspect, with moving base bones.
if(BUILD_TESTING)
    add_executable(bunnyhop-native-tp-inspect-tests src/tp_inspect_tests.cpp)
    target_include_directories(bunnyhop-native-tp-inspect-tests PRIVATE vendor)
    find_program(TP_INSPECT_BUN bun)
    if(TP_INSPECT_BUN)
        set(TP_INSPECT_ASSETS "${CMAKE_CURRENT_BINARY_DIR}/tp-inspect-assets")
        set(TP_INSPECT_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/tp-inspect-oracle.json")
        add_test(NAME native_tp_inspect_export COMMAND "${TP_INSPECT_BUN}" apps/native/src/export-tp-inspects.ts "${TP_INSPECT_ASSETS}")
        add_test(NAME native_tp_inspect_oracle COMMAND "${TP_INSPECT_BUN}" apps/native/src/tp-inspect-oracle.ts "${TP_INSPECT_ORACLE}")
        set_tests_properties(native_tp_inspect_export native_tp_inspect_oracle PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}" TIMEOUT 60)
        set_tests_properties(native_tp_inspect_export PROPERTIES FIXTURES_SETUP tp_inspect_tracks)
        set_tests_properties(native_tp_inspect_oracle PROPERTIES FIXTURES_SETUP tp_inspect_oracle)
        add_test(NAME native_tp_inspect_web COMMAND bunnyhop-native-tp-inspect-tests "${TP_INSPECT_ASSETS}/tp-inspects.json" "${TP_INSPECT_ORACLE}")
        set_tests_properties(native_tp_inspect_web PROPERTIES FIXTURES_REQUIRED "tp_inspect_tracks;tp_inspect_oracle")
    endif()
endif()

# The third-person knife attack against the website, and through the real simulation and a real replay.
if(BUILD_TESTING)
    add_executable(bunnyhop-native-third-person-swing-tests src/third_person_swing_tests.cpp src/ghost_slots.cpp)
    target_include_directories(bunnyhop-native-third-person-swing-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-third-person-swing-tests PRIVATE bunnyhop_core_native)
    find_program(THIRD_PERSON_SWING_BUN bun)
    if(THIRD_PERSON_SWING_BUN)
        set(THIRD_PERSON_SWING_ASSETS "${CMAKE_CURRENT_SOURCE_DIR}/../../target/native-assets")
        set(THIRD_PERSON_SWING_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/third-person-swing-oracle.json")
        add_test(NAME native_third_person_swing_oracle COMMAND "${THIRD_PERSON_SWING_BUN}" apps/native/src/third-person-swing-oracle.ts
            "${THIRD_PERSON_SWING_ASSETS}" "${THIRD_PERSON_SWING_ORACLE}")
        set_tests_properties(native_third_person_swing_oracle PROPERTIES
            WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP third_person_swing_oracle TIMEOUT 60)
        add_test(NAME native_third_person_swing COMMAND bunnyhop-native-third-person-swing-tests
            "${THIRD_PERSON_SWING_ASSETS}" "${THIRD_PERSON_SWING_ORACLE}")
        set_tests_properties(native_third_person_swing PROPERTIES
            FIXTURES_REQUIRED third_person_swing_oracle SKIP_RETURN_CODE 77 TIMEOUT 60)
    endif()
endif()

if(BUILD_TESTING)
    add_executable(bunnyhop-native-longjump-tests src/longjump_tests.cpp)
    target_include_directories(bunnyhop-native-longjump-tests PRIVATE include vendor src)
    target_compile_options(bunnyhop-native-longjump-tests PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    find_program(LONGJUMP_BUN bun)
    if(LONGJUMP_BUN)
        set(LONGJUMP_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/longjump-oracle.json")
        add_test(NAME native_longjump_oracle COMMAND "${LONGJUMP_BUN}" apps/native/src/longjump_oracle.ts "${LONGJUMP_ORACLE}")
        set_tests_properties(native_longjump_oracle PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP longjump_oracle)
        add_test(NAME native_longjump COMMAND bunnyhop-native-longjump-tests "${LONGJUMP_ORACLE}")
        set_tests_properties(native_longjump PROPERTIES FIXTURES_REQUIRED longjump_oracle)
    endif()
endif()

if(BUNNYHOP_BUILD_CLIENT)
    add_executable(bunnyhop-native-ghost-route-smoke EXCLUDE_FROM_ALL src/ghost_route_smoke.cpp src/ghost_slots.cpp)
    target_include_directories(bunnyhop-native-ghost-route-smoke PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-ghost-route-smoke PRIVATE
        bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    target_compile_definitions(bunnyhop-native-ghost-route-smoke PRIVATE
        BUNNYHOP_NATIVE_ASSET_ROOT="target/native-assets")
    add_executable(bunnyhop-native-effects-render-smoke EXCLUDE_FROM_ALL src/effects_render_smoke.cpp)
    target_include_directories(bunnyhop-native-effects-render-smoke PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-effects-render-smoke PRIVATE
        bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB)
    add_executable(bunnyhop-native-display-modes-smoke EXCLUDE_FROM_ALL src/display_modes_smoke.cpp)
    target_include_directories(bunnyhop-native-display-modes-smoke PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-display-modes-smoke PRIVATE
        bunnyhop_core_native SDL3::SDL3 OpenGL::GL ZLIB::ZLIB bunnyhop-native-text)
endif()

if(BUILD_TESTING)
    add_executable(bunnyhop-native-replay-viewer-tests src/replay_viewer_tests.cpp src/replay_player.cpp)
    target_include_directories(bunnyhop-native-replay-viewer-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-replay-viewer-tests PRIVATE bunnyhop_core_native)
    add_test(NAME native_replay_viewer COMMAND bunnyhop-native-replay-viewer-tests)
    add_executable(bunnyhop-native-replay-compare-tests src/replay_compare_tests.cpp)
    target_include_directories(bunnyhop-native-replay-compare-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-replay-compare-tests PRIVATE bunnyhop_core_native)
    target_compile_options(bunnyhop-native-replay-compare-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
endif()

if(BUILD_TESTING)
    add_executable(bunnyhop-native-landing-marker-tests src/landing_marker_tests.cpp)
    target_include_directories(bunnyhop-native-landing-marker-tests PRIVATE include vendor)
    target_link_libraries(bunnyhop-native-landing-marker-tests PRIVATE bunnyhop_core_native)
    target_compile_options(bunnyhop-native-landing-marker-tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/UNDEBUG> $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-UNDEBUG>)
    find_program(LANDING_BUN bun)
    if(LANDING_BUN)
        set(LANDING_ORACLE "${CMAKE_CURRENT_BINARY_DIR}/landing-marker-oracle.json")
        add_test(NAME native_landing_marker_oracle COMMAND "${LANDING_BUN}" apps/native/src/landing-marker-oracle.ts "${LANDING_ORACLE}")
        set_tests_properties(native_landing_marker_oracle PROPERTIES WORKING_DIRECTORY "${BUNNYHOP_ROOT}" FIXTURES_SETUP landing_oracle)
        add_test(NAME native_landing_marker_web COMMAND bunnyhop-native-landing-marker-tests "${LANDING_ORACLE}")
        set_tests_properties(native_landing_marker_web PROPERTIES FIXTURES_REQUIRED landing_oracle)
    endif()
endif()

if(BUILD_TESTING)
    add_executable(bunnyhop-native-race-ghost-imports-tests src/race_ghost_imports_tests.cpp src/ghost_slots.cpp)
    target_include_directories(bunnyhop-native-race-ghost-imports-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-race-ghost-imports-tests PRIVATE bunnyhop_core_native ZLIB::ZLIB)
    add_test(NAME native_race_ghost_imports COMMAND bunnyhop-native-race-ghost-imports-tests)
    add_executable(bunnyhop-native-ghost-route-only-tests src/ghost_route_only_tests.cpp src/ghost_slots.cpp)
    target_include_directories(bunnyhop-native-ghost-route-only-tests PRIVATE include vendor src)
    target_link_libraries(bunnyhop-native-ghost-route-only-tests PRIVATE bunnyhop_core_native ZLIB::ZLIB)
    add_test(NAME native_ghost_route_only COMMAND bunnyhop-native-ghost-route-only-tests)
endif()

# hud_theme.hpp inflates gzip data and is included almost everywhere. Windows finds zlib.h only
# through the vcpkg target, so every program links it; a new test can't break the Windows build.
find_package(ZLIB REQUIRED)
get_property(BUNNYHOP_ALL_TARGETS DIRECTORY PROPERTY BUILDSYSTEM_TARGETS)
foreach(target IN LISTS BUNNYHOP_ALL_TARGETS)
    get_target_property(target_type ${target} TYPE)
    if(target_type STREQUAL "EXECUTABLE")
        target_link_libraries(${target} PRIVATE ZLIB::ZLIB)
    endif()
endforeach()
