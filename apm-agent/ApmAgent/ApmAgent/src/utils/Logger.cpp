#include <spdlog/spdlog.h>
#include <spdlog/sinks/rotating_file_sink.h>
#include <spdlog/sinks/stdout_color_sinks.h>

#include <filesystem>
#include <mutex>
#include <vector>
#include <memory>
#include <cstdio>

#include "Logger.h"



namespace apm {
namespace utils {

std::shared_ptr<spdlog::logger> Logger::logger_ = nullptr;

void Logger::initialize(const std::string& logFile, const std::string& logLevel) {
    try {
        std::filesystem::path logPath(logFile);
        if (logPath.has_parent_path()) {
            std::filesystem::create_directories(logPath.parent_path());
        }

        std::vector<spdlog::sink_ptr> sinks;
        
        auto file_sink = std::make_shared<spdlog::sinks::rotating_file_sink_mt>(
            logFile, 1024 * 1024 * 10, 3);
        sinks.push_back(file_sink);

        auto console_sink = std::make_shared<spdlog::sinks::stdout_color_sink_mt>();
        sinks.push_back(console_sink);

        logger_ = std::make_shared<spdlog::logger>("apm_agent", sinks.begin(), sinks.end());
        
        if (logLevel == "trace") {
            logger_->set_level(spdlog::level::trace);
        } else if (logLevel == "debug") {
            logger_->set_level(spdlog::level::debug);
        } else if (logLevel == "info") {
            logger_->set_level(spdlog::level::info);
        } else if (logLevel == "warn") {
            logger_->set_level(spdlog::level::warn);
        } else if (logLevel == "error") {
            logger_->set_level(spdlog::level::err);
        } else {
            logger_->set_level(spdlog::level::info);
        }

        logger_->set_pattern("[%Y-%m-%d %H:%M:%S.%e] [%^%l%$] [thread %t] %v");

        spdlog::set_default_logger(logger_);

        logger_->info("Logger initialized successfully");
    }
    catch (const std::exception& e) {
        fprintf(stderr, "Failed to initialize logger: %s\n", e.what());
    }
}

void Logger::shutdown() {
    if (logger_) {
        logger_->flush();
        spdlog::shutdown();
        logger_ = nullptr;
    }
}

std::shared_ptr<spdlog::logger> Logger::get() {
    if (!logger_) {
        logger_ = spdlog::stdout_color_mt("apm_agent");
        logger_->set_level(spdlog::level::info);
    }
    return logger_;
}

} 
}
