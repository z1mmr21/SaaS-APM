#pragma once
#include <string>
#include <atomic>
#include <mutex>
#include <chrono>

namespace apm {
    namespace core {

        enum class CollectionMode {
            PASSIVE,  // Топ-N процессов, редкие обновления
            ACTIVE    // Все процессы, частые обновления
        };

        struct ModeConfig {
            CollectionMode mode;
            int intervalSeconds;
            int topProcessCount;
        };

        class AgentMode {
        public:
            AgentMode();

            // Получить текущий режим
            CollectionMode getMode() const;

            // Получить конфигурацию режима
            ModeConfig getModeConfig() const;

            // Установить режим
            void setMode(CollectionMode mode, int intervalSeconds = 0);

            // Обновить режим из JSON ответа
            bool updateFromJson(const std::string& jsonResponse);

            // Проверить нужно ли обновить режим с сервера
            bool shouldCheckMode(int checkIntervalSeconds) const;

            // Обновить время последней проверки
            void markModeChecked();

        private:
            std::atomic<CollectionMode> currentMode_;
            std::atomic<int> intervalSeconds_;
            std::atomic<int> topProcessCount_;

            mutable std::mutex mutex_;
            std::chrono::system_clock::time_point lastModeCheck_;
        };

    } // namespace core
} // namespace apm