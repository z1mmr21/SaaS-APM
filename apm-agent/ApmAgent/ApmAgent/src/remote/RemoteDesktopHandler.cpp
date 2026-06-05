#define NOMINMAX
#include "RemoteDesktopHandler.h"
#include <spdlog/spdlog.h>
#include <chrono>

namespace apm {
    namespace remote {

        RemoteDesktopHandler::RemoteDesktopHandler() {}

        RemoteDesktopHandler::~RemoteDesktopHandler() {
            stop();
        }

        bool RemoteDesktopHandler::start(int quality, float scale, SendCallback sendCallback) {
            if (active_.load()) {
                spdlog::warn("RemoteDesktop: Already active");
                return false;
            }

            userQuality_.store(quality > 0 ? quality : 50);
            scale_.store(scale > 0.0f ? scale : 0.5f);
            sendCallback_ = sendCallback;
            frameSequence_ = 0;

            useDXGI_ = false;
            if (dxgiCapture_.initialize()) {
                useDXGI_ = true;
                spdlog::info("RemoteDesktop: Using DXGI Desktop Duplication (GPU-accelerated)");
            }
            else {
                spdlog::warn("RemoteDesktop: DXGI failed, falling back to GDI capture");
                if (!gdiCapture_.initialize()) {
                    spdlog::error("RemoteDesktop: Failed to initialize any screen capture");
                    return false;
                }
            }

            active_.store(true);
            captureThread_ = std::thread(&RemoteDesktopHandler::captureLoop, this);

            spdlog::info("RemoteDesktop: Started (quality={}, scale={:.2f}, method={}, fps=max)",
                quality, scale, useDXGI_ ? "DXGI" : "GDI");
            return true;
        }

        void RemoteDesktopHandler::stop() {
            if (!active_.load()) return;

            active_.store(false);
            if (captureThread_.joinable()) {
                captureThread_.join();
            }

            if (useDXGI_) {
                dxgiCapture_.shutdown();
            }
            else {
                gdiCapture_.shutdown();
            }
            sendCallback_ = nullptr;
            spdlog::info("RemoteDesktop: Stopped (sent {} frames)", frameSequence_);
        }

        void RemoteDesktopHandler::handleInput(const nlohmann::json& inputData) {
            if (!active_.load()) return;

            try {
                float scale = scale_.load();
                nlohmann::json adjusted = inputData;

                std::string inputType = inputData.value("inputType", "");
                if (inputType.find("mouse") != std::string::npos) {
                    int x = inputData.value("x", 0);
                    int y = inputData.value("y", 0);
                    if (scale > 0.0f && scale < 1.0f) {
                        adjusted["x"] = static_cast<int>(x / scale);
                        adjusted["y"] = static_cast<int>(y / scale);
                    }
                }

                input_.handleInput(adjusted);
            }
            catch (const std::exception& e) {
                spdlog::error("RemoteDesktop: Input error: {}", e.what());
            }
        }

        void RemoteDesktopHandler::captureLoop() {
            spdlog::info("RemoteDesktop: Capture loop started (method={}, fps=unlimited)",
                useDXGI_ ? "DXGI" : "GDI");

            while (active_.load()) {
                int currentQuality = userQuality_.load();
                float currentScale = scale_.load();

                ++frameSequence_;
                bool isKeyframe = (frameSequence_ % KEYFRAME_INTERVAL == 1) || frameSequence_ == 1;

                bool frameSent = false;
                if (useDXGI_) {
                    frameSent = captureWithDXGI(currentQuality, currentScale, isKeyframe);
                }
                else {
                    frameSent = captureWithGDI(currentQuality, currentScale);
                }

                if (!frameSent) {
                    std::this_thread::sleep_for(std::chrono::milliseconds(1));
                }
            }

            spdlog::info("RemoteDesktop: Capture loop ended");
        }

        bool RemoteDesktopHandler::captureWithDXGI(int quality, float scale, bool isKeyframe) {
            if (isKeyframe) {
                std::string base64Jpeg;
                if (!dxgiCapture_.captureFullFrame(base64Jpeg, quality, scale)) {
                    return false;
                }

                nlohmann::json payload;
                payload["type"] = "desktop.frame";
                payload["frameType"] = "full";
                payload["data"] = base64Jpeg;
                payload["width"] = static_cast<int>(dxgiCapture_.getScreenWidth() * scale);
                payload["height"] = static_cast<int>(dxgiCapture_.getScreenHeight() * scale);
                payload["sequence"] = frameSequence_;
                payload["quality"] = quality;

                auto cursor = dxgiCapture_.getCursorInfo(scale);
                payload["cursor"] = {
                    {"x", cursor.x},
                    {"y", cursor.y},
                    {"visible", cursor.visible},
                    {"type", cursor.cursorType}
                };

                if (sendCallback_ && !sendCallback_(payload.dump())) {
                    spdlog::warn("RemoteDesktop: Failed to send keyframe, stopping");
                    active_.store(false);
                    return false;
                }
                return true;
            }
            else {
                std::vector<DirtyTile> tiles;
                if (!dxgiCapture_.captureDirtyTiles(tiles, quality, scale)) {
                    return false;
                }

                if (tiles.empty()) {
                    return false;
                }

                nlohmann::json tilesJson = nlohmann::json::array();
                for (const auto& tile : tiles) {
                    tilesJson.push_back({
                        {"x", tile.x},
                        {"y", tile.y},
                        {"w", tile.w},
                        {"h", tile.h},
                        {"data", tile.base64Jpeg}
                    });
                }

                nlohmann::json payload;
                payload["type"] = "desktop.frame";
                payload["frameType"] = "tiles";
                payload["tiles"] = tilesJson;
                payload["width"] = static_cast<int>(dxgiCapture_.getScreenWidth() * scale);
                payload["height"] = static_cast<int>(dxgiCapture_.getScreenHeight() * scale);
                payload["sequence"] = frameSequence_;
                payload["tileCount"] = static_cast<int>(tiles.size());
                payload["quality"] = quality;

                auto cursor = dxgiCapture_.getCursorInfo(scale);
                payload["cursor"] = {
                    {"x", cursor.x},
                    {"y", cursor.y},
                    {"visible", cursor.visible},
                    {"type", cursor.cursorType}
                };

                if (sendCallback_ && !sendCallback_(payload.dump())) {
                    spdlog::warn("RemoteDesktop: Failed to send tile frame, stopping");
                    active_.store(false);
                    return false;
                }
                return true;
            }
        }

        bool RemoteDesktopHandler::captureWithGDI(int quality, float scale) {
            std::string base64Frame;
            if (!gdiCapture_.captureFrame(base64Frame, quality, scale)) {
                return false;
            }

            nlohmann::json payload;
            payload["type"] = "desktop.frame";
            payload["frameType"] = "full";
            payload["data"] = base64Frame;
            payload["width"] = static_cast<int>(gdiCapture_.getScreenWidth() * scale);
            payload["height"] = static_cast<int>(gdiCapture_.getScreenHeight() * scale);
            payload["sequence"] = frameSequence_;
            payload["quality"] = quality;

            if (sendCallback_ && !sendCallback_(payload.dump())) {
                spdlog::warn("RemoteDesktop: Failed to send frame, stopping");
                active_.store(false);
                return false;
            }
            return true;
        }

    }
}
