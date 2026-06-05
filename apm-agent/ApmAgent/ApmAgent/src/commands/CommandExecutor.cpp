#include "CommandExecutor.h"
#include <spdlog/spdlog.h>
#include <windows.h>
#include <tlhelp32.h>
#include <psapi.h>
#include <sstream>
#include <filesystem>
#include <thread>

#pragma comment(lib, "psapi.lib")

namespace apm {
    namespace commands {

        static std::string base64Encode(const std::vector<uint8_t>& data) {
            static const char table[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            std::string encoded;
            encoded.reserve(((data.size() + 2) / 3) * 4);

            for (size_t i = 0; i < data.size(); i += 3) {
                uint32_t octet_a = data[i];
                uint32_t octet_b = (i + 1 < data.size()) ? data[i + 1] : 0;
                uint32_t octet_c = (i + 2 < data.size()) ? data[i + 2] : 0;
                uint32_t triple = (octet_a << 16) | (octet_b << 8) | octet_c;

                encoded += table[(triple >> 18) & 0x3F];
                encoded += table[(triple >> 12) & 0x3F];
                encoded += (i + 1 < data.size()) ? table[(triple >> 6) & 0x3F] : '=';
                encoded += (i + 2 < data.size()) ? table[triple & 0x3F] : '=';
            }
            return encoded;
        }

        static std::string wideToUtf8(const wchar_t* wstr) {
            if (!wstr || !wstr[0]) return "";
            int len = WideCharToMultiByte(CP_UTF8, 0, wstr, -1, NULL, 0, NULL, NULL);
            if (len <= 0) return "";
            std::string result(len - 1, '\0');
            WideCharToMultiByte(CP_UTF8, 0, wstr, -1, &result[0], len, NULL, NULL);
            return result;
        }

        static std::wstring utf8ToWide(const std::string& str) {
            if (str.empty()) return L"";
            int len = MultiByteToWideChar(CP_UTF8, 0, str.c_str(), -1, NULL, 0);
            if (len <= 0) return L"";
            std::wstring result(len - 1, L'\0');
            MultiByteToWideChar(CP_UTF8, 0, str.c_str(), -1, &result[0], len);
            return result;
        }

        CommandExecutor::CommandExecutor() {
        }

        CommandResult CommandExecutor::execute(int commandId, const std::string& commandType,
            const nlohmann::json& payload, int timeoutSeconds)
        {
            spdlog::info("Executing command {} (type: {})", commandId, commandType);

            try {
                if (commandType == "process_list") return executeProcessList(commandId, payload);
                if (commandType == "service_list") return executeServiceList(commandId, payload);
                if (commandType == "file_list") return executeFileList(commandId, payload);
                if (commandType == "file_read") return executeFileRead(commandId, payload);
                if (commandType == "file_chunk") return executeFileChunk(commandId, payload);
                if (commandType == "system_info") return executeSystemInfo(commandId, payload);
                if (commandType == "event_log") return executeEventLog(commandId, payload);
                if (commandType == "task_list") return executeTaskList(commandId, payload);

                if (commandType == "kill_process") return executeKillProcess(commandId, payload);
                if (commandType == "start_process") return executeStartProcess(commandId, payload);
                if (commandType == "service_start") return executeServiceControl(commandId, "start", payload);
                if (commandType == "service_stop") return executeServiceControl(commandId, "stop", payload);
                if (commandType == "service_restart") return executeServiceControl(commandId, "restart", payload);

                if (commandType == "shell") return executeShell(commandId, payload, timeoutSeconds);
                if (commandType == "file_write") return executeFileWrite(commandId, payload);
                if (commandType == "file_delete") return executeFileDelete(commandId, payload);

                return { commandId, "failed", "", -1, "Unknown command type: " + commandType };
            }
            catch (const std::exception& e) {
                spdlog::error("Command {} exception: {}", commandId, e.what());
                return { commandId, "failed", "", -1, std::string("Exception: ") + e.what() };
            }
        }


        CommandResult CommandExecutor::executeProcessList(int commandId, const nlohmann::json& payload) {
            nlohmann::json processes = nlohmann::json::array();

            HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if (snap == INVALID_HANDLE_VALUE) {
                return { commandId, "failed", "", -1, "Failed to create process snapshot" };
            }

            PROCESSENTRY32W pe;
            pe.dwSize = sizeof(pe);

            if (Process32FirstW(snap, &pe)) {
                do {
                    nlohmann::json proc;
                    proc["pid"] = pe.th32ProcessID;
                    proc["name"] = wideToUtf8(pe.szExeFile);
                    proc["threads"] = pe.cntThreads;
                    proc["parentPid"] = pe.th32ParentProcessID;

                    HANDLE hProc = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, pe.th32ProcessID);
                    if (hProc) {
                        PROCESS_MEMORY_COUNTERS pmc;
                        if (GetProcessMemoryInfo(hProc, &pmc, sizeof(pmc))) {
                            proc["memoryMb"] = pmc.WorkingSetSize / (1024 * 1024);
                        }
                        CloseHandle(hProc);
                    }

                    processes.push_back(proc);
                } while (Process32NextW(snap, &pe));
            }

            CloseHandle(snap);

            nlohmann::json result;
            result["processes"] = processes;
            result["count"] = processes.size();

            return { commandId, "completed", result.dump(), 0, "" };
        }

