#pragma once
#include <string>
#include <windows.h>

namespace apm {
    namespace utils {

        class StringUtils {
        public:
            static std::string wideToUtf8(const std::wstring& wstr);
            static std::string wideToUtf8(const wchar_t* wstr);
            static std::wstring utf8ToWide(const std::string& str);
            static std::string trim(const std::string& str);
        };

    } 
} 