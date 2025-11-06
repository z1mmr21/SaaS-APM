#include "StringUtils.h"
#include <algorithm>

namespace apm {
    namespace utils {

        std::string StringUtils::wideToUtf8(const std::wstring& wstr) {
            if (wstr.empty()) return std::string();

            int size = WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), -1, NULL, 0, NULL, NULL);
            std::string result(size - 1, 0);
            WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), -1, &result[0], size, NULL, NULL);

            return result;
        }

        std::string StringUtils::wideToUtf8(const wchar_t* wstr) {
            if (!wstr) return std::string();
            return wideToUtf8(std::wstring(wstr));
        }

        std::wstring StringUtils::utf8ToWide(const std::string& str) {
            if (str.empty()) return std::wstring();

            int size = MultiByteToWideChar(CP_UTF8, 0, str.c_str(), -1, NULL, 0);
            std::wstring result(size - 1, 0);
            MultiByteToWideChar(CP_UTF8, 0, str.c_str(), -1, &result[0], size);

            return result;
        }

        std::string StringUtils::trim(const std::string& str) {
            auto start = std::find_if_not(str.begin(), str.end(),
                [](unsigned char ch) { return std::isspace(ch); });
            auto end = std::find_if_not(str.rbegin(), str.rend(),
                [](unsigned char ch) { return std::isspace(ch); }).base();

            return (start < end) ? std::string(start, end) : std::string();
        }

    } // namespace utils
} // namespace apm