        CommandResult CommandExecutor::executeServiceList(int commandId, const nlohmann::json& payload) {
            nlohmann::json services = nlohmann::json::array();

            SC_HANDLE scm = OpenSCManagerW(NULL, NULL, SC_MANAGER_ENUMERATE_SERVICE);
            if (!scm) {
                return { commandId, "failed", "", -1, "Failed to open SCM" };
            }

            DWORD bytesNeeded = 0, servicesReturned = 0, resumeHandle = 0;
            EnumServicesStatusExW(scm, SC_ENUM_PROCESS_INFO, SERVICE_WIN32,
                SERVICE_STATE_ALL, NULL, 0, &bytesNeeded, &servicesReturned, &resumeHandle, NULL);

            std::vector<BYTE> buffer(bytesNeeded);
            auto serviceStatus = reinterpret_cast<ENUM_SERVICE_STATUS_PROCESSW*>(buffer.data());

            if (EnumServicesStatusExW(scm, SC_ENUM_PROCESS_INFO, SERVICE_WIN32,
                SERVICE_STATE_ALL, buffer.data(), bytesNeeded, &bytesNeeded,
                &servicesReturned, &resumeHandle, NULL))
            {
                for (DWORD i = 0; i < servicesReturned; i++) {
                    nlohmann::json svc;
                    svc["name"] = wideToUtf8(serviceStatus[i].lpServiceName);
                    svc["displayName"] = wideToUtf8(serviceStatus[i].lpDisplayName);
                    svc["pid"] = serviceStatus[i].ServiceStatusProcess.dwProcessId;

                    DWORD state = serviceStatus[i].ServiceStatusProcess.dwCurrentState;
                    svc["status"] = (state == SERVICE_RUNNING) ? "running" :
                        (state == SERVICE_STOPPED) ? "stopped" :
                        (state == SERVICE_PAUSED) ? "paused" : "other";

                    services.push_back(svc);
                }
            }

            CloseServiceHandle(scm);

            nlohmann::json result;
            result["services"] = services;
            result["count"] = services.size();

            return { commandId, "completed", result.dump(), 0, "" };
        }

