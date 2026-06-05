#include <winsock2.h>
#include <ws2tcpip.h>
#pragma comment(lib, "ws2_32.lib")

#include "Agent.h"
#include <spdlog/spdlog.h>
#include <chrono>
#include <thread>
#include <future>
#include <algorithm>

namespace apm {
    namespace core {

        Agent::Agent(const Config& config, const std::string& authToken)
            : config_(config)
            , authToken_(authToken)
            , running_(false)
            , deregistered_(false)
            , useWebSocket_(false)
        {
            systemBuffer_ = std::make_unique<transport::MetricBuffer>(500);
            processBuffer_ = std::make_unique<transport::MetricBuffer>(10000);

            httpClient_ = std::make_unique<transport::HttpClient>(
                config_.getServerConfig().url,
                config_.getServerConfig().timeoutSeconds
            );
            httpClient_->setHeader("Authorization", "Bearer " + authToken_);

            wsClient_ = std::make_unique<transport::WebSocketClient>(
                config_.getServerConfig().url, authToken_);
            wsClient_->setMessageCallback([this](const std::string& msg) {
                onWebSocketMessage(msg);
            });

            commandExecutor_ = std::make_unique<commands::CommandExecutor>();

            remoteDesktop_ = std::make_unique<remote::RemoteDesktopHandler>();
            shellSession_ = std::make_unique<remote::ShellSession>();
        }

        Agent::~Agent() {
            stop();
        }

        void Agent::addCollector(std::unique_ptr<collectors::IMetricCollector> collector) {
            systemCollectors_.push_back(std::move(collector));
        }

        void Agent::setProcessCollector(std::unique_ptr<collectors::ProcessCollector> collector) {
            processCollector_ = std::move(collector);
        }

        bool Agent::start() {
            if (running_) {
                spdlog::warn("Agent is already running");
                return false;
            }

            spdlog::info("Starting APM Agent...");
            spdlog::info("Agent ID: {}", config_.getAgentId());
            spdlog::info("System collectors: {}", systemCollectors_.size());
            spdlog::info("Local max tier: {}", policy_.getLocalMaxTier());

            running_ = true;
            lastSystemCollection_ = std::chrono::system_clock::now();
            lastProcessCollection_ = std::chrono::system_clock::now();

            workerThread_ = std::thread(&Agent::mainLoop, this);

            spdlog::info("APM Agent started successfully");
            return true;
        }

        void Agent::stop() {
            if (!running_) {
                return;
            }

            spdlog::info("Stopping APM Agent...");
            running_ = false;

            if (remoteDesktop_ && remoteDesktop_->isActive()) {
                remoteDesktop_->stop();
            }
            if (shellSession_ && shellSession_->isActive()) {
                shellSession_->stop();
            }

            if (wsClient_) {
                wsClient_->stopReceiveLoop();
                wsClient_->disconnect();
                useWebSocket_ = false;
            }

            if (workerThread_.joinable()) {
                workerThread_.join();
            }

            {
                std::lock_guard<std::mutex> lock(commandFuturesMutex_);
                for (auto& f : commandFutures_) {
                    if (f.valid()) {
                        if (f.wait_for(std::chrono::seconds(5)) == std::future_status::timeout) {
                            spdlog::warn("Command thread did not finish in time");
                        }
                    }
                }
                commandFutures_.clear();
            }

            if (!systemBuffer_->isEmpty()) {
                spdlog::info("Flushing remaining system metrics...");
                sendSystemMetrics();
            }
            if (!processBuffer_->isEmpty()) {
                spdlog::info("Flushing remaining process metrics...");
                sendProcessSnapshot();
            }

            spdlog::info("APM Agent stopped");
        }

