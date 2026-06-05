#include "ScreenCapture.h"
#include <spdlog/spdlog.h>
#include <objidl.h>
#include <shlwapi.h>

namespace apm {
    namespace remote {

        static const char base64_chars[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

        static std::string base64Encode(const std::vector<uint8_t>& data) {
            std::string result;
            result.reserve(((data.size() + 2) / 3) * 4);

            size_t i = 0;
            const size_t len = data.size();

            while (i < len) {
                uint32_t octet_a = i < len ? data[i++] : 0;
                uint32_t octet_b = i < len ? data[i++] : 0;
                uint32_t octet_c = i < len ? data[i++] : 0;

                uint32_t triple = (octet_a << 16) + (octet_b << 8) + octet_c;

                result.push_back(base64_chars[(triple >> 18) & 0x3F]);
                result.push_back(base64_chars[(triple >> 12) & 0x3F]);
                result.push_back((i - 2 < len) ? base64_chars[(triple >> 6) & 0x3F] : '=');
                result.push_back((i - 1 < len) ? base64_chars[triple & 0x3F] : '=');
            }

            return result;
        }

        ScreenCapture::ScreenCapture() {}

        ScreenCapture::~ScreenCapture() {
            shutdown();
        }

        bool ScreenCapture::initialize() {
            std::lock_guard<std::mutex> lock(mutex_);
            if (initialized_) return true;

            Gdiplus::GdiplusStartupInput gdiplusStartupInput;
            if (Gdiplus::GdiplusStartup(&gdiplusToken_, &gdiplusStartupInput, nullptr) != Gdiplus::Ok) {
                spdlog::error("ScreenCapture: Failed to initialize GDI+");
                return false;
            }

            screenWidth_ = GetSystemMetrics(SM_CXSCREEN);
            screenHeight_ = GetSystemMetrics(SM_CYSCREEN);

            hdcScreen_ = GetDC(nullptr);
            if (!hdcScreen_) {
                spdlog::error("ScreenCapture: Failed to get screen DC");
                return false;
            }

            hdcMemory_ = CreateCompatibleDC(hdcScreen_);
            hBitmap_ = CreateCompatibleBitmap(hdcScreen_, screenWidth_, screenHeight_);
            hOldBitmap_ = (HBITMAP)SelectObject(hdcMemory_, hBitmap_);

            initialized_ = true;
            spdlog::info("ScreenCapture: Initialized ({}x{})", screenWidth_, screenHeight_);
            return true;
        }

        void ScreenCapture::shutdown() {
            std::lock_guard<std::mutex> lock(mutex_);
            if (!initialized_) return;

            if (hdcScaled_) {
                SelectObject(hdcScaled_, hOldBitmapScaled_);
                DeleteObject(hBitmapScaled_);
                DeleteDC(hdcScaled_);
                hdcScaled_ = nullptr;
            }

            if (hdcMemory_) {
                SelectObject(hdcMemory_, hOldBitmap_);
                DeleteObject(hBitmap_);
                DeleteDC(hdcMemory_);
                hdcMemory_ = nullptr;
            }

            if (hdcScreen_) {
                ReleaseDC(nullptr, hdcScreen_);
                hdcScreen_ = nullptr;
            }

            if (gdiplusToken_) {
                Gdiplus::GdiplusShutdown(gdiplusToken_);
                gdiplusToken_ = 0;
            }

            initialized_ = false;
            spdlog::info("ScreenCapture: Shutdown");
        }

        bool ScreenCapture::captureFrame(std::string& base64Jpeg, int quality, float scale) {
            std::lock_guard<std::mutex> lock(mutex_);
            if (!initialized_) return false;

            if (!BitBlt(hdcMemory_, 0, 0, screenWidth_, screenHeight_, hdcScreen_, 0, 0, SRCCOPY | CAPTUREBLT)) {
                spdlog::error("ScreenCapture: BitBlt failed");
                return false;
            }

            CURSORINFO ci = { sizeof(ci) };
            if (GetCursorInfo(&ci) && (ci.flags & CURSOR_SHOWING)) {
                ICONINFO ii;
                if (GetIconInfo(ci.hCursor, &ii)) {
                    DrawIconEx(hdcMemory_,
                        ci.ptScreenPos.x - ii.xHotspot,
                        ci.ptScreenPos.y - ii.yHotspot,
                        ci.hCursor, 0, 0, 0, nullptr, DI_NORMAL);
                    if (ii.hbmMask) DeleteObject(ii.hbmMask);
                    if (ii.hbmColor) DeleteObject(ii.hbmColor);
                }
            }

            int outWidth = screenWidth_;
            int outHeight = screenHeight_;
            HBITMAP outBitmap = hBitmap_;

            if (scale < 1.0f && scale > 0.0f) {
                int newW = static_cast<int>(screenWidth_ * scale);
                int newH = static_cast<int>(screenHeight_ * scale);

                if (currentScale_ != scale) {
                    if (hdcScaled_) {
                        SelectObject(hdcScaled_, hOldBitmapScaled_);
                        DeleteObject(hBitmapScaled_);
                        DeleteDC(hdcScaled_);
                    }
                    hdcScaled_ = CreateCompatibleDC(hdcScreen_);
                    hBitmapScaled_ = CreateCompatibleBitmap(hdcScreen_, newW, newH);
                    hOldBitmapScaled_ = (HBITMAP)SelectObject(hdcScaled_, hBitmapScaled_);
                    scaledWidth_ = newW;
                    scaledHeight_ = newH;
                    currentScale_ = scale;

                    SetStretchBltMode(hdcScaled_, HALFTONE);
                    SetBrushOrgEx(hdcScaled_, 0, 0, nullptr);
                }

                StretchBlt(hdcScaled_, 0, 0, scaledWidth_, scaledHeight_,
                    hdcMemory_, 0, 0, screenWidth_, screenHeight_, SRCCOPY);

                outWidth = scaledWidth_;
                outHeight = scaledHeight_;
                outBitmap = hBitmapScaled_;
            }

            std::vector<uint8_t> jpegData;
            if (!encodeToJpeg(outBitmap, outWidth, outHeight, quality, jpegData)) {
                return false;
            }

            base64Jpeg = base64Encode(jpegData);
            return true;
        }

        bool ScreenCapture::encodeToJpeg(HBITMAP hBitmap, int width, int height, int quality, std::vector<uint8_t>& jpegData) {
            Gdiplus::Bitmap bitmap(hBitmap, nullptr);
            if (bitmap.GetLastStatus() != Gdiplus::Ok) {
                spdlog::error("ScreenCapture: Failed to create GDI+ bitmap");
                return false;
            }

            CLSID jpegClsid;
            if (getEncoderClsid(L"image/jpeg", &jpegClsid) < 0) {
                spdlog::error("ScreenCapture: JPEG encoder not found");
                return false;
            }

            Gdiplus::EncoderParameters params;
            params.Count = 1;
            params.Parameter[0].Guid = Gdiplus::EncoderQuality;
            params.Parameter[0].Type = Gdiplus::EncoderParameterValueTypeLong;
            params.Parameter[0].NumberOfValues = 1;
            ULONG qualityValue = static_cast<ULONG>(quality);
            params.Parameter[0].Value = &qualityValue;

            IStream* stream = nullptr;
            if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, &stream))) {
                spdlog::error("ScreenCapture: Failed to create stream");
                return false;
            }

