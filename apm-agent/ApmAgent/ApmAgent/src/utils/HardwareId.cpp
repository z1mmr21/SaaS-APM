#include "HardwareId.h"
#include <spdlog/spdlog.h>
#include <sstream>
#include <iomanip>
#include <intrin.h>

namespace apm {
    namespace utils {

        std::string HardwareId::getOrCreateAgentId() {
            // Сначала пытаемся прочитать из реестра
            std::string agentId = readFromRegistry();

            if (!agentId.empty()) {
                spdlog::info("Agent ID loaded from registry: {}", agentId);
                return agentId;
            }

            // Если нет - генерируем новый на основе HWID
            spdlog::info("Generating new Agent ID based on hardware...");
            agentId = generateAgentId();

            // Сохраняем в реестр
            if (saveToRegistry(agentId)) {
                spdlog::info("Agent ID saved to registry: {}", agentId);
            }
            else {
                spdlog::warn("Failed to save Agent ID to registry, will regenerate on next run");
            }

            return agentId;
        }

        std::string HardwareId::generateAgentId() {
            // Получаем HWID
            std::string hwid = getHardwareId();

            spdlog::debug("Hardware ID: {}", hwid);

            // Создаем хеш от HWID
            std::string hash = createHash(hwid);

            // Формат: agent_<hwid_hash>
            return "agent_" + hash;
        }

        std::string HardwareId::getHardwareId() {
            std::stringstream ss;

            // 1. CPU ID
            std::string cpuId = getCpuId();
            ss << cpuId;

            // 2. Disk Serial
            std::string diskSerial = getDiskSerial();
            ss << diskSerial;

            spdlog::debug("CPU ID: {}", cpuId);
            spdlog::debug("Disk Serial: {}", diskSerial);

            return ss.str();
        }

        std::string HardwareId::getCpuId() {
            int cpuInfo[4] = { 0 };
            __cpuid(cpuInfo, 1);

            std::stringstream ss;
            ss << std::hex << std::setfill('0')
                << std::setw(8) << cpuInfo[0]
                << std::setw(8) << cpuInfo[1]
                << std::setw(8) << cpuInfo[2]
                << std::setw(8) << cpuInfo[3];

            return ss.str();
        }

        std::string HardwareId::getDiskSerial() {
            DWORD volumeSerialNumber = 0;
            char volumeName[MAX_PATH + 1] = { 0 };
            char fileSystemName[MAX_PATH + 1] = { 0 };

            // Получаем serial number системного диска (C:)
            if (GetVolumeInformationA(
                "C:\\",
                volumeName,
                sizeof(volumeName),
                &volumeSerialNumber,
                NULL,
                NULL,
                fileSystemName,
                sizeof(fileSystemName)
            )) {
                std::stringstream ss;
                ss << std::hex << std::setfill('0') << std::setw(8) << volumeSerialNumber;
                return ss.str();
            }

            spdlog::warn("Failed to get disk serial number");
            return "";
        }

        std::string HardwareId::createHash(const std::string& input) {
            // DJB2 hash algorithm (простой но эффективный)
            unsigned long long hash = 5381;

            for (char c : input) {
                hash = ((hash << 5) + hash) + static_cast<unsigned char>(c);
            }

            // Конвертируем в hex строку (16 символов для 64-bit hash)
            std::stringstream ss;
            ss << std::hex << std::setw(16) << std::setfill('0') << hash;
            return ss.str();
        }

        bool HardwareId::saveToRegistry(const std::string& agentId) {
            HKEY hKey;
            LONG result;

            // Создаем ключ если не существует
            result = RegCreateKeyExA(
                HKEY_LOCAL_MACHINE,
                REGISTRY_KEY,
                0, NULL, REG_OPTION_NON_VOLATILE,
                KEY_WRITE, NULL, &hKey, NULL
            );

            if (result != ERROR_SUCCESS) {
                spdlog::error("Failed to create registry key: {} (error code: {})", REGISTRY_KEY, result);
                spdlog::warn("Run as Administrator to save Agent ID to registry");
                return false;
            }

            // Записываем значение
            result = RegSetValueExA(
                hKey, REGISTRY_VALUE, 0, REG_SZ,
                (const BYTE*)agentId.c_str(),
                (DWORD)(agentId.length() + 1)
            );

            RegCloseKey(hKey);

            if (result != ERROR_SUCCESS) {
                spdlog::error("Failed to write registry value: {}", result);
                return false;
            }

            return true;
        }

        std::string HardwareId::readFromRegistry() {
            HKEY hKey;
            char value[256] = { 0 };
            DWORD valueLength = sizeof(value);

            LONG result = RegOpenKeyExA(
                HKEY_LOCAL_MACHINE,
                REGISTRY_KEY,
                0, KEY_READ, &hKey
            );

            if (result != ERROR_SUCCESS) {
                return "";
            }

            result = RegQueryValueExA(
                hKey, REGISTRY_VALUE, NULL, NULL,
                (LPBYTE)value, &valueLength
            );

            RegCloseKey(hKey);

            if (result == ERROR_SUCCESS) {
                return std::string(value);
            }

            return "";
        }

    } // namespace utils
} // namespace apm
