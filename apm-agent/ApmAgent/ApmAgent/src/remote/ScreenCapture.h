#pragma once
#include <Windows.h>
#include <gdiplus.h>
#include <vector>
#include <string>
#include <mutex>

#pragma comment(lib, "gdiplus.lib")

namespace apm {
    namespace remote {

        class ScreenCapture {
        public:
            ScreenCapture();
            ~ScreenCapture();

            bool initialize();
            void shutdown();

            bool captureFrame(std::string& base64Jpeg, int quality = 60, float scale = 0.5f);

            int getScreenWidth() const { return screenWidth_; }
            int getScreenHeight() const { return screenHeight_; }

        private:
            bool encodeToJpeg(HBITMAP hBitmap, int width, int height, int quality, std::vector<uint8_t>& jpegData);
            int getEncoderClsid(const WCHAR* format, CLSID* pClsid);

            int screenWidth_ = 0;
            int screenHeight_ = 0;
            HDC hdcScreen_ = nullptr;
            HDC hdcMemory_ = nullptr;
            HBITMAP hBitmap_ = nullptr;
            HBITMAP hOldBitmap_ = nullptr;

            HDC hdcScaled_ = nullptr;
            HBITMAP hBitmapScaled_ = nullptr;
            HBITMAP hOldBitmapScaled_ = nullptr;
            int scaledWidth_ = 0;
            int scaledHeight_ = 0;
            float currentScale_ = 0.0f;

            ULONG_PTR gdiplusToken_ = 0;
            bool initialized_ = false;
            std::mutex mutex_;
        };

    }
}
