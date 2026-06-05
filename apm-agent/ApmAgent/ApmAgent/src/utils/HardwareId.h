#pragma once
#include <string>
#include <windows.h>

namespace apm {
    namespace utils {

        class HardwareId {
        public:
            static std::string getOrCreateAgentId();

        private:
            static std::string generateAgentId();
            static std::string getHardwareId();
            static std::string getDiskSerial();
            static std::string getCpuId();
            static std::string createHash(const std::string& input);
            static bool saveToRegistry(const std::string& agentId);
            static std::string readFromRegistry();

            static constexpr const char* REGISTRY_KEY = "SOFTWARE\\ApmMonitoring";
            static constexpr const char* REGISTRY_VALUE = "AgentId";
        };

    }
} 