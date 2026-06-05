#pragma once
#include <string>
#include <windows.h>
#include <winhttp.h>
#include <nlohmann/json.hpp>

#pragma comment(lib, "winhttp.lib")

namespace apm {
    namespace transport {

        struct HttpResponse {
            int statusCode;
            std::string body;
            bool success;
            std::string error;
        };

        class HttpClient {
        public:
            HttpClient(const std::string& baseUrl, int timeoutSeconds = 30);
            ~HttpClient();

            HttpResponse post(const std::string& path, const nlohmann::json& jsonData);
            HttpResponse get(const std::string& path);
            void setHeader(const std::string& key, const std::string& value);
            void setTimeout(int seconds);

        private:
            bool parseUrl(const std::string& url, std::wstring& host, std::wstring& path, int& port, bool& https);
            HttpResponse sendRequest(const std::wstring& method, const std::wstring& path, const std::string& data);
            bool ensureConnection();
            void closeConnection();

            std::string baseUrl_;
            int timeoutSeconds_;
            std::wstring host_;
            std::wstring basePath_;
            int port_;
            bool https_;

            HINTERNET hSession_;
            HINTERNET hConnect_;

            std::vector<std::pair<std::string, std::string>> headers_;
        };

    }
}
