#pragma once
#include <string>
#include <memory>
#include <spdlog/spdlog.h>
#include <spdlog/sinks/rotating_file_sink.h>
#include <spdlog/sinks/stdout_color_sinks.h>

namespace apm {
    namespace utils {

        class Logger {
        public:
            static void initialize(const std::string& logFile, const std::string& logLevel);
            static void shutdown();

            static std::shared_ptr<spdlog::logger> get();

        private:
            static std::shared_ptr<spdlog::logger> logger_;
        };

    } 
} 
