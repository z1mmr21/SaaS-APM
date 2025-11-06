#pragma once
#include <string>
#include <windows.h>

namespace apm {
    namespace utils {

        class HardwareId {
        public:
            // Получить или создать Agent ID на основе HWID
            static std::string getOrCreateAgentId();

        private:
            // Генерация Agent ID на основе HWID
            static std::string generateAgentId();

            // Получить HWID устройства
            static std::string getHardwareId();

            // Получить Volume Serial Number первого диска
            static std::string getDiskSerial();

            // Получить процессор ID
            static std::string getCpuId();

            // Создать SHA-256 хеш (упрощенный вариант)
            static std::string createHash(const std::string& input);

            // Сохранить Agent ID в реестр
            static bool saveToRegistry(const std::string& agentId);

            // Прочитать Agent ID из реестра
            static std::string readFromRegistry();

            // Константы
            static constexpr const char* REGISTRY_KEY = "SOFTWARE\\ApmMonitoring";
            static constexpr const char* REGISTRY_VALUE = "AgentId";
        };

    } // namespace utils
} // namespace apm