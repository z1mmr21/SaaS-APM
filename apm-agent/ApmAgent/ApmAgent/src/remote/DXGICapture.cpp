#include "DXGICapture.h"
#include <spdlog/spdlog.h>
#include <objidl.h>
#include <algorithm>

namespace apm {
    namespace remote {

        static const char b64_chars[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

        std::string DXGICapture::base64Encode(const std::vector<uint8_t>& data) {
            std::string result;
            result.reserve(((data.size() + 2) / 3) * 4);
            size_t i = 0;
            const size_t len = data.size();
            while (i < len) {
                uint32_t a = i < len ? data[i++] : 0;
                uint32_t b = i < len ? data[i++] : 0;
                uint32_t c = i < len ? data[i++] : 0;
                uint32_t triple = (a << 16) + (b << 8) + c;
                result.push_back(b64_chars[(triple >> 18) & 0x3F]);
                result.push_back(b64_chars[(triple >> 12) & 0x3F]);
                result.push_back((i - 2 < len) ? b64_chars[(triple >> 6) & 0x3F] : '=');
                result.push_back((i - 1 < len) ? b64_chars[triple & 0x3F] : '=');
            }
            return result;
        }

        DXGICapture::DXGICapture() {}

        DXGICapture::~DXGICapture() {
            shutdown();
        }

        bool DXGICapture::initialize() {
            std::lock_guard<std::mutex> lock(mutex_);
            if (initialized_) return true;

            Gdiplus::GdiplusStartupInput gdiplusInput;
            if (Gdiplus::GdiplusStartup(&gdiplusToken_, &gdiplusInput, nullptr) != Gdiplus::Ok) {
                spdlog::error("DXGICapture: Failed to initialize GDI+");
                return false;
            }

            D3D_FEATURE_LEVEL featureLevel;
            D3D_FEATURE_LEVEL featureLevels[] = { D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1 };

            HRESULT hr = D3D11CreateDevice(
                nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
                0, featureLevels, 2,
                D3D11_SDK_VERSION, &device_, &featureLevel, &context_);

            if (FAILED(hr)) {
                hr = D3D11CreateDevice(
                    nullptr, D3D_DRIVER_TYPE_WARP, nullptr,
                    0, featureLevels, 2,
                    D3D11_SDK_VERSION, &device_, &featureLevel, &context_);

                if (FAILED(hr)) {
                    spdlog::error("DXGICapture: D3D11CreateDevice failed (0x{:X})", (unsigned)hr);
                    return false;
                }
                spdlog::warn("DXGICapture: Using WARP (software) renderer");
            }

            if (!reinitDuplication()) {
                spdlog::error("DXGICapture: Failed to initialize output duplication");
                return false;
            }

            initialized_ = true;
            spdlog::info("DXGICapture: Initialized ({}x{}, tile size {})", screenWidth_, screenHeight_, TILE_SIZE);
            return true;
        }

        bool DXGICapture::reinitDuplication() {
            if (duplication_) { duplication_->Release(); duplication_ = nullptr; }
            if (stagingTexture_) { stagingTexture_->Release(); stagingTexture_ = nullptr; }

            IDXGIDevice* dxgiDevice = nullptr;
            device_->QueryInterface(__uuidof(IDXGIDevice), (void**)&dxgiDevice);
            if (!dxgiDevice) return false;

            IDXGIAdapter* adapter = nullptr;
            dxgiDevice->GetAdapter(&adapter);
            dxgiDevice->Release();
            if (!adapter) return false;

            IDXGIOutput* output = nullptr;
            adapter->EnumOutputs(0, &output); 
            adapter->Release();
            if (!output) return false;

            DXGI_OUTPUT_DESC desc;
            output->GetDesc(&desc);
            screenWidth_ = desc.DesktopCoordinates.right - desc.DesktopCoordinates.left;
            screenHeight_ = desc.DesktopCoordinates.bottom - desc.DesktopCoordinates.top;

            IDXGIOutput1* output1 = nullptr;
            output->QueryInterface(__uuidof(IDXGIOutput1), (void**)&output1);
            output->Release();
            if (!output1) return false;

            HRESULT hr = output1->DuplicateOutput(device_, &duplication_);
            output1->Release();

            if (FAILED(hr)) {
                spdlog::error("DXGICapture: DuplicateOutput failed (0x{:X})", (unsigned)hr);
                return false;
            }

            D3D11_TEXTURE2D_DESC texDesc = {};
            texDesc.Width = screenWidth_;
            texDesc.Height = screenHeight_;
            texDesc.MipLevels = 1;
            texDesc.ArraySize = 1;
            texDesc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
            texDesc.SampleDesc.Count = 1;
            texDesc.Usage = D3D11_USAGE_STAGING;
            texDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;

            hr = device_->CreateTexture2D(&texDesc, nullptr, &stagingTexture_);
            if (FAILED(hr)) {
                spdlog::error("DXGICapture: CreateTexture2D staging failed (0x{:X})", (unsigned)hr);
                return false;
            }

            return true;
        }

        void DXGICapture::shutdown() {
            std::lock_guard<std::mutex> lock(mutex_);
            if (!initialized_) return;

            if (frameAcquired_ && duplication_) {
                duplication_->ReleaseFrame();
                frameAcquired_ = false;
            }
            if (duplication_) { duplication_->Release(); duplication_ = nullptr; }
            if (stagingTexture_) { stagingTexture_->Release(); stagingTexture_ = nullptr; }
            if (context_) { context_->Release(); context_ = nullptr; }
            if (device_) { device_->Release(); device_ = nullptr; }

            if (gdiplusToken_) {
                Gdiplus::GdiplusShutdown(gdiplusToken_);
                gdiplusToken_ = 0;
            }

            initialized_ = false;
            spdlog::info("DXGICapture: Shutdown");
        }

        bool DXGICapture::captureDirtyTiles(std::vector<DirtyTile>& tiles, int quality, float scale) {
            std::lock_guard<std::mutex> lock(mutex_);
            if (!initialized_ || !duplication_) return false;

            tiles.clear();

            if (frameAcquired_) {
                duplication_->ReleaseFrame();
                frameAcquired_ = false;
            }

            DXGI_OUTDUPL_FRAME_INFO frameInfo;
            IDXGIResource* resource = nullptr;

            HRESULT hr = duplication_->AcquireNextFrame(100, &frameInfo, &resource);

            if (hr == DXGI_ERROR_WAIT_TIMEOUT) {
                return false; // No changes
            }

            if (hr == DXGI_ERROR_ACCESS_LOST) {
                spdlog::warn("DXGICapture: Access lost, reinitializing...");
                resource = nullptr;
                reinitDuplication();
                return false;
            }

            if (FAILED(hr)) {
                failCount_++;
                if (failCount_ > 10) {
                    spdlog::error("DXGICapture: AcquireNextFrame failed {} times, reinit", failCount_);
                    reinitDuplication();
                    failCount_ = 0;
                }
                return false;
            }

            failCount_ = 0;
            frameAcquired_ = true;

            ID3D11Texture2D* frameTexture = nullptr;
            hr = resource->QueryInterface(__uuidof(ID3D11Texture2D), (void**)&frameTexture);
            resource->Release();

            if (FAILED(hr) || !frameTexture) {
                duplication_->ReleaseFrame();
                frameAcquired_ = false;
                return false;
            }

            context_->CopyResource(stagingTexture_, frameTexture);
            frameTexture->Release();

            UINT dirtyRectsSize = 0;
            duplication_->GetFrameDirtyRects(0, nullptr, &dirtyRectsSize);

            std::vector<RECT> dirtyRects;
            if (dirtyRectsSize > 0) {
                dirtyRects.resize(dirtyRectsSize / sizeof(RECT));
                hr = duplication_->GetFrameDirtyRects(dirtyRectsSize, dirtyRects.data(), &dirtyRectsSize);
                if (FAILED(hr)) {
                    dirtyRects.clear();
                }
            }

            if (dirtyRects.empty()) {
                RECT fullRect = { 0, 0, screenWidth_, screenHeight_ };
                dirtyRects.push_back(fullRect);
            }

            D3D11_MAPPED_SUBRESOURCE mapped;
            hr = context_->Map(stagingTexture_, 0, D3D11_MAP_READ, 0, &mapped);
            if (FAILED(hr)) {
                duplication_->ReleaseFrame();
                frameAcquired_ = false;
                return false;
            }

            const uint8_t* pixels = static_cast<const uint8_t*>(mapped.pData);
            int stride = mapped.RowPitch;

            std::vector<bool> dirtyTileMap;
            int tilesX = (screenWidth_ + TILE_SIZE - 1) / TILE_SIZE;
            int tilesY = (screenHeight_ + TILE_SIZE - 1) / TILE_SIZE;
            dirtyTileMap.resize(tilesX * tilesY, false);

            for (const auto& rect : dirtyRects) {
                int startTX = rect.left / TILE_SIZE;
                int startTY = rect.top / TILE_SIZE;
                int endTX = (rect.right + TILE_SIZE - 1) / TILE_SIZE;
                int endTY = (rect.bottom + TILE_SIZE - 1) / TILE_SIZE;

                startTX = (std::max)(0, startTX);
                startTY = (std::max)(0, startTY);
                endTX = (std::min)(tilesX, endTX);
                endTY = (std::min)(tilesY, endTY);

                for (int ty = startTY; ty < endTY; ++ty) {
                    for (int tx = startTX; tx < endTX; ++tx) {
                        dirtyTileMap[ty * tilesX + tx] = true;
                    }
                }
            }

            for (int ty = 0; ty < tilesY; ++ty) {
                for (int tx = 0; tx < tilesX; ++tx) {
                    if (!dirtyTileMap[ty * tilesX + tx]) continue;

                    int tileX = tx * TILE_SIZE;
                    int tileY = ty * TILE_SIZE;
                    int tileW = (std::min)(TILE_SIZE, screenWidth_ - tileX);
                    int tileH = (std::min)(TILE_SIZE, screenHeight_ - tileY);

                    int scaledX = static_cast<int>(tileX * scale);
                    int scaledY = static_cast<int>(tileY * scale);
                    int scaledW = static_cast<int>(tileW * scale);
                    int scaledH = static_cast<int>(tileH * scale);
                    if (scaledW <= 0 || scaledH <= 0) continue;

                    std::vector<uint8_t> jpegData;
                    if (encodeTileToJpeg(pixels, stride, tileX, tileY, tileW, tileH, quality, jpegData)) {
                        DirtyTile tile;
                        tile.x = scaledX;
                        tile.y = scaledY;
                        tile.w = scaledW;
                        tile.h = scaledH;
                        tile.base64Jpeg = base64Encode(jpegData);
                        tiles.push_back(std::move(tile));
                    }
                }
            }

            context_->Unmap(stagingTexture_, 0);
            return !tiles.empty();
        }

        bool DXGICapture::captureFullFrame(std::string& base64Jpeg, int quality, float scale) {
            std::lock_guard<std::mutex> lock(mutex_);
            if (!initialized_ || !duplication_) return false;

            if (frameAcquired_) {
                duplication_->ReleaseFrame();
                frameAcquired_ = false;
            }

            DXGI_OUTDUPL_FRAME_INFO frameInfo;
            IDXGIResource* resource = nullptr;

            HRESULT hr = duplication_->AcquireNextFrame(500, &frameInfo, &resource);
            if (hr == DXGI_ERROR_WAIT_TIMEOUT) {
                return false;
            }
            if (hr == DXGI_ERROR_ACCESS_LOST) {
                reinitDuplication();
                return false;
            }
            if (FAILED(hr)) return false;

            frameAcquired_ = true;

            ID3D11Texture2D* frameTexture = nullptr;
            resource->QueryInterface(__uuidof(ID3D11Texture2D), (void**)&frameTexture);
            resource->Release();
            if (!frameTexture) {
                duplication_->ReleaseFrame();
                frameAcquired_ = false;
                return false;
            }

            context_->CopyResource(stagingTexture_, frameTexture);
            frameTexture->Release();

            D3D11_MAPPED_SUBRESOURCE mapped;
            hr = context_->Map(stagingTexture_, 0, D3D11_MAP_READ, 0, &mapped);
            if (FAILED(hr)) {
                duplication_->ReleaseFrame();
                frameAcquired_ = false;
                return false;
            }

            std::vector<uint8_t> jpegData;
            bool ok = encodeFullFrameToJpeg(
                static_cast<const uint8_t*>(mapped.pData), mapped.RowPitch,
                screenWidth_, screenHeight_, quality, scale, jpegData);

            context_->Unmap(stagingTexture_, 0);

            if (ok) {
                base64Jpeg = base64Encode(jpegData);
            }
            return ok;
        }

        CursorInfo DXGICapture::getCursorInfo(float scale) const {
            CursorInfo info;
            CURSORINFO ci = { sizeof(ci) };
            if (GetCursorInfo(&ci)) {
                info.visible = (ci.flags & CURSOR_SHOWING) != 0;
                info.x = static_cast<int>(ci.ptScreenPos.x * scale);
                info.y = static_cast<int>(ci.ptScreenPos.y * scale);

                HCURSOR arrow = LoadCursor(nullptr, IDC_ARROW);
                HCURSOR ibeam = LoadCursor(nullptr, IDC_IBEAM);
                HCURSOR hand = LoadCursor(nullptr, IDC_HAND);
                HCURSOR wait = LoadCursor(nullptr, IDC_WAIT);
                HCURSOR cross = LoadCursor(nullptr, IDC_CROSS);
                HCURSOR sizeNS = LoadCursor(nullptr, IDC_SIZENS);
                HCURSOR sizeWE = LoadCursor(nullptr, IDC_SIZEWE);

                if (ci.hCursor == ibeam) info.cursorType = "text";
                else if (ci.hCursor == hand) info.cursorType = "pointer";
                else if (ci.hCursor == wait) info.cursorType = "wait";
                else if (ci.hCursor == cross) info.cursorType = "crosshair";
                else if (ci.hCursor == sizeNS) info.cursorType = "ns-resize";
                else if (ci.hCursor == sizeWE) info.cursorType = "ew-resize";
                else info.cursorType = "default";
            }
            return info;
        }

        bool DXGICapture::encodeTileToJpeg(const uint8_t* pixels, int stride,
            int x, int y, int w, int h, int quality, std::vector<uint8_t>& jpegData) {

            Gdiplus::Bitmap bitmap(w, h, PixelFormat24bppRGB);

            Gdiplus::BitmapData bmpData;
            Gdiplus::Rect rect(0, 0, w, h);
            if (bitmap.LockBits(&rect, Gdiplus::ImageLockModeWrite, PixelFormat24bppRGB, &bmpData) != Gdiplus::Ok) {
                return false;
            }

            for (int row = 0; row < h; ++row) {
                const uint8_t* src = pixels + (y + row) * stride + x * 4;
                uint8_t* dst = static_cast<uint8_t*>(bmpData.Scan0) + row * bmpData.Stride;
                for (int col = 0; col < w; ++col) {
                    dst[col * 3 + 0] = src[col * 4 + 0]; // B
                    dst[col * 3 + 1] = src[col * 4 + 1]; // G
                    dst[col * 3 + 2] = src[col * 4 + 2]; // R
                }
            }

            bitmap.UnlockBits(&bmpData);

            CLSID jpegClsid;
            if (getEncoderClsid(L"image/jpeg", &jpegClsid) < 0) return false;

            Gdiplus::EncoderParameters params;
            params.Count = 1;
            params.Parameter[0].Guid = Gdiplus::EncoderQuality;
            params.Parameter[0].Type = Gdiplus::EncoderParameterValueTypeLong;
            params.Parameter[0].NumberOfValues = 1;
            ULONG q = static_cast<ULONG>(quality);
            params.Parameter[0].Value = &q;

            IStream* stream = nullptr;
            CreateStreamOnHGlobal(nullptr, TRUE, &stream);
            if (!stream) return false;

            if (bitmap.Save(stream, &jpegClsid, &params) != Gdiplus::Ok) {
                stream->Release();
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

        bool DXGICapture::encodeFullFrameToJpeg(const uint8_t* pixels, int stride,
            int width, int height, int quality, float scale, std::vector<uint8_t>& jpegData) {

            Gdiplus::Bitmap fullBitmap(width, height, stride, PixelFormat32bppRGB, const_cast<uint8_t*>(pixels));

            int outW = static_cast<int>(width * scale);
            int outH = static_cast<int>(height * scale);

            Gdiplus::Bitmap* target = &fullBitmap;
            std::unique_ptr<Gdiplus::Bitmap> scaled;

            if (scale < 1.0f && scale > 0.0f) {
                scaled = std::make_unique<Gdiplus::Bitmap>(outW, outH, PixelFormat32bppRGB);
                Gdiplus::Graphics g(scaled.get());
                g.SetInterpolationMode(Gdiplus::InterpolationModeBilinear);
                g.DrawImage(&fullBitmap, 0, 0, outW, outH);
                target = scaled.get();
            }

            CURSORINFO ci = { sizeof(ci) };
            if (GetCursorInfo(&ci) && (ci.flags & CURSOR_SHOWING)) {
                Gdiplus::Graphics g(target);
                ICONINFO ii;
                if (GetIconInfo(ci.hCursor, &ii)) {
                    int cx = static_cast<int>((ci.ptScreenPos.x - ii.xHotspot) * scale);
                    int cy = static_cast<int>((ci.ptScreenPos.y - ii.yHotspot) * scale);
                    Gdiplus::Bitmap cursorBmp(ii.hbmColor ? ii.hbmColor : ii.hbmMask, nullptr);
                    g.DrawImage(&cursorBmp, cx, cy);
                    if (ii.hbmMask) DeleteObject(ii.hbmMask);
                    if (ii.hbmColor) DeleteObject(ii.hbmColor);
                }
            }

            CLSID jpegClsid;
            if (getEncoderClsid(L"image/jpeg", &jpegClsid) < 0) return false;

            Gdiplus::EncoderParameters params;
            params.Count = 1;
            params.Parameter[0].Guid = Gdiplus::EncoderQuality;
            params.Parameter[0].Type = Gdiplus::EncoderParameterValueTypeLong;
            params.Parameter[0].NumberOfValues = 1;
            ULONG q = static_cast<ULONG>(quality);
            params.Parameter[0].Value = &q;

            IStream* stream = nullptr;
            CreateStreamOnHGlobal(nullptr, TRUE, &stream);
            if (!stream) return false;

            if (target->Save(stream, &jpegClsid, &params) != Gdiplus::Ok) {
                stream->Release();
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

        int DXGICapture::getEncoderClsid(const WCHAR* format, CLSID* pClsid) {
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
