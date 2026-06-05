#pragma once
#include <string>
#include <functional>
#include <atomic>
#include <thread>
#include <mutex>
#include <chrono>
#include <windows.h>
#include <winhttp.h>

#pragma comment(lib, "winhttp.lib")

namespace apm {
    namespace transport {

        class WebSocketClient {
        public:
            using MessageCallback = std::function<void(const std::string&)>;

            WebSocketClient(const std::string& serverUrl, const std::string& authToken);
            ~WebSocketClient();

            bool connect();
            void disconnect();
            bool isConnected() const { return connected_.load(); }

            bool send(const std::string& message);

            void setMessageCallback(MessageCallback cb) { messageCallback_ = cb; }

            void startReceiveLoop();
            void stopReceiveLoop();

        private:
            bool doUpgrade();           
            bool doManualUpgrade();     
            bool authenticate();        
            void receiveLoop();         
            void cleanup();             

            std::string serverUrl_;
            std::string authToken_;

            std::wstring host_;
            int port_;
            bool https_;
            std::wstring path_;

            HINTERNET hSession_;
            HINTERNET hConnect_;
            HINTERNET hRequest_;
            HINTERNET hWebSocket_;

            std::atomic<bool> connected_;
            std::atomic<bool> running_;
            std::thread receiveThread_;
            std::mutex sendMutex_;
            MessageCallback messageCallback_;

            std::chrono::system_clock::time_point lastHeartbeat_;

            bool parseUrl();
        };

    } 
} 
