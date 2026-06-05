#include "RegistrationManager.h"
#include "../utils/HardwareId.h"
#include "../utils/StringUtils.h"
#include "../transport/HttpClient.h"
#include <spdlog/spdlog.h>
#include <nlohmann/json.hpp>

namespace apm {
    namespace auth {

        RegistrationManager::RegistrationManager(const std::string& serverBaseUrl, int timeoutSeconds)
            : serverBaseUrl_(serverBaseUrl)
            , timeoutSeconds_(timeoutSeconds)
        {
        }

        bool RegistrationManager::checkRegistration() {
            token_ = loadTokenFromRegistry();
            if (token_.empty()) {
                spdlog::info("No auth token found in registry");
                return false;
            }

            agentId_ = loadAgentIdFromRegistry();

            spdlog::info("Auth token loaded from registry");
            spdlog::info("Agent ID: {}", agentId_);
            return true;
        }

        bool RegistrationManager::validateTokenWithServer() {
            if (token_.empty() || agentId_.empty()) return false;

            try {
                transport::HttpClient httpClient(serverBaseUrl_, timeoutSeconds_);
                httpClient.setHeader("Authorization", "Bearer " + token_);

                auto response = httpClient.get("/api/agents/" + agentId_ + "/mode");

                if (response.statusCode == 401 || response.statusCode == 403) {
                    spdlog::warn("Token validation failed: server returned {}", response.statusCode);
                    return false;
                }

                if (response.success) {
                    spdlog::info("Token validated successfully with server");
                    return true;
                }

                if (response.statusCode == 404) {
                    spdlog::warn("Token validation failed: agent not found on server");
                    return false;
                }

                spdlog::warn("Token validation: server returned {} (assuming valid)", response.statusCode);
                return true;
            }
            catch (const std::exception& e) {
                spdlog::warn("Token validation failed (network): {} — assuming valid", e.what());
                return true;
            }
        }

        void RegistrationManager::clearRegistration() {
            spdlog::info("Clearing saved registration data from registry");
            token_.clear();
            agentId_.clear();

            HKEY hKey;
            if (RegOpenKeyExA(HKEY_LOCAL_MACHINE, REGISTRY_KEY, 0, KEY_WRITE, &hKey) == ERROR_SUCCESS) {
                RegDeleteValueA(hKey, REGISTRY_TOKEN_VALUE);
                RegDeleteValueA(hKey, "AgentId");
                RegCloseKey(hKey);
            }
        }

        bool RegistrationManager::registerWithCode(const std::string& code) {
            std::string hardwareId = utils::HardwareId::getOrCreateAgentId();
            spdlog::info("Hardware ID: {}", hardwareId);

            auto result = activateAgent(code, hardwareId);

            if (!result.success) {
                spdlog::error("Registration failed: {}", result.error);
                return false;
            }

            if (!saveTokenToRegistry(result.token)) {
                spdlog::error("Failed to save auth token to registry");
                spdlog::warn("Agent will need to re-register on next run");
            }

            token_ = result.token;
            agentId_ = result.agentId;

            spdlog::info("Registration successful! Agent ID: {}", agentId_);
            return true;
        }

        ActivationResult RegistrationManager::activateAgent(const std::string& code, const std::string& hardwareId) {
            ActivationResult result;
            result.success = false;

            try {
                transport::HttpClient httpClient(serverBaseUrl_, timeoutSeconds_);

                nlohmann::json payload;
                payload["code"] = code;
                payload["hardwareId"] = hardwareId;

                spdlog::info("Activating agent with code: {}...", code.substr(0, 3) + "***");

                auto response = httpClient.post("/api/registration/activate", payload);

                if (!response.success) {
                    try {
                        auto errorJson = nlohmann::json::parse(response.body);
                        if (errorJson.contains("error")) {
                            result.error = errorJson["error"].get<std::string>();
                        }
                        else {
                            result.error = "Server returned status " + std::to_string(response.statusCode);
                        }
                    }
                    catch (...) {
                        result.error = "Server returned status " + std::to_string(response.statusCode);
                    }
                    return result;
                }

                auto json = nlohmann::json::parse(response.body);

                if (!json.contains("token") || !json.contains("agentId")) {
                    result.error = "Invalid server response: missing token or agentId";
                    return result;
                }

                result.success = true;
                result.token = json["token"].get<std::string>();
                result.agentId = json["agentId"].get<std::string>();

                if (json.contains("message")) {
                    spdlog::info("Server message: {}", json["message"].get<std::string>());
                }

                return result;
            }
            catch (const std::exception& e) {
                result.error = std::string("Connection error: ") + e.what();
                return result;
            }
        }


        std::string RegistrationManager::loadTokenFromRegistry() {
            HKEY hKey;
            char value[1024] = { 0 };
            DWORD valueLength = sizeof(value);

            LONG res = RegOpenKeyExA(
                HKEY_LOCAL_MACHINE,
                REGISTRY_KEY,
                0, KEY_READ, &hKey
            );

            if (res != ERROR_SUCCESS) {
                return "";
            }

            res = RegQueryValueExA(
                hKey, REGISTRY_TOKEN_VALUE, NULL, NULL,
                (LPBYTE)value, &valueLength
            );

            RegCloseKey(hKey);

            if (res == ERROR_SUCCESS && valueLength > 1) {
                return std::string(value);
            }

            return "";
        }

        bool RegistrationManager::saveTokenToRegistry(const std::string& token) {
            HKEY hKey;
            LONG res;

            res = RegCreateKeyExA(
                HKEY_LOCAL_MACHINE,
                REGISTRY_KEY,
                0, NULL, REG_OPTION_NON_VOLATILE,
                KEY_WRITE, NULL, &hKey, NULL
            );

            if (res != ERROR_SUCCESS) {
                spdlog::error("Failed to create/open registry key (error: {}). Run as Administrator.", res);
                return false;
            }

            res = RegSetValueExA(
                hKey, REGISTRY_TOKEN_VALUE, 0, REG_SZ,
                (const BYTE*)token.c_str(),
                (DWORD)(token.length() + 1)
            );

            RegCloseKey(hKey);

            if (res != ERROR_SUCCESS) {
                spdlog::error("Failed to write auth token to registry (error: {})", res);
                return false;
            }

            return true;
        }

        std::string RegistrationManager::loadAgentIdFromRegistry() {
            HKEY hKey;
            char value[256] = { 0 };
            DWORD valueLength = sizeof(value);

            LONG res = RegOpenKeyExA(
                HKEY_LOCAL_MACHINE,
                REGISTRY_KEY,
                0, KEY_READ, &hKey
            );

            if (res != ERROR_SUCCESS) {
                return "";
            }

            res = RegQueryValueExA(
                hKey, "AgentId", NULL, NULL,
                (LPBYTE)value, &valueLength
            );

            RegCloseKey(hKey);

            if (res == ERROR_SUCCESS) {
                return std::string(value);
            }

            return "";
        }

    } 
}