            if (bitmap.Save(stream, &jpegClsid, &params) != Gdiplus::Ok) {
                stream->Release();
                spdlog::error("ScreenCapture: Failed to save JPEG");
                return false;
            }

            STATSTG stat;
            stream->Stat(&stat, STATFLAG_NONAME);
            ULONG size = stat.cbSize.LowPart;
            jpegData.resize(size);

            LARGE_INTEGER li = {};
            stream->Seek(li, STREAM_SEEK_SET, nullptr);
            ULONG bytesRead;
            stream->Read(jpegData.data(), size, &bytesRead);
            stream->Release();

            return true;
        }

        int ScreenCapture::getEncoderClsid(const WCHAR* format, CLSID* pClsid) {
            UINT num = 0, size = 0;
            Gdiplus::GetImageEncodersSize(&num, &size);
            if (size == 0) return -1;

            auto pCodecInfo = reinterpret_cast<Gdiplus::ImageCodecInfo*>(malloc(size));
            if (!pCodecInfo) return -1;

            Gdiplus::GetImageEncoders(num, size, pCodecInfo);

            for (UINT j = 0; j < num; ++j) {
                if (wcscmp(pCodecInfo[j].MimeType, format) == 0) {
                    *pClsid = pCodecInfo[j].Clsid;
                    free(pCodecInfo);
                    return j;
                }
            }
            free(pCodecInfo);
            return -1;
        }

    }
}
