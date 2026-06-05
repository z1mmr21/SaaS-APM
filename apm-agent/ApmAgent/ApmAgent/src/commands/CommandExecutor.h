#pragma once
#include <string>
#include <functional>
#include <nlohmann/json.hpp>
#include <windows.h>

namespace apm {
    namespace commands {

        struct CommandResult {
            int commandId;
            std::string status; // "completed", "failed", "rejected"
            std::string output;
            int exitCode;
            std::string error;
        };

        inline int getCommandTier(const std::string& commandType) {
            if (commandType == "process_list" || commandType == "service_list" ||
                commandType == "file_list" || commandType == "system_info" ||
                commandType == "file_read") {
                return 1;
            }
            if (commandType == "kill_process" || commandType == "start_process" ||
                commandType == "service_start" || commandType == "service_stop" ||
                commandType == "service_restart") {
                return 2;
            }
            if (commandType == "shell" || commandType == "file_write" || commandType == "file_delete") {
                return 3;
            }
            return 99; // Unknown = reject
        }

        class CommandExecutor {
        public:
            using ResultCallback = std::function<void(const CommandResult&)>;

            CommandExecutor();

            CommandResult execute(int commandId, const std::string& commandType,
                const nlohmann::json& payload, int timeoutSeconds);

        private:
            CommandResult executeProcessList(int commandId, const nlohmann::json& payload);
            CommandResult executeServiceList(int commandId, const nlohmann::json& payload);
            CommandResult executeFileList(int commandId, const nlohmann::json& payload);
            CommandResult executeFileRead(int commandId, const nlohmann::json& payload);
            CommandResult executeFileChunk(int commandId, const nlohmann::json& payload);
            CommandResult executeSystemInfo(int commandId, const nlohmann::json& payload);
            CommandResult executeEventLog(int commandId, const nlohmann::json& payload);
            CommandResult executeTaskList(int commandId, const nlohmann::json& payload);

            CommandResult executeKillProcess(int commandId, const nlohmann::json& payload);
            CommandResult executeStartProcess(int commandId, const nlohmann::json& payload);
            CommandResult executeServiceControl(int commandId, const std::string& action, const nlohmann::json& payload);

            CommandResult executeShell(int commandId, const nlohmann::json& payload, int timeoutSeconds);
            CommandResult executeFileWrite(int commandId, const nlohmann::json& payload);
            CommandResult executeFileDelete(int commandId, const nlohmann::json& payload);
        };

    } 
} 
