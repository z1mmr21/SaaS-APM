#include "AgentMode.h"
#include <spdlog/spdlog.h>
#include <nlohmann/json.hpp>

namespace apm {
    namespace core {

        AgentMode::AgentMode()
            : currentMode_(CollectionMode::PASSIVE)
            , intervalSeconds_(60)
            , topProcessCount_(20)
            , lastModeCheck_(std::chrono::system_clock::now())
        {
        }

        CollectionMode AgentMode::getMode() const {
            return currentMode_.load();
        }

        ModeConfig AgentMode::getModeConfig() const {
            ModeConfig config;
            config.mode = currentMode_.load();
            config.intervalSeconds = intervalSeconds_.load();
            config.topProcessCount = topProcessCount_.load();
            return config;
        }

        void AgentMode::setMode(CollectionMode mode, int intervalSeconds) {
            CollectionMode oldMode = currentMode_.load();
            currentMode_ = mode;

            if (intervalSeconds > 0) {
                intervalSeconds_ = intervalSeconds;
            }

            if (oldMode != mode) {
                std::string modeStr = (mode == CollectionMode::ACTIVE) ? "ACTIVE" : "PASSIVE";
                spdlog::info("Agent mode changed to: {} (interval: {}s, topN: {})",
                    modeStr, intervalSeconds_.load(), topProcessCount_.load());
            }
        }

        bool AgentMode::updateFromJson(const std::string& jsonResponse) {
            try {
                auto json = nlohmann::json::parse(jsonResponse);

                if (!json.contains("mode")) {
                    return false;
                }

                std::string modeStr = json["mode"].get<std::string>();
                CollectionMode newMode = (modeStr == "active") ?
                    CollectionMode::ACTIVE : CollectionMode::PASSIVE;

                int interval = intervalSeconds_.load();
                if (json.contains("interval")) {
                    interval = json["interval"].get<int>();
                }

                if (json.contains("topProcessCount")) {
                    topProcessCount_ = json["topProcessCount"].get<int>();
                }

                setMode(newMode, interval);
                return true;

            }
            catch (const std::exception& e) {
                spdlog::error("Failed to parse mode JSON: {}", e.what());
                return false;
            }
        }

        bool AgentMode::shouldCheckMode(int checkIntervalSeconds) const {
            std::lock_guard<std::mutex> lock(mutex_);

            auto now = std::chrono::system_clock::now();
            auto elapsed = std::chrono::duration_cast<std::chrono::seconds>(
                now - lastModeCheck_).count();

            return elapsed >= checkIntervalSeconds;
        }

        void AgentMode::markModeChecked() {
            std::lock_guard<std::mutex> lock(mutex_);
            lastModeCheck_ = std::chrono::system_clock::now();
        }

    } // namespace core
} // namespace apm