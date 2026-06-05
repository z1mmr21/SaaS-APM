#pragma once
#include <Windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <gdiplus.h>
#include <vector>
#include <string>
#include <mutex>
#include <memory>

#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "dxgi.lib")

namespace apm {
    namespace remote {

        struct DirtyTile {
            int x, y, w, h;
            std::string base64Jpeg;
        };

        struct CursorInfo {
            int x = 0;
            int y = 0;
            bool visible = false;
            std::string cursorType = "arrow"; // arrow, hand, ibeam, wait, cross
        };

        class DXGICapture {
        public:
            DXGICapture();
            ~DXGICapture();

            bool initialize();
            void shutdown();
            bool isInitialized() const { return initialized_; }

            bool captureDirtyTiles(std::vector<DirtyTile>& tiles, int quality, float scale);

            bool captureFullFrame(std::string& base64Jpeg, int quality, float scale);

            CursorInfo getCursorInfo(float scale) const;

            int getScreenWidth() const { return screenWidth_; }
            int getScreenHeight() const { return screenHeight_; }

        private:
            bool reinitDuplication();
            bool encodeTileToJpeg(const uint8_t* pixels, int stride, int x, int y, int w, int h,
                int quality, std::vector<uint8_t>& jpegData);
            bool encodeFullFrameToJpeg(const uint8_t* pixels, int stride, int width, int height,
                int quality, float scale, std::vector<uint8_t>& jpegData);
            int getEncoderClsid(const WCHAR* format, CLSID* pClsid);
            static std::string base64Encode(const std::vector<uint8_t>& data);

            int screenWidth_ = 0;
            int screenHeight_ = 0;

            ID3D11Device* device_ = nullptr;
            ID3D11DeviceContext* context_ = nullptr;
            IDXGIOutputDuplication* duplication_ = nullptr;
            ID3D11Texture2D* stagingTexture_ = nullptr;

            ULONG_PTR gdiplusToken_ = 0;

            static const int TILE_SIZE = 128;

            bool initialized_ = false;
            bool frameAcquired_ = false;
            int failCount_ = 0;
            std::mutex mutex_;
        };

    }
}