        void Agent::mainLoop() {
            spdlog::info("Agent main loop started");

            reportSystemInfo();

            connectWebSocket();
            lastWsReconnectAttempt_ = std::chrono::system_clock::now();

            while (running_) {
                auto now = std::chrono::system_clock::now();

                if (!useWebSocket_) {
                    auto wsElapsed = std::chrono::duration_cast<std::chrono::seconds>(
                        now - lastWsReconnectAttempt_).count();
                    if (wsElapsed >= wsReconnectInterval_) {
                        connectWebSocket();
                        lastWsReconnectAttempt_ = now;
                        if (!useWebSocket_) {
                            wsReconnectInterval_ = (std::min)(wsReconnectInterval_ * 2, 120);
                            spdlog::debug("WebSocket reconnect backoff: {}s", wsReconnectInterval_);
                        }
                    }
                }
                else if (wsClient_ && !wsClient_->isConnected()) {
                    spdlog::warn("WebSocket disconnected, falling back to HTTP");
                    useWebSocket_ = false;
                    wsReconnectInterval_ = 10;
                    lastWsReconnectAttempt_ = now;
                }

                int collectionInterval = policy_.getCollectionInterval();

                auto elapsedSystem = std::chrono::duration_cast<std::chrono::seconds>(
                    now - lastSystemCollection_).count();

                if (elapsedSystem >= collectionInterval) {
                    collectSystemMetrics();
                    sendSystemMetrics();
                    lastSystemCollection_ = now;
                }

                if (processCollector_) {
                    auto elapsedProcess = std::chrono::duration_cast<std::chrono::seconds>(
                        now - lastProcessCollection_).count();

                    if (elapsedProcess >= collectionInterval) {
                        collectProcessMetrics();
                        sendProcessSnapshot();
                        lastProcessCollection_ = now;
                    }
                }

                std::this_thread::sleep_for(std::chrono::seconds(1));
            }

            spdlog::info("Agent main loop stopped");
        }

        void Agent::collectSystemMetrics() {
            spdlog::debug("Collecting system metrics...");

            int totalMetrics = 0;
            auto startTime = std::chrono::high_resolution_clock::now();

            for (auto& collector : systemCollectors_) {
                if (!collector->isEnabled()) continue;

                try {
                    auto metrics = collector->collect();
                    systemBuffer_->add(metrics);
                    totalMetrics += metrics.size();
                }
                catch (const std::exception& e) {
                    spdlog::error("Error collecting from {}: {}",
                        collector->getName(), e.what());
                }
            }

            auto endTime = std::chrono::high_resolution_clock::now();
            auto duration = std::chrono::duration_cast<std::chrono::milliseconds>(
                endTime - startTime).count();

            spdlog::debug("Collected {} system metrics in {} ms", totalMetrics, duration);
        }

        void Agent::collectProcessMetrics() {
            if (!processCollector_) return;

            auto startTime = std::chrono::high_resolution_clock::now();

            processCollector_->setCollectAll(true);

            try {
                auto metrics = processCollector_->collect();
                processBuffer_->add(metrics);

                auto endTime = std::chrono::high_resolution_clock::now();
                auto duration = std::chrono::duration_cast<std::chrono::milliseconds>(
                    endTime - startTime).count();

                spdlog::debug("Collected {} process metrics in {} ms",
                    metrics.size(), duration);
            }
            catch (const std::exception& e) {
                spdlog::error("Error collecting processes: {}", e.what());
            }
        }

