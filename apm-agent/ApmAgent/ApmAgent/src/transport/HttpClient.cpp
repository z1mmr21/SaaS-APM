#include "HttpClient.h"
#include "../utils/StringUtils.h"
#include <spdlog/spdlog.h>
#include <sstream>

namespace apm {
    namespace transport {

        HttpClient::HttpClient(const std::string& baseUrl, int timeoutSeconds)
            : baseUrl_(baseUrl)
            , timeoutSeconds_(timeoutSeconds)
            , port_(80)
            , https_(false)
        {
            if (!parseUrl(baseUrl_, host_, basePath_, port_, https_)) {
                spdlog::error("Failed to parse URL: {}", baseUrl_);
            }
        }

        HttpClient::~HttpClient() {
        }

        bool HttpClient::parseUrl(const std::string& url, std::wstring& host, std::wstring& path, int& port, bool& https) {
            spdlog::info("Parsing URL: {}", url);
            std::string urlCopy = url;

            // Проверяем протокол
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

            // Находим путь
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

            // Проверяем порт в хосте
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

            // Открываем сессию
            HINTERNET hSession = WinHttpOpen(
                L"APM-Agent/1.0",
                WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                WINHTTP_NO_PROXY_NAME,
                WINHTTP_NO_PROXY_BYPASS,
                0
            );

            if (!hSession) {
                response.error = "Failed to open WinHTTP session";
                spdlog::error(response.error);
                return response;
            }

            // Устанавливаем таймауты (в миллисекундах)
            int timeoutMs = timeoutSeconds_ * 1000;
            WinHttpSetTimeouts(hSession, timeoutMs, timeoutMs, timeoutMs, timeoutMs);

            // Подключаемся к серверу
            HINTERNET hConnect = WinHttpConnect(
                hSession,
                host_.c_str(),
                port_,
                0
            );

            if (!hConnect) {
                response.error = "Failed to connect to server";
                spdlog::error(response.error);
                WinHttpCloseHandle(hSession);
                return response;
            }

            // Создаем запрос
            DWORD flags = https_ ? WINHTTP_FLAG_SECURE : 0;
            HINTERNET hRequest = WinHttpOpenRequest(
                hConnect,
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
                WinHttpCloseHandle(hConnect);
                WinHttpCloseHandle(hSession);
                return response;
            }

            // Добавляем заголовки
            std::wstring headersStr = L"Content-Type: application/json\r\n";
            for (const auto& header : headers_) {
                headersStr += utils::StringUtils::utf8ToWide(header.first) + L": " +
                    utils::StringUtils::utf8ToWide(header.second) + L"\r\n";
            }

            // Отправляем запрос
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
                WinHttpCloseHandle(hConnect);
                WinHttpCloseHandle(hSession);
                return response;
            }

            // Получаем ответ
            result = WinHttpReceiveResponse(hRequest, NULL);
            if (!result) {
                response.error = "Failed to receive HTTP response";
                spdlog::error(response.error);
                WinHttpCloseHandle(hRequest);
                WinHttpCloseHandle(hConnect);
                WinHttpCloseHandle(hSession);
                return response;
            }

            // Получаем статус код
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

            // Читаем тело ответа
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

                DWORD bytesToRead = min(bytesAvailable, sizeof(buffer));
                if (!WinHttpReadData(hRequest, buffer, bytesToRead, &bytesRead)) {
                    break;
                }

                bodyStream.write(buffer, bytesRead);

            } while (bytesAvailable > 0);

            response.body = bodyStream.str();
            response.success = (statusCode >= 200 && statusCode < 300);

            // Закрываем соединения
            WinHttpCloseHandle(hRequest);
            WinHttpCloseHandle(hConnect);
            WinHttpCloseHandle(hSession);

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

            /*spdlog::info("POST Request Details:");
            spdlog::info("  Base path: {}", utils::StringUtils::wideToUtf8(basePath_));
            spdlog::info("  Request path: {}", path);
            spdlog::info("  Full path: {}", utils::StringUtils::wideToUtf8(fullPath));
            spdlog::info("  Host: {}, Port: {}", utils::StringUtils::wideToUtf8(host_), port_);*/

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

    } // namespace transport
} // namespace apm