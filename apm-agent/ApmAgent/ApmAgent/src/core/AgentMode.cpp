#include "AgentMode.h"
#include <spdlog/spdlog.h>
#include <nlohmann/json.hpp>
#include <algorithm>

namespace apm {
    namespace core {

        AgentPolicy::AgentPolicy()
            : policyMaxTier_(1)
            , shellEnabled_(false)
            , fileWriteEnabled_(false)
            , fileDeleteEnabled_(false)
            , maxSessionMinutes_(60)
            , rateLimitPerMinute_(10)
            , collectionIntervalSeconds_(5)
            , localMaxTier_(1) 
            , sessionActive_(false)
            , sessionMaxTier_(0)
        {
        }

        PolicyConfig AgentPolicy::getPolicy() const {
            PolicyConfig config;
            config.maxTier = getEffectiveMaxTier();
            config.shellEnabled = shellEnabled_.load();
            config.fileWriteEnabled = fileWriteEnabled_.load();
            config.fileDeleteEnabled = fileDeleteEnabled_.load();
            config.maxSessionMinutes = maxSessionMinutes_.load();
            config.rateLimitPerMinute = rateLimitPerMinute_.load();
            config.collectionIntervalSeconds = collectionIntervalSeconds_.load();
            return config;
        }

        int AgentPolicy::getCollectionInterval() const {
            return collectionIntervalSeconds_.load();
        }

        bool AgentPolicy::updateFromJson(const std::string& jsonResponse) {
            try {
                auto json = nlohmann::json::parse(jsonResponse);

                if (json.contains("maxTier")) {
                    int requestedTier = json["maxTier"].get<int>();
                    int localMax = localMaxTier_.load();
                    int effectiveTier = (std::min)(requestedTier, localMax);
                    policyMaxTier_ = effectiveTier;

                    if (requestedTier > localMax) {
                        spdlog::warn("Policy violation: backend requested tier {}, local max is {}. Using {}",
                            requestedTier, localMax, effectiveTier);
                    }
                }

                if (json.contains("shellEnabled")) shellEnabled_ = json["shellEnabled"].get<bool>();
                if (json.contains("fileWriteEnabled")) fileWriteEnabled_ = json["fileWriteEnabled"].get<bool>();
                if (json.contains("fileDeleteEnabled")) fileDeleteEnabled_ = json["fileDeleteEnabled"].get<bool>();
                if (json.contains("maxSessionMinutes")) maxSessionMinutes_ = json["maxSessionMinutes"].get<int>();
                if (json.contains("rateLimitPerMinute")) rateLimitPerMinute_ = json["rateLimitPerMinute"].get<int>();
                if (json.contains("collectionIntervalSeconds")) {
                    int interval = json["collectionIntervalSeconds"].get<int>();
                    interval = (std::max)(1, (std::min)(interval, 60));
                    collectionIntervalSeconds_ = interval;
                }

                auto policy = getPolicy();
                spdlog::info("Policy updated: maxTier={}, shell={}, fileWrite={}, interval={}s",
                    policy.maxTier, policy.shellEnabled, policy.fileWriteEnabled,
                    policy.collectionIntervalSeconds);

                return true;
            }
            catch (const std::exception& e) {
                spdlog::error("Failed to parse policy JSON: {}", e.what());
                return false;
            }
        }

        bool AgentPolicy::isTierAllowed(int tier) const {
            if (!sessionActive_.load()) {
                return false;
            }

            int effectiveMax = getEffectiveMaxTier();
            int sessionMax = sessionMaxTier_.load();

            return tier <= effectiveMax && tier <= sessionMax;
        }

        void AgentPolicy::setSessionActive(bool active, int sessionMaxTier) {
            sessionActive_ = active;
            if (active) {
                sessionMaxTier_ = sessionMaxTier;
                spdlog::info("Remote session started (maxTier: {})", sessionMaxTier);
            }
            else {
                sessionMaxTier_ = 0;
                spdlog::info("Remote session ended");
            }
        }

        int AgentPolicy::getEffectiveMaxTier() const {
            int local = localMaxTier_.load();
            int policy = policyMaxTier_.load();
            return (std::min)(local, policy);
        }

    } 
}
