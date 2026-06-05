#include "WebSocketClient.h"
#include <spdlog/spdlog.h>
#include <nlohmann/json.hpp>
#include <vector>

namespace apm {
    namespace transport {

        static std::wstring toWide(const std::string& str) {
            if (str.empty()) return L"";
            int size = MultiByteToWideChar(CP_UTF8, 0, str.c_str(), (int)str.size(), nullptr, 0);
            std::wstring result(size, 0);
            MultiByteToWideChar(CP_UTF8, 0, str.c_str(), (int)str.size(), &result[0], size);
            return result;
        }

        WebSocketClient::WebSocketClient(const std::string& serverUrl, const std::string& authToken)
            : serverUrl_(serverUrl)
            , authToken_(authToken)
            , port_(80)
            , https_(false)
            , hSession_(nullptr)
            , hConnect_(nullptr)
            , hRequest_(nullptr)
            , hWebSocket_(nullptr)
            , connected_(false)
            , running_(false)
            , lastHeartbeat_(std::chrono::system_clock::now())
        {
            parseUrl();
        }

        WebSocketClient::~WebSocketClient() {
            disconnect();
        }

        bool WebSocketClient::parseUrl() {
            std::string url = serverUrl_;

            if (url.substr(0, 8) == "https://") {
                https_ = true;
                url = url.substr(8);
            }
            else if (url.substr(0, 7) == "http://") {
                https_ = false;
                url = url.substr(7);
            }

            port_ = https_ ? 443 : 80;

            auto colonPos = url.find(':');
            auto slashPos = url.find('/');

            if (colonPos != std::string::npos && (slashPos == std::string::npos || colonPos < slashPos)) {
                host_ = toWide(url.substr(0, colonPos));
                std::string portStr;
                if (slashPos != std::string::npos) {
                    portStr = url.substr(colonPos + 1, slashPos - colonPos - 1);
                }
                else {
                    portStr = url.substr(colonPos + 1);
                }
                port_ = std::stoi(portStr);
            }
            else {
                if (slashPos != std::string::npos) {
                    host_ = toWide(url.substr(0, slashPos));
                }
                else {
                    host_ = toWide(url);
                }
            }

            path_ = L"/ws/agent";
            return true;
        }

        bool WebSocketClient::connect() {
            cleanup();

            spdlog::info("WebSocket: Connecting to {}:{}{}",
                std::string(host_.begin(), host_.end()), port_, "/ws/agent");

            if (!doUpgrade()) {
                spdlog::error("WebSocket: Upgrade failed");
                cleanup();
                return false;
            }

            if (!authenticate()) {
                spdlog::error("WebSocket: Authentication failed");
                cleanup();
                return false;
            }

            connected_ = true;
            lastHeartbeat_ = std::chrono::system_clock::now();
            spdlog::info("WebSocket: Connected and authenticated");
            return true;
        }

        bool WebSocketClient::doUpgrade() {
            hSession_ = WinHttpOpen(
                L"ApmAgent/1.0",
                WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                WINHTTP_NO_PROXY_NAME,
                WINHTTP_NO_PROXY_BYPASS,
                0);

            if (!hSession_) {
                spdlog::error("WebSocket: WinHttpOpen failed ({})", GetLastError());
                return false;
            }

            DWORD connectTimeout = 30000;
            DWORD receiveTimeout = 60000;
            WinHttpSetTimeouts(hSession_, connectTimeout, connectTimeout, receiveTimeout, receiveTimeout);

            hConnect_ = WinHttpConnect(hSession_, host_.c_str(), (INTERNET_PORT)port_, 0);
            if (!hConnect_) {
                spdlog::error("WebSocket: WinHttpConnect failed ({})", GetLastError());
                return false;
            }

            DWORD flags = https_ ? WINHTTP_FLAG_SECURE : 0;
            hRequest_ = WinHttpOpenRequest(
                hConnect_, L"GET", path_.c_str(),
                nullptr, WINHTTP_NO_REFERER,
                WINHTTP_DEFAULT_ACCEPT_TYPES,
                flags);

            if (!hRequest_) {
                spdlog::error("WebSocket: WinHttpOpenRequest failed ({})", GetLastError());
                return false;
            }

            BOOL upgradeSet = WinHttpSetOption(hRequest_, WINHTTP_OPTION_UPGRADE_TO_WEB_SOCKET, NULL, 0);
            if (!upgradeSet) {
                DWORD err = GetLastError();
                spdlog::warn("WebSocket: SetOption UPGRADE failed ({}), trying manual upgrade headers", err);

                WinHttpCloseHandle(hRequest_);
                hRequest_ = nullptr;

                return doManualUpgrade();
            }

            if (!WinHttpSendRequest(hRequest_, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                    WINHTTP_NO_REQUEST_DATA, 0, 0, 0)) {
                spdlog::error("WebSocket: SendRequest failed ({})", GetLastError());
                return false;
            }

            if (!WinHttpReceiveResponse(hRequest_, nullptr)) {
                spdlog::error("WebSocket: ReceiveResponse failed ({})", GetLastError());
                return false;
            }

            DWORD statusCode = 0;
            DWORD statusSize = sizeof(statusCode);
            WinHttpQueryHeaders(hRequest_,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                WINHTTP_HEADER_NAME_BY_INDEX, &statusCode, &statusSize, WINHTTP_NO_HEADER_INDEX);

            if (statusCode != 101) {
                spdlog::error("WebSocket: Upgrade failed with status {}", statusCode);
                return false;
            }

            hWebSocket_ = WinHttpWebSocketCompleteUpgrade(hRequest_, 0);
            if (!hWebSocket_) {
                spdlog::error("WebSocket: CompleteUpgrade failed ({})", GetLastError());
                return false;
            }

            WinHttpCloseHandle(hRequest_);
            hRequest_ = nullptr;

            spdlog::info("WebSocket: HTTP -> WS upgrade successful");
            return true;
        }