        void Agent::sendSystemMetrics() {
            if (systemBuffer_->isEmpty()) return;

            auto metrics = systemBuffer_->flush();

            nlohmann::json jsonArray = nlohmann::json::array();
            for (const auto& metric : metrics) {
                jsonArray.push_back(metric.toJson());
            }

            nlohmann::json payload;
            payload["agentId"] = config_.getAgentId();
            payload["timestamp"] = std::chrono::system_clock::to_time_t(
                std::chrono::system_clock::now());
            payload["metrics"] = jsonArray;

            if (useWebSocket_ && wsClient_ && wsClient_->isConnected()) {
                payload["type"] = "metrics.system";
                if (wsClient_->send(payload.dump())) {
                    spdlog::debug("WS: System metrics sent ({} metrics)", metrics.size());
                    return;
                }
                spdlog::warn("WS: Send failed, falling back to HTTP");
                useWebSocket_ = false;
            }

            // HTTP fallback
            try {
                auto response = httpClient_->post("/api/metrics", payload);
                if (response.success) {
                    spdlog::debug("HTTP: System metrics sent (status: {})", response.statusCode);
                }
                else {
                    spdlog::error("HTTP: Failed to send system metrics (status: {})", response.statusCode);
                    if (systemBuffer_->size() < 400) {
                        systemBuffer_->add(metrics);
                    }
                }
            }
            catch (const std::exception& e) {
                spdlog::error("HTTP: Exception sending metrics: {}", e.what());
                if (systemBuffer_->size() < 400) {
                    systemBuffer_->add(metrics);
                }
            }
        }


        void Agent::reportSystemInfo() {
            try {
                nlohmann::json info;
                info["agentId"] = config_.getAgentId();

                wchar_t hostname[256];
                DWORD size = 256;
                if (GetComputerNameW(hostname, &size)) {
                    int len = WideCharToMultiByte(CP_UTF8, 0, hostname, -1, NULL, 0, NULL, NULL);
                    std::string utf8(len - 1, '\0');
                    WideCharToMultiByte(CP_UTF8, 0, hostname, -1, &utf8[0], len, NULL, NULL);
                    info["hostname"] = utf8;
                }

                OSVERSIONINFOEXW osvi;
                ZeroMemory(&osvi, sizeof(osvi));
                osvi.dwOSVersionInfoSize = sizeof(osvi);
                typedef NTSTATUS(WINAPI* RtlGetVersionPtr)(PRTL_OSVERSIONINFOW);
                auto ntdll = GetModuleHandleW(L"ntdll.dll");
                if (ntdll) {
                    auto rtlGetVersion = (RtlGetVersionPtr)GetProcAddress(ntdll, "RtlGetVersion");
                    if (rtlGetVersion) {
                        rtlGetVersion((PRTL_OSVERSIONINFOW)&osvi);
                        std::string osStr = "Windows " + std::to_string(osvi.dwMajorVersion) + "." +
                            std::to_string(osvi.dwMinorVersion) + " Build " + std::to_string(osvi.dwBuildNumber);
                        info["osVersion"] = osStr;
                    }
                }

                SYSTEM_INFO sysInfo;
                GetSystemInfo(&sysInfo);
                info["cpuCores"] = sysInfo.dwNumberOfProcessors;
                info["architecture"] = (sysInfo.wProcessorArchitecture == PROCESSOR_ARCHITECTURE_AMD64) ? "x64" : "x86";

                MEMORYSTATUSEX memInfo;
                memInfo.dwLength = sizeof(memInfo);
                GlobalMemoryStatusEx(&memInfo);
                info["totalMemoryMb"] = (long long)(memInfo.ullTotalPhys / (1024 * 1024));

                char hostBuf[256];
                if (gethostname(hostBuf, sizeof(hostBuf)) == 0) {
                    struct addrinfo hints = {}, *result = nullptr;
                    hints.ai_family = AF_INET;
                    hints.ai_socktype = SOCK_STREAM;
                    if (getaddrinfo(hostBuf, nullptr, &hints, &result) == 0 && result) {
                        char ipStr[INET_ADDRSTRLEN];
                        auto addr = ((struct sockaddr_in*)result->ai_addr)->sin_addr;
                        if (inet_ntop(AF_INET, &addr, ipStr, sizeof(ipStr))) {
                            info["ipAddress"] = std::string(ipStr);
                        }
                        freeaddrinfo(result);
                    }
                }

                auto response = httpClient_->post("/api/agents/sysinfo", info);
                if (response.success) {
                    spdlog::info("System info reported to backend");
                } else {
                    spdlog::warn("Failed to report system info (status: {})", response.statusCode);
                }
            }
            catch (const std::exception& e) {
                spdlog::error("Failed to report system info: {}", e.what());
            }
        }

