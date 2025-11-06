#pragma once
#include <string>
#include <windows.h>

namespace apm {
    namespace utils {

        class StringUtils {
        public:
            // Конвертация Wide String в UTF-8
            static std::string wideToUtf8(const std::wstring& wstr);
            static std::string wideToUtf8(const wchar_t* wstr);

            // Конвертация UTF-8 в Wide String
            static std::wstring utf8ToWide(const std::string& str);

            // Trim whitespace
            static std::string trim(const std::string& str);
        };

    } // namespace utils
} // namespace apm