        bool WebSocketClient::doManualUpgrade() {
            hRequest_ = WinHttpOpenRequest(
                hConnect_, L"GET", path_.c_str(),
                nullptr, WINHTTP_NO_REFERER,
                WINHTTP_DEFAULT_ACCEPT_TYPES,
                https_ ? WINHTTP_FLAG_SECURE : 0);

            if (!hRequest_) {
                spdlog::error("WebSocket: Manual upgrade - OpenRequest failed ({})", GetLastError());
                return false;
            }

            std::wstring wsHeaders =
                L"Upgrade: websocket\r\n"
                L"Connection: Upgrade\r\n"
                L"Sec-WebSocket-Version: 13\r\n"
                L"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n";

            if (!WinHttpSendRequest(hRequest_, wsHeaders.c_str(), (DWORD)-1L,
                    WINHTTP_NO_REQUEST_DATA, 0, 0, 0)) {
                spdlog::error("WebSocket: Manual upgrade - SendRequest failed ({})", GetLastError());
                return false;
            }

            if (!WinHttpReceiveResponse(hRequest_, nullptr)) {
                spdlog::error("WebSocket: Manual upgrade - ReceiveResponse failed ({})", GetLastError());
                return false;
            }

            DWORD statusCode = 0;
            DWORD statusSize = sizeof(statusCode);
            WinHttpQueryHeaders(hRequest_,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                WINHTTP_HEADER_NAME_BY_INDEX, &statusCode, &statusSize, WINHTTP_NO_HEADER_INDEX);

            if (statusCode != 101) {
                spdlog::error("WebSocket: Manual upgrade failed with status {}", statusCode);
                return false;
            }

            hWebSocket_ = WinHttpWebSocketCompleteUpgrade(hRequest_, 0);
            if (!hWebSocket_) {
                spdlog::error("WebSocket: Manual upgrade - CompleteUpgrade failed ({})", GetLastError());
                return false;
            }

            WinHttpCloseHandle(hRequest_);
            hRequest_ = nullptr;

            spdlog::info("WebSocket: Manual HTTP -> WS upgrade successful");
            return true;
        }

        bool WebSocketClient::authenticate() {
            nlohmann::json authMsg;
            authMsg["type"] = "auth";
            authMsg["token"] = authToken_;
            std::string authStr = authMsg.dump();

            DWORD err = WinHttpWebSocketSend(hWebSocket_,
                WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                (PVOID)authStr.c_str(), (DWORD)authStr.size());

            if (err != NO_ERROR) {
                spdlog::error("WebSocket: Failed to send auth message ({})", err);
                return false;
            }

            BYTE buffer[4096];
            DWORD bytesRead = 0;
            WINHTTP_WEB_SOCKET_BUFFER_TYPE bufferType;

            err = WinHttpWebSocketReceive(hWebSocket_, buffer, sizeof(buffer), &bytesRead, &bufferType);
            if (err != NO_ERROR) {
                spdlog::error("WebSocket: Failed to receive auth response ({})", err);
                return false;
            }

            std::string response((char*)buffer, bytesRead);
            spdlog::debug("WebSocket: Auth response: {}", response);

            try {
                auto json = nlohmann::json::parse(response);
                std::string type = json["type"].get<std::string>();

                if (type == "auth.ok") {
                    std::string agentId = json.value("agentId", "");
                    spdlog::info("WebSocket: Authenticated as agent {}", agentId);
                    return true;
                }
                else if (type == "auth.failed") {
                    std::string error = json.value("error", "Unknown error");
                    spdlog::error("WebSocket: Auth failed: {}", error);
                    return false;
                }
            }
            catch (const std::exception& e) {
                spdlog::error("WebSocket: Failed to parse auth response: {}", e.what());
            }

            return false;
        }