        void Agent::connectWebSocket() {
            if (useWebSocket_ || !wsClient_) return;

            wsClient_->stopReceiveLoop();

            spdlog::info("Attempting WebSocket connection...");

            try {
                if (wsClient_->connect()) {
                    wsClient_->startReceiveLoop();
                    useWebSocket_ = true;
                    wsReconnectInterval_ = 10;
                    spdlog::info("WebSocket transport active");
                }
                else {
                    spdlog::debug("WebSocket connection failed, using HTTP");
                }
            }
            catch (const std::exception& e) {
                spdlog::debug("WebSocket connection error: {}", e.what());
            }
        }

        void Agent::onWebSocketMessage(const std::string& message) {
            try {
                auto json = nlohmann::json::parse(message);
                std::string type = json.value("type", "");

                if (type == "policy.sync") {
                    spdlog::info("WS: Received policy update");
                    policy_.updateFromJson(message);
                }
                else if (type == "session.start") {
                    int maxTier = json.value("maxTier", 1);
                    policy_.setSessionActive(true, maxTier);
                    spdlog::info("WS: Remote session started (tier: {})", maxTier);
                }
                else if (type == "session.end") {
                    policy_.setSessionActive(false);
                    spdlog::info("WS: Remote session ended");
                }
                else if (type == "command.execute") {
                    handleCommand(json);
                }
                else if (type == "mode.change") {
                    spdlog::info("WS: Received legacy mode.change");
                    if (json.contains("interval")) {
                        nlohmann::json policyJson;
                        policyJson["collectionIntervalSeconds"] = json["interval"].get<int>();
                        policy_.updateFromJson(policyJson.dump());
                    }
                }
                else if (type == "desktop.start") {
                    int quality = json.value("quality", 50);
                    float scale = json.value("scale", 0.5f);
                    spdlog::info("WS: Starting remote desktop (quality={}, scale={:.1f}, fps=max)", quality, scale);

                    if (remoteDesktop_->isActive()) {
                        remoteDesktop_->stop();
                    }
                    remoteDesktop_->start(quality, scale,
                        [this](const std::string& payload) -> bool {
                            if (useWebSocket_ && wsClient_ && wsClient_->isConnected()) {
                                return wsClient_->send(payload);
                            }
                            return false;
                        });
                }
                else if (type == "desktop.stop") {
                    spdlog::info("WS: Stopping remote desktop");
                    if (remoteDesktop_->isActive()) {
                        remoteDesktop_->stop();
                    }
                }
                else if (type == "desktop.input") {
                    if (remoteDesktop_->isActive()) {
                        remoteDesktop_->handleInput(json);
                    }
                }
                else if (type == "desktop.clipboard.get") {
                    std::string text;
                    if (OpenClipboard(NULL)) {
                        HANDLE hData = GetClipboardData(CF_UNICODETEXT);
                        if (hData) {
                            wchar_t* wstr = static_cast<wchar_t*>(GlobalLock(hData));
                            if (wstr) {
                                int len = WideCharToMultiByte(CP_UTF8, 0, wstr, -1, nullptr, 0, nullptr, nullptr);
                                if (len > 1) {
                                    text.resize(len - 1);
                                    WideCharToMultiByte(CP_UTF8, 0, wstr, -1, text.data(), len, nullptr, nullptr);
                                }
                                GlobalUnlock(hData);
                            }
                        }
                        CloseClipboard();
                    }
                    nlohmann::json resp;
                    resp["type"] = "desktop.clipboard.text";
                    resp["text"] = text;
                    if (wsClient_ && wsClient_->isConnected()) wsClient_->send(resp.dump());
                }
                else if (type == "desktop.clipboard.set") {
                    std::string text = json.value("text", "");
                    if (OpenClipboard(NULL)) {
                        EmptyClipboard();
                        int wlen = MultiByteToWideChar(CP_UTF8, 0, text.c_str(), -1, nullptr, 0);
                        HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, wlen * sizeof(wchar_t));
                        if (hMem) {
                            wchar_t* wstr = static_cast<wchar_t*>(GlobalLock(hMem));
                            MultiByteToWideChar(CP_UTF8, 0, text.c_str(), -1, wstr, wlen);
                            GlobalUnlock(hMem);
                            SetClipboardData(CF_UNICODETEXT, hMem);
                        }
                        CloseClipboard();
                    }
                    spdlog::debug("WS: Clipboard set ({} chars)", text.size());
                }
                else if (type == "desktop.file.browse") {
                    std::string pathUtf8 = json.value("path", "C:\\");
                    int wlen = MultiByteToWideChar(CP_UTF8, 0, pathUtf8.c_str(), -1, nullptr, 0);
                    std::wstring wpath(wlen - 1, 0);
                    MultiByteToWideChar(CP_UTF8, 0, pathUtf8.c_str(), -1, wpath.data(), wlen);

                    std::wstring searchPath = wpath + L"\\*";
                    WIN32_FIND_DATAW fd;
                    HANDLE hFind = FindFirstFileW(searchPath.c_str(), &fd);

                    nlohmann::json files = nlohmann::json::array();
                    if (hFind != INVALID_HANDLE_VALUE) {
                        do {
                            std::wstring wname(fd.cFileName);
                            if (wname == L"." || wname == L"..") continue;
                            int ulen = WideCharToMultiByte(CP_UTF8, 0, wname.c_str(), -1, nullptr, 0, nullptr, nullptr);
                            std::string name(ulen - 1, 0);
                            WideCharToMultiByte(CP_UTF8, 0, wname.c_str(), -1, name.data(), ulen, nullptr, nullptr);

                            bool isDir = (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
                            uint64_t size = (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;

                            files.push_back({
                                {"name", name},
                                {"isDir", isDir},
                                {"size", isDir ? 0 : size}
                            });
                        } while (FindNextFileW(hFind, &fd));
                        FindClose(hFind);
                    }

                    std::sort(files.begin(), files.end(), [](const nlohmann::json& a, const nlohmann::json& b) {
                        if (a["isDir"].get<bool>() != b["isDir"].get<bool>())
                            return a["isDir"].get<bool>() > b["isDir"].get<bool>();
                        return a["name"].get<std::string>() < b["name"].get<std::string>();
                    });

                    nlohmann::json resp;
                    resp["type"] = "desktop.file.list";
                    resp["path"] = pathUtf8;
                    resp["files"] = files;
                    if (wsClient_ && wsClient_->isConnected()) wsClient_->send(resp.dump());
                }
                else if (type == "desktop.file.download") {
                    std::string pathUtf8 = json.value("path", "");
                    nlohmann::json resp;
                    resp["type"] = "desktop.file.data";
                    resp["path"] = pathUtf8;

                    int wlen = MultiByteToWideChar(CP_UTF8, 0, pathUtf8.c_str(), -1, nullptr, 0);
                    std::wstring wpath(wlen - 1, 0);
                    MultiByteToWideChar(CP_UTF8, 0, pathUtf8.c_str(), -1, wpath.data(), wlen);

                    HANDLE hFile = CreateFileW(wpath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                        OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
                    if (hFile == INVALID_HANDLE_VALUE) {
                        resp["error"] = "Cannot open file";
                    }
                    else {
                        LARGE_INTEGER fileSize;
                        GetFileSizeEx(hFile, &fileSize);
                        if (fileSize.QuadPart > 10 * 1024 * 1024) { // 10MB limit
                            resp["error"] = "File too large (max 10MB)";
                            CloseHandle(hFile);
                        }
                        else {
                            std::vector<uint8_t> buffer(static_cast<size_t>(fileSize.QuadPart));
                            DWORD bytesRead = 0;
                            ReadFile(hFile, buffer.data(), static_cast<DWORD>(buffer.size()), &bytesRead, nullptr);
                            CloseHandle(hFile);

                            static const char b64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
                            std::string encoded;
                            encoded.reserve(((bytesRead + 2) / 3) * 4);
                            for (size_t i = 0; i < bytesRead; i += 3) {
                                uint32_t a = buffer[i];
                                uint32_t b2 = (i + 1 < bytesRead) ? buffer[i + 1] : 0;
                                uint32_t c = (i + 2 < bytesRead) ? buffer[i + 2] : 0;
                                uint32_t triple = (a << 16) | (b2 << 8) | c;
                                encoded.push_back(b64[(triple >> 18) & 0x3F]);
                                encoded.push_back(b64[(triple >> 12) & 0x3F]);
                                encoded.push_back((i + 1 < bytesRead) ? b64[(triple >> 6) & 0x3F] : '=');
                                encoded.push_back((i + 2 < bytesRead) ? b64[triple & 0x3F] : '=');
                            }
                            resp["data"] = encoded;
                            resp["size"] = bytesRead;
                        }
                    }
                    if (wsClient_ && wsClient_->isConnected()) wsClient_->send(resp.dump());
                }
                else if (type == "desktop.file.upload") {
                    std::string pathUtf8 = json.value("path", "");
                    std::string b64data = json.value("data", "");

                    nlohmann::json resp;
                    resp["type"] = "desktop.file.result";
                    resp["path"] = pathUtf8;

                    auto b64val = [](char c) -> int {
                        if (c >= 'A' && c <= 'Z') return c - 'A';
                        if (c >= 'a' && c <= 'z') return c - 'a' + 26;
                        if (c >= '0' && c <= '9') return c - '0' + 52;
                        if (c == '+') return 62;
                        if (c == '/') return 63;
                        return -1;
                    };
                    std::vector<uint8_t> decoded;
                    decoded.reserve(b64data.size() * 3 / 4);
                    for (size_t i = 0; i < b64data.size(); i += 4) {
                        int a = b64val(b64data[i]);
                        int b2 = (i + 1 < b64data.size()) ? b64val(b64data[i + 1]) : 0;
                        int c = (i + 2 < b64data.size()) ? b64val(b64data[i + 2]) : 0;
                        int d = (i + 3 < b64data.size()) ? b64val(b64data[i + 3]) : 0;
                        uint32_t triple = (a << 18) | (b2 << 12) | (c << 6) | d;
                        decoded.push_back((triple >> 16) & 0xFF);
                        if (b64data[i + 2] != '=') decoded.push_back((triple >> 8) & 0xFF);
                        if (b64data[i + 3] != '=') decoded.push_back(triple & 0xFF);
                    }

                    int wl = MultiByteToWideChar(CP_UTF8, 0, pathUtf8.c_str(), -1, nullptr, 0);
                    std::wstring wpath(wl - 1, 0);
                    MultiByteToWideChar(CP_UTF8, 0, pathUtf8.c_str(), -1, wpath.data(), wl);

                    HANDLE hFile = CreateFileW(wpath.c_str(), GENERIC_WRITE, 0, nullptr,
                        CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
                    if (hFile == INVALID_HANDLE_VALUE) {
                        resp["success"] = false;
                        resp["error"] = "Cannot create file";
                    }
                    else {
                        DWORD written = 0;
                        WriteFile(hFile, decoded.data(), static_cast<DWORD>(decoded.size()), &written, nullptr);
                        CloseHandle(hFile);
                        resp["success"] = true;
                        resp["size"] = written;
                    }
                    if (wsClient_ && wsClient_->isConnected()) wsClient_->send(resp.dump());
                }
                else if (type == "shell.start") {
                    spdlog::info("WS: Starting interactive shell");
                    if (shellSession_->isActive()) {
                        shellSession_->stop();
                    }
                    short cols = static_cast<short>(json.value("cols", 120));
                    short rows = static_cast<short>(json.value("rows", 30));
                    shellSession_->start([this](const std::string& output) {
                        nlohmann::json payload;
                        payload["type"] = "shell.output";
                        payload["data"] = output;
                        if (useWebSocket_ && wsClient_ && wsClient_->isConnected()) {
                            wsClient_->send(payload.dump());
                        }
                    }, cols, rows);
                }
                else if (type == "shell.input") {
                    if (shellSession_->isActive()) {
                        std::string input = json.value("data", "");
                        shellSession_->sendInput(input);
                    }
                }
                else if (type == "shell.resize") {
                    if (shellSession_->isActive()) {
                        short cols = static_cast<short>(json.value("cols", 120));
                        short rows = static_cast<short>(json.value("rows", 30));
                        shellSession_->resize(cols, rows);
                    }
                }
                else if (type == "shell.end") {
                    spdlog::info("WS: Stopping interactive shell");
                    if (shellSession_->isActive()) {
                        shellSession_->stop();
                    }
                }
                else if (type == "desktop.settings") {
                    if (remoteDesktop_->isActive()) {
                        if (json.contains("quality")) remoteDesktop_->setQuality(json["quality"].get<int>());
                        if (json.contains("scale")) remoteDesktop_->setScale(json["scale"].get<float>());
                        spdlog::info("WS: Desktop settings updated (quality={}, scale={:.2f})",
                            json.value("quality", -1), json.value("scale", -1.0f));
                    }
                }
                else if (type == "agent.deregistered") {
                    spdlog::warn("WS: Agent was deregistered by user!");
                    deregistered_ = true;
                    running_ = false; 
                }
                else if (type == "heartbeat.ack") {
                    spdlog::debug("WS: Heartbeat acknowledged");
                }
                else {
                    spdlog::debug("WS: Unknown message type: {}", type);
                }
            }
            catch (const std::exception& e) {
                spdlog::error("WS: Failed to handle message: {}", e.what());
            }
        }

        void Agent::handleCommand(const nlohmann::json& json) {
            int commandId = json.value("commandId", 0);
            std::string commandType = json.value("commandType", "");
            int timeoutSeconds = json.value("timeoutSeconds", 30);
            nlohmann::json payload = json.contains("payload") && !json["payload"].is_null()
                ? json["payload"] : nlohmann::json::object();

            spdlog::info("WS: Received command {} (type: {})", commandId, commandType);

            auto future = std::async(std::launch::async,
                [this, commandId, commandType, payload, timeoutSeconds]() {
                    auto result = commandExecutor_->execute(commandId, commandType, payload, timeoutSeconds);
                    sendCommandResult(result);
                });

            {
                std::lock_guard<std::mutex> lock(commandFuturesMutex_);
                commandFutures_.erase(
                    std::remove_if(commandFutures_.begin(), commandFutures_.end(),
                        [](const std::future<void>& f) {
                            return f.wait_for(std::chrono::milliseconds(0)) == std::future_status::ready;
                        }),
                    commandFutures_.end());
                commandFutures_.push_back(std::move(future));
            }
        }

        void Agent::sendCommandResult(const commands::CommandResult& result) {
            nlohmann::json payload;
            payload["type"] = "command.result";
            payload["commandId"] = result.commandId;
            payload["status"] = result.status;
            payload["output"] = result.output;
            payload["exitCode"] = result.exitCode;
            payload["error"] = result.error;

            if (useWebSocket_ && wsClient_ && wsClient_->isConnected()) {
                wsClient_->send(payload.dump());
                spdlog::info("Sent command {} result: {}", result.commandId, result.status);
            }
            else {
                spdlog::warn("Cannot send command result: WebSocket not connected");
            }
        }

    } 
} 
