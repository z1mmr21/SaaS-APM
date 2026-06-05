#pragma once
#include <string>
#include <windows.h>

namespace apm {
    namespace auth {

        struct ActivationResult {
            bool success;
            std::string token;
            std::string agentId;
            std::string error;
        };

        class RegistrationManager {
        public:
            RegistrationManager(const std::string& serverBaseUrl, int timeoutSeconds = 30);
            bool checkRegistration();
            bool validateTokenWithServer();
            void clearRegistration();
            bool registerWithCode(const std::string& code);
            std::string getToken() const { return token_; }
            std::string getAgentId() const { return agentId_; }

        private:
            std::string loadTokenFromRegistry();
            bool saveTokenToRegistry(const std::string& token);
            std::string loadAgentIdFromRegistry();
            ActivationResult activateAgent(const std::string& code, const std::string& hardwareId);
            std::string serverBaseUrl_;
            int timeoutSeconds_;
            std::string token_;
            std::string agentId_;
            static constexpr const char* REGISTRY_KEY = "SOFTWARE\\ApmMonitoring";
            static constexpr const char* REGISTRY_TOKEN_VALUE = "AuthToken";
        };

    } 
} 
