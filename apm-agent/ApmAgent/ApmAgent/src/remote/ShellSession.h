#pragma once
#include <Windows.h>
#include <string>
#include <thread>
#include <atomic>
#include <functional>

namespace apm {
    namespace remote {

        class ShellSession {
        public:
            using OutputCallback = std::function<void(const std::string& data)>;

            ShellSession();
            ~ShellSession();

            bool start(OutputCallback onOutput, short cols = 120, short rows = 30);
            void stop();
            bool isActive() const { return active_.load(); }
            void sendInput(const std::string& input);
            void resize(short cols, short rows);

        private:
            void readLoop();

            HPCON hPC_ = nullptr;
            HANDLE hProcess_ = nullptr;
            HANDLE hPipeIn_ = nullptr;
            HANDLE hPipeOut_ = nullptr;
            std::thread readThread_;
            std::atomic<bool> active_{ false };
            OutputCallback onOutput_;
        };

    }
}