        bool WebSocketClient::send(const std::string& message) {
            if (!connected_ || !hWebSocket_) return false;

            std::lock_guard<std::mutex> lock(sendMutex_);

            DWORD err = WinHttpWebSocketSend(hWebSocket_,
                WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                (PVOID)message.c_str(), (DWORD)message.size());

            if (err != NO_ERROR) {
                spdlog::error("WebSocket: Send failed ({})", err);
                connected_ = false;
                return false;
            }

            return true;
        }

        void WebSocketClient::startReceiveLoop() {
            if (running_) return;
            running_ = true;
            receiveThread_ = std::thread(&WebSocketClient::receiveLoop, this);
        }

        void WebSocketClient::stopReceiveLoop() {
            running_ = false;
            if (receiveThread_.joinable()) {
                receiveThread_.join();
            }
        }

        void WebSocketClient::receiveLoop() {
            spdlog::info("WebSocket: Receive loop started");

            std::vector<BYTE> buffer(64 * 1024); // 64KB
            std::string messageAccumulator;

            while (running_ && connected_) {
                DWORD bytesRead = 0;
                WINHTTP_WEB_SOCKET_BUFFER_TYPE bufferType;

                DWORD err = WinHttpWebSocketReceive(hWebSocket_,
                    buffer.data(), (DWORD)buffer.size(), &bytesRead, &bufferType);

                if (err != NO_ERROR) {
                    if (running_) {
                        spdlog::error("WebSocket: Receive failed ({})", err);
                        connected_ = false;
                    }
                    break;
                }

                if (bufferType == WINHTTP_WEB_SOCKET_CLOSE_BUFFER_TYPE) {
                    spdlog::info("WebSocket: Server closed connection");
                    connected_ = false;
                    break;
                }

                if (bufferType == WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE ||
                    bufferType == WINHTTP_WEB_SOCKET_UTF8_FRAGMENT_BUFFER_TYPE) {

                    messageAccumulator.append((char*)buffer.data(), bytesRead);

                    if (bufferType == WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE) {
                        if (messageCallback_) {
                            try {
                                messageCallback_(messageAccumulator);
                            }
                            catch (const std::exception& e) {
                                spdlog::error("WebSocket: Message callback error: {}", e.what());
                            }
                        }
                        messageAccumulator.clear();
                    }
                }

                auto now = std::chrono::system_clock::now();
                auto elapsed = std::chrono::duration_cast<std::chrono::seconds>(now - lastHeartbeat_).count();
                if (elapsed >= 25) {
                    nlohmann::json hb;
                    hb["type"] = "heartbeat";
                    send(hb.dump());
                    lastHeartbeat_ = now;
                }
            }

            spdlog::info("WebSocket: Receive loop stopped");
        }

        void WebSocketClient::disconnect() {
            running_ = false;
            connected_ = false;

            if (hWebSocket_) {
                WinHttpWebSocketClose(hWebSocket_, WINHTTP_WEB_SOCKET_SUCCESS_CLOSE_STATUS, nullptr, 0);
            }

            if (receiveThread_.joinable()) {
                receiveThread_.join();
            }

            cleanup();
        }

        void WebSocketClient::cleanup() {
            if (hWebSocket_) {
                WinHttpCloseHandle(hWebSocket_);
                hWebSocket_ = nullptr;
            }
            if (hRequest_) {
                WinHttpCloseHandle(hRequest_);
                hRequest_ = nullptr;
            }
            if (hConnect_) {
                WinHttpCloseHandle(hConnect_);
                hConnect_ = nullptr;
            }
            if (hSession_) {
                WinHttpCloseHandle(hSession_);
                hSession_ = nullptr;
            }
        }

    } 
} 
