#include "HttpClient.h"
#include "../utils/StringUtils.h"
#include <spdlog/spdlog.h>
#include <sstream>
#include <algorithm>

namespace apm {
    namespace transport {

        HttpClient::HttpClient(const std::string& baseUrl, int timeoutSeconds)
            : baseUrl_(baseUrl)
            , timeoutSeconds_(timeoutSeconds)
            , port_(80)
            , https_(false)
            , hSession_(nullptr)
            , hConnect_(nullptr)
        {
            if (!parseUrl(baseUrl_, host_, basePath_, port_, https_)) {
                spdlog::error("Failed to parse URL: {}", baseUrl_);
            }
        }

        HttpClient::~HttpClient() {
            closeConnection();
        }

        void HttpClient::closeConnection() {
            if (hConnect_) {
                WinHttpCloseHandle(hConnect_);
                hConnect_ = nullptr;
            }
            if (hSession_) {
                WinHttpCloseHandle(hSession_);
                hSession_ = nullptr;
            }
        }

        bool HttpClient::ensureConnection() {
            if (hSession_ && hConnect_) return true;

            closeConnection();

            hSession_ = WinHttpOpen(
                L"APM-Agent/1.0",
                WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                WINHTTP_NO_PROXY_NAME,
                WINHTTP_NO_PROXY_BYPASS,
                0
            );

            if (!hSession_) {
                spdlog::error("Failed to open WinHTTP session");
                return false;
            }

            int timeoutMs = timeoutSeconds_ * 1000;
            WinHttpSetTimeouts(hSession_, timeoutMs, timeoutMs, timeoutMs, timeoutMs);

            hConnect_ = WinHttpConnect(hSession_, host_.c_str(), port_, 0);
            if (!hConnect_) {
                spdlog::error("Failed to connect to server");
                WinHttpCloseHandle(hSession_);
                hSession_ = nullptr;
                return false;
            }

            return true;
        }

        bool HttpClient::parseUrl(const std::string& url, std::wstring& host, std::wstring& path, int& port, bool& https) {
            spdlog::info("Parsing URL: {}", url);
            std::string urlCopy = url;

            if (urlCopy.find("https://") == 0) {
                https = true;
                port = 443;
                urlCopy = urlCopy.substr(8);
            }
            else if (urlCopy.find("http://") == 0) {
                https = false;
                port = 80;
                urlCopy = urlCopy.substr(7);
            }
            else {
                https = false;
                port = 80;
            }

            size_t pathPos = urlCopy.find('/');
            std::string hostPart;

            if (pathPos != std::string::npos) {
                hostPart = urlCopy.substr(0, pathPos);
                path = utils::StringUtils::utf8ToWide(urlCopy.substr(pathPos));
            }
            else {
                hostPart = urlCopy;
                path = L"/";
            }

            size_t portPos = hostPart.find(':');
            if (portPos != std::string::npos) {
                std::string hostStr = hostPart.substr(0, portPos);
                std::string portStr = hostPart.substr(portPos + 1);
                host = utils::StringUtils::utf8ToWide(hostStr);

                try {
                    port = std::stoi(portStr);
                }
                catch (...) {
                    spdlog::error("Failed to parse port: {}", portStr);
                }
            }
            else {
                host = utils::StringUtils::utf8ToWide(hostPart);
            }

            spdlog::debug("Parsed URL: host={}, port={}, path={}, https={}",
                utils::StringUtils::wideToUtf8(host), port,
                utils::StringUtils::wideToUtf8(path), https);

            return true;
        }

