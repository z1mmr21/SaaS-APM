#pragma once
#include <string>
#include <atomic>
#include <mutex>
#include <chrono>

namespace apm {
    namespace core {

        struct PolicyConfig {
            int maxTier;
            bool shellEnabled;
            bool fileWriteEnabled;
            bool fileDeleteEnabled;
            int maxSessionMinutes;
            int rateLimitPerMinute;
            int collectionIntervalSeconds;
        };

        class AgentPolicy {
        public:
            AgentPolicy();
            PolicyConfig getPolicy() const;
            int getCollectionInterval() const;
            bool updateFromJson(const std::string& jsonResponse);
            bool isTierAllowed(int tier) const;
            int getLocalMaxTier() const { return localMaxTier_.load(); }
            void setLocalMaxTier(int tier) { localMaxTier_ = tier; }
            bool hasActiveSession() const { return sessionActive_.load(); }
            void setSessionActive(bool active, int sessionMaxTier = 0);
            int getSessionMaxTier() const { return sessionMaxTier_.load(); }
            int getEffectiveMaxTier() const;

        private:
            std::atomic<int> policyMaxTier_;
            std::atomic<bool> shellEnabled_;
            std::atomic<bool> fileWriteEnabled_;
            std::atomic<bool> fileDeleteEnabled_;
            std::atomic<int> maxSessionMinutes_;
            std::atomic<int> rateLimitPerMinute_;
            std::atomic<int> collectionIntervalSeconds_;

            std::atomic<int> localMaxTier_;

            std::atomic<bool> sessionActive_;
            std::atomic<int> sessionMaxTier_;

            mutable std::mutex mutex_;
        };

    } 
} 