        CommandResult CommandExecutor::executeFileList(int commandId, const nlohmann::json& payload) {
            std::string path = payload.value("path", "");

            if (path.empty() || path == "/" || path == "\\") {
                nlohmann::json entries = nlohmann::json::array();
                DWORD drives = GetLogicalDrives();
                for (int i = 0; i < 26; i++) {
                    if (drives & (1 << i)) {
                        char letter = 'A' + i;
                        std::string drivePath = std::string(1, letter) + ":\\";

                        nlohmann::json entry;
                        entry["name"] = drivePath;
                        entry["isDirectory"] = true;
                        entry["size"] = 0;
                        entry["modified"] = "";

                        std::wstring wDrive = utf8ToWide(drivePath);
                        UINT driveType = GetDriveTypeW(wDrive.c_str());
                        switch (driveType) {
                            case DRIVE_FIXED: entry["driveType"] = "Fixed"; break;
                            case DRIVE_REMOVABLE: entry["driveType"] = "Removable"; break;
                            case DRIVE_REMOTE: entry["driveType"] = "Network"; break;
                            case DRIVE_CDROM: entry["driveType"] = "CD-ROM"; break;
                            case DRIVE_RAMDISK: entry["driveType"] = "RAM Disk"; break;
                            default: entry["driveType"] = "Unknown"; break;
                        }

                        ULARGE_INTEGER totalBytes, freeBytes;
                        if (GetDiskFreeSpaceExW(wDrive.c_str(), NULL, &totalBytes, &freeBytes)) {
                            entry["totalBytes"] = totalBytes.QuadPart;
                            entry["freeBytes"] = freeBytes.QuadPart;
                        }

                        wchar_t volumeName[256] = {};
                        if (GetVolumeInformationW(wDrive.c_str(), volumeName, 256, NULL, NULL, NULL, NULL, 0)) {
                            entry["volumeLabel"] = wideToUtf8(volumeName);
                        }

                        entries.push_back(entry);
                    }
                }
                nlohmann::json result;
                result["path"] = "";
                result["entries"] = entries;
                result["count"] = entries.size();
                result["isDriveList"] = true;
                return { commandId, "completed", result.dump(), 0, "" };
            }

            nlohmann::json entries = nlohmann::json::array();
            std::wstring widePath = utf8ToWide(path);
            std::wstring searchPath = widePath + L"\\*";

            WIN32_FIND_DATAW fd;
            HANDLE hFind = FindFirstFileW(searchPath.c_str(), &fd);
            if (hFind == INVALID_HANDLE_VALUE) {
                return { commandId, "failed", "", -1, "Failed to list directory: " + path };
            }

            do {
                std::string name = wideToUtf8(fd.cFileName);
                if (name == "." || name == "..") continue;

                nlohmann::json entry;
                entry["name"] = name;
                entry["isDirectory"] = (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0;

                ULARGE_INTEGER size;
                size.LowPart = fd.nFileSizeLow;
                size.HighPart = fd.nFileSizeHigh;
                entry["size"] = size.QuadPart;

                SYSTEMTIME st;
                FileTimeToSystemTime(&fd.ftLastWriteTime, &st);
                char dateStr[64];
                sprintf_s(dateStr, "%04d-%02d-%02d %02d:%02d:%02d",
                    st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
                entry["modified"] = dateStr;

                entries.push_back(entry);
            } while (FindNextFileW(hFind, &fd));

            FindClose(hFind);

            nlohmann::json result;
            result["path"] = path;
            result["entries"] = entries;
            result["count"] = entries.size();

            return { commandId, "completed", result.dump(), 0, "" };
        }

        static bool isLikelyText(const uint8_t* data, size_t size) {
            size_t checkSize = (size < 8192) ? size : 8192;
            for (size_t i = 0; i < checkSize; i++) {
                uint8_t b = data[i];
                if (b == 0) return false; 
                if (b < 0x20 && b != '\r' && b != '\n' && b != '\t' && b != 0x1B) return false;
            }
            return true;
        }

        CommandResult CommandExecutor::executeFileRead(int commandId, const nlohmann::json& payload) {
            std::string path = payload.value("path", "");
            if (path.empty()) {
                return { commandId, "failed", "", -1, "Path is required" };
            }

            bool forceBase64 = payload.value("base64", false);

            std::wstring widePath = utf8ToWide(path);
            HANDLE hFile = CreateFileW(widePath.c_str(), GENERIC_READ, FILE_SHARE_READ,
                NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
            if (hFile == INVALID_HANDLE_VALUE) {
                return { commandId, "failed", "", -1, "Cannot open file: " + path };
            }

            LARGE_INTEGER fileSize;
            GetFileSizeEx(hFile, &fileSize);

            std::vector<uint8_t> buffer(static_cast<size_t>(fileSize.QuadPart));
            DWORD bytesRead = 0;
            ReadFile(hFile, buffer.data(), static_cast<DWORD>(fileSize.QuadPart), &bytesRead, NULL);
            CloseHandle(hFile);
            buffer.resize(bytesRead);

            nlohmann::json result;
            result["path"] = path;
            result["size"] = bytesRead;

            bool useBase64 = forceBase64 || !isLikelyText(buffer.data(), bytesRead);

            if (useBase64) {
                result["content"] = base64Encode(buffer);
                result["encoding"] = "base64";
            } else {
                result["content"] = std::string(reinterpret_cast<char*>(buffer.data()), bytesRead);
            }

            return { commandId, "completed", result.dump(), 0, "" };
        }

        CommandResult CommandExecutor::executeFileChunk(int commandId, const nlohmann::json& payload) {
            std::string path = payload.value("path", "");
            if (path.empty()) {
                return { commandId, "failed", "", -1, "Path is required" };
            }

            int64_t offset = payload.value("offset", (int64_t)0);
            int64_t chunkSize = payload.value("size", (int64_t)(2 * 1024 * 1024));

            std::wstring widePath = utf8ToWide(path);
            HANDLE hFile = CreateFileW(widePath.c_str(), GENERIC_READ, FILE_SHARE_READ,
                NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
            if (hFile == INVALID_HANDLE_VALUE) {
                return { commandId, "failed", "", -1, "Cannot open file: " + path };
            }

            LARGE_INTEGER fileSize;
            GetFileSizeEx(hFile, &fileSize);
            int64_t totalSize = fileSize.QuadPart;

            if (offset >= totalSize) {
                CloseHandle(hFile);
                nlohmann::json result;
                result["path"] = path;
                result["totalSize"] = totalSize;
                result["offset"] = offset;
                result["bytesRead"] = 0;
                result["content"] = "";
                result["encoding"] = "base64";
                return { commandId, "completed", result.dump(), 0, "" };
            }

            int64_t remaining = totalSize - offset;
            if (chunkSize > remaining) chunkSize = remaining;

            LARGE_INTEGER li;
            li.QuadPart = offset;
            SetFilePointerEx(hFile, li, NULL, FILE_BEGIN);

            std::vector<uint8_t> buffer(static_cast<size_t>(chunkSize));
            DWORD bytesRead = 0;
            ReadFile(hFile, buffer.data(), static_cast<DWORD>(chunkSize), &bytesRead, NULL);
            CloseHandle(hFile);
            buffer.resize(bytesRead);

            nlohmann::json result;
            result["path"] = path;
            result["totalSize"] = totalSize;
            result["offset"] = offset;
            result["bytesRead"] = bytesRead;
            result["content"] = base64Encode(buffer);
            result["encoding"] = "base64";

            return { commandId, "completed", result.dump(), 0, "" };
        }

        CommandResult CommandExecutor::executeSystemInfo(int commandId, const nlohmann::json& payload) {
            nlohmann::json info;

            wchar_t hostname[256];
            DWORD size = 256;
            GetComputerNameW(hostname, &size);
            info["hostname"] = wideToUtf8(hostname);

            wchar_t username[256];
            size = 256;
            GetUserNameW(username, &size);
            info["currentUser"] = wideToUtf8(username);

            MEMORYSTATUSEX memInfo;
            memInfo.dwLength = sizeof(memInfo);
            GlobalMemoryStatusEx(&memInfo);
            info["totalMemoryMb"] = memInfo.ullTotalPhys / (1024 * 1024);
            info["availableMemoryMb"] = memInfo.ullAvailPhys / (1024 * 1024);
            info["memoryUsagePercent"] = memInfo.dwMemoryLoad;

            SYSTEM_INFO sysInfo;
            GetSystemInfo(&sysInfo);
            info["processorCount"] = sysInfo.dwNumberOfProcessors;
            info["processorArchitecture"] = (sysInfo.wProcessorArchitecture == PROCESSOR_ARCHITECTURE_AMD64) ? "x64" : "x86";

            info["uptimeSeconds"] = GetTickCount64() / 1000;

            return { commandId, "completed", info.dump(), 0, "" };
        }


        CommandResult CommandExecutor::executeKillProcess(int commandId, const nlohmann::json& payload) {
            int pid = payload.value("pid", 0);
            if (pid == 0) {
                return { commandId, "failed", "", -1, "PID is required" };
            }

            HANDLE hProc = OpenProcess(PROCESS_TERMINATE, FALSE, pid);
            if (!hProc) {
                return { commandId, "failed", "", -1, "Cannot open process " + std::to_string(pid) };
            }

            BOOL result = TerminateProcess(hProc, 1);
            CloseHandle(hProc);

            if (result) {
                return { commandId, "completed", "Process " + std::to_string(pid) + " terminated", 0, "" };
            }
            return { commandId, "failed", "", -1, "Failed to terminate process " + std::to_string(pid) };
        }

        CommandResult CommandExecutor::executeStartProcess(int commandId, const nlohmann::json& payload) {
            std::string command = payload.value("command", "");
            if (command.empty()) {
                return { commandId, "failed", "", -1, "Command is required" };
            }

            STARTUPINFOW si;
            PROCESS_INFORMATION pi;
            ZeroMemory(&si, sizeof(si));
            si.cb = sizeof(si);
            ZeroMemory(&pi, sizeof(pi));

            std::wstring wideCmd = utf8ToWide(command);
            std::vector<wchar_t> cmdLine(wideCmd.begin(), wideCmd.end());
            cmdLine.push_back(L'\0');

            BOOL result = CreateProcessW(NULL, cmdLine.data(), NULL, NULL, FALSE,
                CREATE_NO_WINDOW, NULL, NULL, &si, &pi);

            if (!result) {
                return { commandId, "failed", "", -1, "Failed to start process: " + command };
            }

            DWORD newPid = pi.dwProcessId;
            CloseHandle(pi.hProcess);
            CloseHandle(pi.hThread);

            nlohmann::json output;
            output["pid"] = newPid;
            output["command"] = command;

            return { commandId, "completed", output.dump(), 0, "" };
        }

        CommandResult CommandExecutor::executeServiceControl(int commandId, const std::string& action,
            const nlohmann::json& payload)
        {
            std::string serviceName = payload.value("serviceName", "");
            if (serviceName.empty()) {
                return { commandId, "failed", "", -1, "Service name is required" };
            }

            SC_HANDLE scm = OpenSCManagerW(NULL, NULL, SC_MANAGER_ALL_ACCESS);
            if (!scm) {
                return { commandId, "failed", "", -1, "Cannot open SCM (run as admin?)" };
            }

            std::wstring wideName = utf8ToWide(serviceName);
            SC_HANDLE svc = OpenServiceW(scm, wideName.c_str(),
                SERVICE_START | SERVICE_STOP | SERVICE_QUERY_STATUS);
            if (!svc) {
                CloseServiceHandle(scm);
                return { commandId, "failed", "", -1, "Cannot open service: " + serviceName };
            }

            BOOL result = FALSE;
            if (action == "start") {
                result = StartServiceW(svc, 0, NULL);
            }
            else if (action == "stop" || action == "restart") {
                SERVICE_STATUS status;
                result = ControlService(svc, SERVICE_CONTROL_STOP, &status);

                if (action == "restart" && result) {
                    Sleep(2000);
                    result = StartServiceW(svc, 0, NULL);
                }
            }

            CloseServiceHandle(svc);
            CloseServiceHandle(scm);

            if (result) {
                return { commandId, "completed", "Service " + serviceName + " " + action + " OK", 0, "" };
            }

            DWORD err = GetLastError();
            return { commandId, "failed", "", (int)err,
                "Failed to " + action + " service " + serviceName + " (error: " + std::to_string(err) + ")" };
        }


        CommandResult CommandExecutor::executeShell(int commandId, const nlohmann::json& payload, int timeoutSeconds) {
            std::string command = payload.value("command", "");
            if (command.empty()) {
                return { commandId, "failed", "", -1, "Command is required" };
            }

            spdlog::info("Shell command {}: {}", commandId, command);

            SECURITY_ATTRIBUTES sa;
            sa.nLength = sizeof(sa);
            sa.bInheritHandle = TRUE;
            sa.lpSecurityDescriptor = NULL;

            HANDLE hStdoutRead, hStdoutWrite;
            if (!CreatePipe(&hStdoutRead, &hStdoutWrite, &sa, 0)) {
                return { commandId, "failed", "", -1, "Failed to create pipe" };
            }
            SetHandleInformation(hStdoutRead, HANDLE_FLAG_INHERIT, 0);

            STARTUPINFOW si;
            PROCESS_INFORMATION pi;
            ZeroMemory(&si, sizeof(si));
            si.cb = sizeof(si);
            si.hStdOutput = hStdoutWrite;
            si.hStdError = hStdoutWrite;
            si.dwFlags |= STARTF_USESTDHANDLES;
            ZeroMemory(&pi, sizeof(pi));

            std::wstring wideCmdLine = utf8ToWide("cmd.exe /c " + command);
            std::vector<wchar_t> cmdBuf(wideCmdLine.begin(), wideCmdLine.end());
            cmdBuf.push_back(L'\0');

            BOOL success = CreateProcessW(NULL, cmdBuf.data(), NULL, NULL, TRUE,
                CREATE_NO_WINDOW, NULL, NULL, &si, &pi);

            CloseHandle(hStdoutWrite);

            if (!success) {
                CloseHandle(hStdoutRead);
                return { commandId, "failed", "", -1, "Failed to execute: " + command };
            }

            std::string rawOutput;
            std::thread readerThread([&rawOutput, hStdoutRead]() {
                char buffer[8192];
                DWORD bytesRead;
                while (ReadFile(hStdoutRead, buffer, sizeof(buffer), &bytesRead, NULL) && bytesRead > 0) {
                    rawOutput.append(buffer, bytesRead);
                }
            });

            std::stringstream output;
            DWORD waitResult = WaitForSingleObject(pi.hProcess, timeoutSeconds * 1000);

            if (waitResult == WAIT_TIMEOUT) {
                TerminateProcess(pi.hProcess, 1);
                readerThread.join();
                CloseHandle(hStdoutRead);
                CloseHandle(pi.hProcess);
                CloseHandle(pi.hThread);
                return { commandId, "failed", rawOutput, -1, "Command timed out after " + std::to_string(timeoutSeconds) + "s" };
            }

            readerThread.join();

            if (!rawOutput.empty()) {
                UINT oemCp = GetOEMCP();
                int wideLen = MultiByteToWideChar(oemCp, 0, rawOutput.c_str(), (int)rawOutput.size(), NULL, 0);
                if (wideLen > 0) {
                    std::wstring wideStr(wideLen, L'\0');
                    MultiByteToWideChar(oemCp, 0, rawOutput.c_str(), (int)rawOutput.size(), &wideStr[0], wideLen);
                    int utf8Len = WideCharToMultiByte(CP_UTF8, 0, wideStr.c_str(), wideLen, NULL, 0, NULL, NULL);
                    if (utf8Len > 0) {
                        std::string utf8Str(utf8Len, '\0');
                        WideCharToMultiByte(CP_UTF8, 0, wideStr.c_str(), wideLen, &utf8Str[0], utf8Len, NULL, NULL);
                        output << utf8Str;
                    }
                } else {
                    output << rawOutput; // fallback
                }
            }

            DWORD exitCode;
            GetExitCodeProcess(pi.hProcess, &exitCode);

            CloseHandle(hStdoutRead);
            CloseHandle(pi.hProcess);
            CloseHandle(pi.hThread);

            return { commandId, (exitCode == 0) ? "completed" : "failed",
                output.str(), (int)exitCode, (exitCode != 0) ? "Exit code: " + std::to_string(exitCode) : "" };
        }

        CommandResult CommandExecutor::executeFileWrite(int commandId, const nlohmann::json& payload) {
            std::string path = payload.value("path", "");
            std::string content = payload.value("content", "");

            if (path.empty()) {
                return { commandId, "failed", "", -1, "Missing 'path' in payload" };
            }

            std::wstring widePath = utf8ToWide(path);
            HANDLE hFile = CreateFileW(widePath.c_str(), GENERIC_WRITE, 0, NULL,
                CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
            if (hFile == INVALID_HANDLE_VALUE) {
                return { commandId, "failed", "", -1,
                    "Cannot open file for writing: " + std::to_string(GetLastError()) };
            }

            DWORD written = 0;
            BOOL ok = WriteFile(hFile, content.c_str(), (DWORD)content.size(), &written, NULL);
            CloseHandle(hFile);

            if (!ok) {
                return { commandId, "failed", "", -1,
                    "WriteFile failed: " + std::to_string(GetLastError()) };
            }

            return { commandId, "completed",
                "Written " + std::to_string(written) + " bytes to " + path, 0, "" };
        }

        CommandResult CommandExecutor::executeFileDelete(int commandId, const nlohmann::json& payload) {
            std::string path = payload.value("path", "");

            if (path.empty()) {
                return { commandId, "failed", "", -1, "Missing 'path' in payload" };
            }

            std::wstring widePath = utf8ToWide(path);
            if (!DeleteFileW(widePath.c_str())) {
                DWORD err = GetLastError();
                if (err == ERROR_FILE_NOT_FOUND) {
                    return { commandId, "failed", "", -1, "File not found: " + path };
                }
                return { commandId, "failed", "", -1,
                    "DeleteFile failed: " + std::to_string(err) };
            }

            return { commandId, "completed", "Deleted: " + path, 0, "" };
        }

        CommandResult CommandExecutor::executeEventLog(int commandId, const nlohmann::json& payload) {
            std::string logName = payload.value("logName", "System");
            int count = payload.value("count", 100);
            std::string level = payload.value("level", "");

            const std::string levelMap =
                "@{N='LevelDisplayName';E={switch($_.Level){"
                "1{'Critical'}2{'Error'}3{'Warning'}4{'Information'}5{'Verbose'}default{'Unknown'}}}}";

            std::string psScript;
            if (level.empty()) {
                psScript = "$r=@(Get-WinEvent -LogName '" + logName + "' -MaxEvents " + std::to_string(count) +
                    " -EA 0 | Select-Object TimeCreated," + levelMap + ",ProviderName,Id,Message);"
                    "if($r.Count -gt 0){ConvertTo-Json $r -Compress -Depth 2}else{'[]'}";
            }
            else {
                int levelNum = 4;
                if (level == "critical") levelNum = 1;
                else if (level == "error") levelNum = 2;
                else if (level == "warning") levelNum = 3;
                else if (level == "verbose") levelNum = 5;

                psScript = "$r=@(Get-WinEvent -FilterHashtable @{LogName='" + logName +
                    "';Level=" + std::to_string(levelNum) + "} -MaxEvents " + std::to_string(count) +
                    " -EA 0 | Select-Object TimeCreated," + levelMap + ",ProviderName,Id,Message);"
                    "if($r.Count -gt 0){ConvertTo-Json $r -Compress -Depth 2}else{'[]'}";
            }

            nlohmann::json shellPayload;
            shellPayload["command"] = "powershell -NoProfile -Command \"" + psScript + "\"";
            auto result = executeShell(commandId, shellPayload, 30);

            if (result.status == "completed" && !result.output.empty()) {
                try {
                    auto events = nlohmann::json::parse(result.output);
                    if (!events.is_array()) events = nlohmann::json::array({ events });

                    nlohmann::json wrapped;
                    wrapped["events"] = events;
                    wrapped["logName"] = logName;
                    wrapped["count"] = events.size();
                    result.output = wrapped.dump();
                }
                catch (...) {
                }
            }

            return result;
        }

        CommandResult CommandExecutor::executeTaskList(int commandId, const nlohmann::json& payload) {
            bool includeSystem = payload.value("includeSystem", false);

            std::string filter = includeSystem
                ? ""
                : " | Where-Object {$_.TaskPath -notlike '\\Microsoft\\*'}";

            std::string psScript =
                "$r=@(Get-ScheduledTask" + filter + " | ForEach-Object {"
                "$i=Get-ScheduledTaskInfo -TaskName $_.TaskName -TaskPath $_.TaskPath -EA 0;"
                "[PSCustomObject]@{"
                "Name=$_.TaskName;"
                "Path=$_.TaskPath;"
                "State=$_.State.ToString();"
                "Description=$_.Description;"
                "LastRunTime=$(if($i -and $i.LastRunTime.Year -gt 1999){$i.LastRunTime.ToString('o')}else{$null});"
                "NextRunTime=$(if($i -and $i.NextRunTime.Year -gt 1999){$i.NextRunTime.ToString('o')}else{$null});"
                "LastResult=$(if($i){$i.LastTaskResult}else{0})"
                "}});"
                "if($r.Count -gt 0){ConvertTo-Json $r -Compress -Depth 2}else{'[]'}";

            nlohmann::json shellPayload;
            shellPayload["command"] = "powershell -NoProfile -Command \"" + psScript + "\"";
            auto result = executeShell(commandId, shellPayload, 60);

            if (result.status == "completed" && !result.output.empty()) {
                try {
                    auto tasks = nlohmann::json::parse(result.output);
                    if (!tasks.is_array()) tasks = nlohmann::json::array({ tasks });

                    nlohmann::json wrapped;
                    wrapped["tasks"] = tasks;
                    wrapped["count"] = tasks.size();
                    result.output = wrapped.dump();
                } catch (...) {
                }
            }

            return result;
        }

    }
} 