        HttpResponse HttpClient::sendRequest(const std::wstring& method, const std::wstring& path, const std::string& data) {
            HttpResponse response;
            response.success = false;
            response.statusCode = 0;

            if (!ensureConnection()) {
                response.error = "Failed to establish connection";
                return response;
            }

            DWORD flags = https_ ? WINHTTP_FLAG_SECURE : 0;
            HINTERNET hRequest = WinHttpOpenRequest(
                hConnect_,
                method.c_str(),
                path.c_str(),
                NULL,
                WINHTTP_NO_REFERER,
                WINHTTP_DEFAULT_ACCEPT_TYPES,
                flags
            );

            if (!hRequest) {
                response.error = "Failed to create HTTP request";
                spdlog::error(response.error);
                closeConnection();
                return response;
            }

            std::wstring headersStr = L"Content-Type: application/json\r\n";
            for (const auto& header : headers_) {
                headersStr += utils::StringUtils::utf8ToWide(header.first) + L": " +
                    utils::StringUtils::utf8ToWide(header.second) + L"\r\n";
            }

            BOOL result = WinHttpSendRequest(
                hRequest,
                headersStr.c_str(),
                -1L,
                (LPVOID)data.c_str(),
                (DWORD)data.length(),
                (DWORD)data.length(),
                0
            );

            if (!result) {
                response.error = "Failed to send HTTP request";
                spdlog::error(response.error);
                WinHttpCloseHandle(hRequest);
                closeConnection();
                return response;
            }

            result = WinHttpReceiveResponse(hRequest, NULL);
            if (!result) {
                response.error = "Failed to receive HTTP response";
                spdlog::error(response.error);
                WinHttpCloseHandle(hRequest);
                closeConnection();
                return response;
            }

            DWORD statusCode = 0;
            DWORD statusCodeSize = sizeof(statusCode);
            WinHttpQueryHeaders(
                hRequest,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                NULL,
                &statusCode,
                &statusCodeSize,
                NULL
            );
            response.statusCode = statusCode;

            std::stringstream bodyStream;
            DWORD bytesAvailable = 0;
            DWORD bytesRead = 0;
            char buffer[8192];

            do {
                bytesAvailable = 0;
                if (!WinHttpQueryDataAvailable(hRequest, &bytesAvailable)) {
                    break;
                }

                if (bytesAvailable == 0) {
                    break;
                }

                DWORD bytesToRead = (std::min)(bytesAvailable, (DWORD)sizeof(buffer));
                if (!WinHttpReadData(hRequest, buffer, bytesToRead, &bytesRead)) {
                    break;
                }

                bodyStream.write(buffer, bytesRead);

            } while (bytesAvailable > 0);

            response.body = bodyStream.str();
            response.success = (statusCode >= 200 && statusCode < 300);

            WinHttpCloseHandle(hRequest);

            return response;
        }

        HttpResponse HttpClient::post(const std::string& path, const nlohmann::json& jsonData) {
            std::string cleanPath = path;
            if (!basePath_.empty() && basePath_[basePath_.size() - 1] == L'/' &&
                !cleanPath.empty() && cleanPath[0] == '/') {
                cleanPath = cleanPath.substr(1);
            }

            std::wstring fullPath = basePath_ + utils::StringUtils::utf8ToWide(cleanPath);
            std::string data = jsonData.dump();

            spdlog::debug("POST {} (size: {} bytes)", baseUrl_ + path, data.length());

            return sendRequest(L"POST", fullPath, data);
        }

        HttpResponse HttpClient::get(const std::string& path) {
            std::string cleanPath = path;
            if (!basePath_.empty() && basePath_[basePath_.size() - 1] == L'/' &&
                !cleanPath.empty() && cleanPath[0] == '/') {
                cleanPath = cleanPath.substr(1);
            }

            std::wstring fullPath = basePath_ + utils::StringUtils::utf8ToWide(cleanPath);

            spdlog::debug("GET {}", baseUrl_ + path);

            return sendRequest(L"GET", fullPath, "");
        }

        void HttpClient::setHeader(const std::string& key, const std::string& value) {
            headers_.push_back({ key, value });
        }

        void HttpClient::setTimeout(int seconds) {
            timeoutSeconds_ = seconds;
        }

    }
} 
