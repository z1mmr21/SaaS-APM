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
        // Создаем директорию для логов если не существует
        std::filesystem::path logPath(logFile);
        if (logPath.has_parent_path()) {
            std::filesystem::create_directories(logPath.parent_path());
        }

        // Создаем sinks (вывод в файл и консоль)
        std::vector<spdlog::sink_ptr> sinks;
        
        // Rotating file sink (10 MB, 3 файла)
        auto file_sink = std::make_shared<spdlog::sinks::rotating_file_sink_mt>(
            logFile, 1024 * 1024 * 10, 3);
        sinks.push_back(file_sink);

        // Console sink с цветами
        auto console_sink = std::make_shared<spdlog::sinks::stdout_color_sink_mt>();
        sinks.push_back(console_sink);

        // Создаем логгер
        logger_ = std::make_shared<spdlog::logger>("apm_agent", sinks.begin(), sinks.end());
        
        // Устанавливаем уровень логирования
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

        // Устанавливаем паттерн вывода
        logger_->set_pattern("[%Y-%m-%d %H:%M:%S.%e] [%^%l%$] [thread %t] %v");

        // Регистрируем как дефолтный логгер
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
        // Если логгер не инициализирован, создаем базовый консольный
        logger_ = spdlog::stdout_color_mt("apm_agent");
        logger_->set_level(spdlog::level::info);
    }
    return logger_;
}

} // namespace utils
} // namespace apm
