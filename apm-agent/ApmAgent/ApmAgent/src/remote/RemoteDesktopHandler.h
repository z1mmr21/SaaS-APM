#pragma once
#include "DXGICapture.h"
#include "ScreenCapture.h"
#include "InputSimulator.h"
#include <thread>
#include <atomic>
#include <functional>
#include <nlohmann/json.hpp>

namespace apm {
    namespace remote {

        class RemoteDesktopHandler {
        public:
            using SendCallback = std::function<bool(const std::string& jsonPayload)>;

            RemoteDesktopHandler();
            ~RemoteDesktopHandler();

            bool start(int quality, float scale, SendCallback sendCallback);
            void stop();
            bool isActive() const { return active_.load(); }

            void handleInput(const nlohmann::json& inputData);

            void setQuality(int quality) { userQuality_.store(quality); }
            void setScale(float scale) { scale_.store(scale); }

        private:
            void captureLoop();
            bool captureWithDXGI(int quality, float scale, bool isKeyframe);
            bool captureWithGDI(int quality, float scale);

            DXGICapture dxgiCapture_;
            ScreenCapture gdiCapture_;      // Fallback
            bool useDXGI_ = false;

            InputSimulator input_;
            std::thread captureThread_;
            std::atomic<bool> active_{false};
            std::atomic<int> userQuality_{50};
            std::atomic<float> scale_{0.5f};
            SendCallback sendCallback_;

            uint64_t frameSequence_ = 0;
            static const int KEYFRAME_INTERVAL = 50;
        };

    }
}
