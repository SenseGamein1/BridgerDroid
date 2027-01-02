// BridgerDroid Dual-Mode Windows 10 & Windows 11 Virtual Camera COM DLL
// - Windows 11 (Build 22000+): Media Foundation Software Virtual Camera (MFCreateVirtualCamera)
//   CLSID {B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55} ("BridgerDroid Camera")
// - Windows 10 (and fallback): DirectShow Video Capture Source Filter (CLSID_VideoInputDeviceCategory)
//   CLSID {B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D56} ("BridgerDroid Camera")
// Dynamically loads mfsensorgroup.dll so Windows 10 loads and registers cleanly with zero missing-DLL errors.
// Reads live 1280x720 RGB32 (BGRA) frames from shared memory "Global\BridgerDroid_VCam" or "Local\BridgerDroid_VCam".
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <objbase.h>
#include <shlwapi.h>
#include <dshow.h>
#include <initguid.h>
#include <ks.h>
#include <ksproxy.h>
#include <ksmedia.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mfobjects.h>
#include <mfcaptureengine.h>
#include <mfvirtualcamera.h>
#include <strsafe.h>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <thread>
#include <chrono>

#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "oleaut32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "strmiids.lib")
#pragma comment(lib, "shlwapi.lib")

// Windows 11 Media Foundation Virtual Camera CLSID
// {B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55}
static const CLSID CLSID_BridgerDroidVCam = {
    0xb8f5d4e2, 0x31a9, 0x4c77, {0x9d, 0x2b, 0x4f, 0x8e, 0x6a, 0x1c, 0x0d, 0x55}
};
static const wchar_t* kClsidStr = L"{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55}";

// Windows 10 DirectShow Video Capture Source Filter CLSID
// {B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D56}
static const CLSID CLSID_BridgerDroidDShowVCam = {
    0xb8f5d4e2, 0x31a9, 0x4c77, {0x9d, 0x2b, 0x4f, 0x8e, 0x6a, 0x1c, 0x0d, 0x56}
};
static const wchar_t* kDShowClsidStr = L"{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D56}";

static const wchar_t* kFriendlyName = L"BridgerDroid Camera";
static const wchar_t* kShmNameGlobal = L"Global\\BridgerDroid_VCam";
static const wchar_t* kShmNameLocal = L"Local\\BridgerDroid_VCam";

static HANDLE OpenBridgerShm() {
    HANDLE h = OpenFileMappingW(FILE_MAP_READ, FALSE, kShmNameGlobal);
    if (!h) h = OpenFileMappingW(FILE_MAP_READ, FALSE, kShmNameLocal);
    return h;
}

static const uint32_t kWidth = 1280;
static const uint32_t kHeight = 720;
static const uint32_t kStride = kWidth * 4;
static const uint32_t kHeaderSize = 32;
static const uint32_t kFrameBytes = kStride * kHeight;
static const uint32_t kShmSize = kHeaderSize + kFrameBytes;
static const int64_t kFrameDuration100ns = 333333; // ~30 fps
static const uint64_t kMaxFrameAgeMs = 5000;

static bool ReadSeqlockFrame(const uint8_t* view, uint8_t* dst, bool bottomUp) {
    if (!view) return false;
    const auto* seqPtr = reinterpret_cast<const std::atomic<uint64_t>*>(view + 12);
    const auto* tsPtr = reinterpret_cast<const std::atomic<uint64_t>*>(view + 20);
    for (int attempt = 0; attempt < 3; ++attempt) {
        uint64_t s1 = seqPtr->load(std::memory_order_acquire);
        if (s1 == 0 || (s1 & 1ULL) != 0ULL) continue; // writer active or empty
        if (memcmp(view, "BDCV", 4) != 0) return false;
        uint64_t tsMs = tsPtr->load(std::memory_order_acquire);
        if (tsMs != 0) {
            FILETIME ft = {};
            GetSystemTimeAsFileTime(&ft);
            uint64_t now100ns = (static_cast<uint64_t>(ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
            uint64_t nowMs = (now100ns - 116444736000000000ULL) / 10000ULL;
            if (nowMs > tsMs && (nowMs - tsMs) > kMaxFrameAgeMs) return false; // stale/crashed writer
        }
        const uint8_t* src = view + kHeaderSize;
        if (!bottomUp) {
            memcpy(dst, src, kFrameBytes);
        } else {
            for (uint32_t y = 0; y < kHeight; ++y) {
                memcpy(dst + (kHeight - 1 - y) * kStride, src + y * kStride, kStride);
            }
        }
        std::atomic_thread_fence(std::memory_order_acquire);
        uint64_t s2 = seqPtr->load(std::memory_order_acquire);
        if (s1 == s2) return true;
    }
    return false;
}

static HMODULE g_module = nullptr;
static std::atomic<long> g_dllRefCount{0};
static IMFVirtualCamera* g_virtualCam = nullptr;
static bool g_dshowSessionActive = false;
static SRWLOCK g_vcamLock = SRWLOCK_INIT;

// Dynamic loader for Windows 11-only MFCreateVirtualCamera (mfsensorgroup.dll)
typedef HRESULT(STDAPICALLTYPE* PFN_MFCreateVirtualCamera)(
    MFVirtualCameraType,
    MFVirtualCameraLifetime,
    MFVirtualCameraAccess,
    LPCWSTR,
    LPCWSTR,
    const GUID*,
    ULONG,
    IMFVirtualCamera**
);

static PFN_MFCreateVirtualCamera ResolveMFCreateVirtualCamera() {
    static std::atomic<int> s_init{0};
    static PFN_MFCreateVirtualCamera s_fn = nullptr;
    if (s_init.load(std::memory_order_acquire) == 0) {
        HMODULE mod = LoadLibraryW(L"mfsensorgroup.dll");
        if (mod) {
            s_fn = reinterpret_cast<PFN_MFCreateVirtualCamera>(
                GetProcAddress(mod, "MFCreateVirtualCamera"));
        }
        s_init.store(1, std::memory_order_release);
    }
    return s_fn;
}

static bool IsWin11MfVirtualCamAvailable() {
    return ResolveMFCreateVirtualCamera() != nullptr;
}

static void FillStandbyFrameBGRA(uint8_t* dst) {
    for (uint32_t i = 0; i < kWidth * kHeight; ++i) {
        dst[i * 4 + 0] = 0x1B; // B
        dst[i * 4 + 1] = 0x18; // G
        dst[i * 4 + 2] = 0x18; // R (Obsidian #18181B)
        dst[i * 4 + 3] = 0xFF;
    }
}

// ============================================================================
// PART 1: Windows 11 Media Foundation Virtual Camera Source
// ============================================================================

class BridgerMediaSource;

class BridgerMediaStream : public IMFMediaStream2, public IKsControl {
public:
    BridgerMediaStream(BridgerMediaSource* parent, IMFStreamDescriptor* sd)
        : m_ref(1), m_parent(parent), m_sd(sd), m_events(nullptr),
          m_attrs(nullptr), m_state(MF_STREAM_STATE_STOPPED), m_shutdown(false),
          m_shm(nullptr), m_view(nullptr) {
        g_dllRefCount++;
        if (m_sd) m_sd->AddRef();
        MFCreateEventQueue(&m_events);
        if (SUCCEEDED(MFCreateAttributes(&m_attrs, 8)) && m_attrs) {
            m_attrs->SetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, PINNAME_VIDEO_CAPTURE);
            m_attrs->SetUINT32(MF_DEVICESTREAM_STREAM_ID, 0);
            m_attrs->SetUINT32(MF_DEVICESTREAM_FRAMESERVER_SHARED, 1);
            m_attrs->SetUINT32(MF_DEVICESTREAM_ATTRIBUTE_FRAMESOURCE_TYPES, MFFrameSourceTypes_Color);
        }
        m_shm = OpenBridgerShm();
        if (m_shm) {
            m_view = static_cast<const uint8_t*>(
                MapViewOfFile(m_shm, FILE_MAP_READ, 0, 0, kShmSize));
        }
    }

    ~BridgerMediaStream() {
        if (m_view) UnmapViewOfFile(m_view);
        if (m_shm) CloseHandle(m_shm);
        if (m_attrs) m_attrs->Release();
        if (m_events) m_events->Release();
        if (m_sd) m_sd->Release();
        g_dllRefCount--;
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown ||
            riid == IID_IMFMediaEventGenerator ||
            riid == IID_IMFMediaStream ||
            riid == IID_IMFMediaStream2) {
            *ppv = static_cast<IMFMediaStream2*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == __uuidof(IKsControl)) {
            *ppv = static_cast<IKsControl*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }

    IFACEMETHODIMP GetEvent(DWORD flags, IMFMediaEvent** ev) override {
        return m_events ? m_events->GetEvent(flags, ev) : MF_E_SHUTDOWN;
    }
    IFACEMETHODIMP BeginGetEvent(IMFAsyncCallback* cb, IUnknown* state) override {
        return m_events ? m_events->BeginGetEvent(cb, state) : MF_E_SHUTDOWN;
    }
    IFACEMETHODIMP EndGetEvent(IMFAsyncResult* res, IMFMediaEvent** ev) override {
        return m_events ? m_events->EndGetEvent(res, ev) : MF_E_SHUTDOWN;
    }
    IFACEMETHODIMP QueueEvent(MediaEventType met, REFGUID ext, HRESULT hr, const PROPVARIANT* val) override {
        return m_events ? m_events->QueueEventParamVar(met, ext, hr, val) : MF_E_SHUTDOWN;
    }

    IFACEMETHODIMP GetMediaSource(IMFMediaSource** src) override;
    IFACEMETHODIMP GetStreamDescriptor(IMFStreamDescriptor** sd) override {
        if (!sd) return E_POINTER;
        if (m_shutdown) return MF_E_SHUTDOWN;
        *sd = m_sd;
        if (m_sd) m_sd->AddRef();
        return S_OK;
    }
    IFACEMETHODIMP RequestSample(IUnknown* token) override {
        if (m_shutdown) return MF_E_SHUTDOWN;
        if (m_state != MF_STREAM_STATE_RUNNING) return MF_E_INVALIDREQUEST;

        if (!m_view) {
            m_shm = OpenBridgerShm();
            if (m_shm) {
                m_view = static_cast<const uint8_t*>(
                    MapViewOfFile(m_shm, FILE_MAP_READ, 0, 0, kShmSize));
            }
        }

        IMFMediaBuffer* buffer = nullptr;
        HRESULT hr = MFCreateMemoryBuffer(kFrameBytes, &buffer);
        if (FAILED(hr)) return hr;

        BYTE* dst = nullptr;
        hr = buffer->Lock(&dst, nullptr, nullptr);
        if (SUCCEEDED(hr) && dst) {
            if (!ReadSeqlockFrame(m_view, dst, false)) {
                FillStandbyFrameBGRA(dst);
            }
            buffer->Unlock();
            buffer->SetCurrentLength(kFrameBytes);
        }

        IMFSample* sample = nullptr;
        hr = MFCreateSample(&sample);
        if (SUCCEEDED(hr)) {
            sample->AddBuffer(buffer);
            int64_t now = MFGetSystemTime();
            sample->SetSampleTime(now);
            sample->SetSampleDuration(kFrameDuration100ns);
            if (token) sample->SetUnknown(MFSampleExtension_Token, token);
            m_events->QueueEventParamUnk(MEMediaSample, GUID_NULL, S_OK, sample);
            sample->Release();
        }
        buffer->Release();
        return hr;
    }

    IFACEMETHODIMP SetStreamState(MF_STREAM_STATE value) override {
        if (m_shutdown) return MF_E_SHUTDOWN;
        if (m_state == value) return S_OK;
        m_state = value;
        PROPVARIANT empty;
        PropVariantInit(&empty);
        if (value == MF_STREAM_STATE_RUNNING && m_events) {
            m_events->QueueEventParamVar(MEStreamStarted, GUID_NULL, S_OK, &empty);
        } else if (value == MF_STREAM_STATE_STOPPED && m_events) {
            m_events->QueueEventParamVar(MEStreamStopped, GUID_NULL, S_OK, &empty);
        } else if (value == MF_STREAM_STATE_PAUSED && m_events) {
            m_events->QueueEventParamVar(MEStreamPaused, GUID_NULL, S_OK, &empty);
        }
        return S_OK;
    }
    IFACEMETHODIMP GetStreamState(MF_STREAM_STATE* value) override {
        if (!value) return E_POINTER;
        *value = m_state;
        return S_OK;
    }

    IFACEMETHODIMP KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG* bytesReturned) override {
        if (bytesReturned) *bytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    IFACEMETHODIMP KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG* bytesReturned) override {
        if (bytesReturned) *bytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    IFACEMETHODIMP KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG* bytesReturned) override {
        if (bytesReturned) *bytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }

    IMFAttributes* StreamAttrs() const { return m_attrs; }

    void NotifyStart(const PROPVARIANT* pos) {
        m_state = MF_STREAM_STATE_RUNNING;
        if (m_events) m_events->QueueEventParamVar(MEStreamStarted, GUID_NULL, S_OK, pos);
    }
    void NotifyStop() {
        m_state = MF_STREAM_STATE_STOPPED;
        PROPVARIANT empty;
        PropVariantInit(&empty);
        if (m_events) m_events->QueueEventParamVar(MEStreamStopped, GUID_NULL, S_OK, &empty);
    }
    void Shutdown() {
        m_shutdown = true;
        m_state = MF_STREAM_STATE_STOPPED;
        if (m_events) m_events->Shutdown();
    }

private:
    std::atomic<long> m_ref;
    BridgerMediaSource* m_parent;
    IMFStreamDescriptor* m_sd;
    IMFMediaEventQueue* m_events;
    IMFAttributes* m_attrs;
    MF_STREAM_STATE m_state;
    bool m_shutdown;
    HANDLE m_shm;
    const uint8_t* m_view;
};

class BridgerMediaSource : public IMFMediaSourceEx, public IMFGetService, public IKsControl {
public:
    BridgerMediaSource()
        : m_ref(1), m_events(nullptr), m_attrs(nullptr), m_pd(nullptr),
          m_stream(nullptr), m_shutdown(false) {
        g_dllRefCount++;
        MFCreateEventQueue(&m_events);
        if (SUCCEEDED(MFCreateAttributes(&m_attrs, 8)) && m_attrs) {
            m_attrs->SetUINT32(MF_VIRTUALCAMERA_PROVIDE_ASSOCIATED_CAMERA_SOURCES, 0);
            m_attrs->SetGUID(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID);
        }
        InitDescriptors();
    }

    ~BridgerMediaSource() {
        if (m_stream) m_stream->Release();
        if (m_pd) m_pd->Release();
        if (m_attrs) m_attrs->Release();
        if (m_events) m_events->Release();
        g_dllRefCount--;
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown ||
            riid == IID_IMFMediaEventGenerator ||
            riid == IID_IMFMediaSource ||
            riid == IID_IMFMediaSourceEx) {
            *ppv = static_cast<IMFMediaSourceEx*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == IID_IMFGetService) {
            *ppv = static_cast<IMFGetService*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == __uuidof(IKsControl)) {
            *ppv = static_cast<IKsControl*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }

    IFACEMETHODIMP GetEvent(DWORD flags, IMFMediaEvent** ev) override {
        return m_events ? m_events->GetEvent(flags, ev) : MF_E_SHUTDOWN;
    }
    IFACEMETHODIMP BeginGetEvent(IMFAsyncCallback* cb, IUnknown* state) override {
        return m_events ? m_events->BeginGetEvent(cb, state) : MF_E_SHUTDOWN;
    }
    IFACEMETHODIMP EndGetEvent(IMFAsyncResult* res, IMFMediaEvent** ev) override {
        return m_events ? m_events->EndGetEvent(res, ev) : MF_E_SHUTDOWN;
    }
    IFACEMETHODIMP QueueEvent(MediaEventType met, REFGUID ext, HRESULT hr, const PROPVARIANT* val) override {
        return m_events ? m_events->QueueEventParamVar(met, ext, hr, val) : MF_E_SHUTDOWN;
    }

    IFACEMETHODIMP GetCharacteristics(DWORD* ch) override {
        if (!ch) return E_POINTER;
        if (m_shutdown) return MF_E_SHUTDOWN;
        *ch = MFMEDIASOURCE_IS_LIVE;
        return S_OK;
    }
    IFACEMETHODIMP CreatePresentationDescriptor(IMFPresentationDescriptor** pd) override {
        if (!pd) return E_POINTER;
        if (m_shutdown) return MF_E_SHUTDOWN;
        return m_pd ? m_pd->Clone(pd) : E_FAIL;
    }
    IFACEMETHODIMP Start(IMFPresentationDescriptor* pd, const GUID*, const PROPVARIANT* pos) override {
        if (m_shutdown) return MF_E_SHUTDOWN;
        PROPVARIANT startPos;
        PropVariantInit(&startPos);
        if (pos) PropVariantCopy(&startPos, pos);
        if (m_stream) {
            m_events->QueueEventParamUnk(MENewStream, GUID_NULL, S_OK, static_cast<IMFMediaStream2*>(m_stream));
            m_stream->NotifyStart(&startPos);
        }
        m_events->QueueEventParamVar(MESourceStarted, GUID_NULL, S_OK, &startPos);
        PropVariantClear(&startPos);
        (void)pd;
        return S_OK;
    }
    IFACEMETHODIMP Stop() override {
        if (m_shutdown) return MF_E_SHUTDOWN;
        if (m_stream) m_stream->NotifyStop();
        PROPVARIANT empty;
        PropVariantInit(&empty);
        m_events->QueueEventParamVar(MESourceStopped, GUID_NULL, S_OK, &empty);
        return S_OK;
    }
    IFACEMETHODIMP Pause() override { return MF_E_INVALID_STATE_TRANSITION; }
    IFACEMETHODIMP Shutdown() override {
        m_shutdown = true;
        if (m_stream) m_stream->Shutdown();
        if (m_events) m_events->Shutdown();
        return S_OK;
    }

    IFACEMETHODIMP GetSourceAttributes(IMFAttributes** ppAttributes) override {
        if (!ppAttributes) return E_POINTER;
        if (!m_attrs) return E_FAIL;
        *ppAttributes = m_attrs;
        m_attrs->AddRef();
        return S_OK;
    }
    IFACEMETHODIMP GetStreamAttributes(DWORD dwStreamIdentifier, IMFAttributes** ppAttributes) override {
        if (!ppAttributes) return E_POINTER;
        if (dwStreamIdentifier != 0 || !m_stream || !m_stream->StreamAttrs()) return MF_E_INVALIDSTREAMNUMBER;
        *ppAttributes = m_stream->StreamAttrs();
        (*ppAttributes)->AddRef();
        return S_OK;
    }
    IFACEMETHODIMP SetD3DManager(IUnknown*) override { return S_OK; }

    IFACEMETHODIMP GetService(REFGUID, REFIID riid, LPVOID* ppvObject) override {
        if (!ppvObject) return E_POINTER;
        *ppvObject = nullptr;
        if (riid == __uuidof(IKsControl)) {
            *ppvObject = static_cast<IKsControl*>(this);
            AddRef();
            return S_OK;
        }
        return MF_E_UNSUPPORTED_SERVICE;
    }

    IFACEMETHODIMP KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG* bytesReturned) override {
        if (bytesReturned) *bytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    IFACEMETHODIMP KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG* bytesReturned) override {
        if (bytesReturned) *bytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    IFACEMETHODIMP KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG* bytesReturned) override {
        if (bytesReturned) *bytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }

private:
    void InitDescriptors() {
        IMFMediaType* mt = nullptr;
        if (FAILED(MFCreateMediaType(&mt))) return;
        mt->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
        mt->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_RGB32);
        mt->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
        mt->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT, TRUE);
        MFSetAttributeSize(mt, MF_MT_FRAME_SIZE, kWidth, kHeight);
        MFSetAttributeRatio(mt, MF_MT_FRAME_RATE, 30, 1);
        MFSetAttributeRatio(mt, MF_MT_PIXEL_ASPECT_RATIO, 1, 1);

        IMFStreamDescriptor* sd = nullptr;
        if (SUCCEEDED(MFCreateStreamDescriptor(0, 1, &mt, &sd))) {
            sd->SetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, PINNAME_VIDEO_CAPTURE);
            sd->SetUINT32(MF_DEVICESTREAM_STREAM_ID, 0);
            sd->SetUINT32(MF_DEVICESTREAM_FRAMESERVER_SHARED, 1);
            sd->SetUINT32(MF_DEVICESTREAM_ATTRIBUTE_FRAMESOURCE_TYPES, MFFrameSourceTypes_Color);
            IMFMediaTypeHandler* handler = nullptr;
            if (SUCCEEDED(sd->GetMediaTypeHandler(&handler))) {
                handler->SetCurrentMediaType(mt);
                handler->Release();
            }
            MFCreatePresentationDescriptor(1, &sd, &m_pd);
            if (m_pd) m_pd->SelectStream(0);
            m_stream = new BridgerMediaStream(this, sd);
            sd->Release();
        }
        mt->Release();
    }

    std::atomic<long> m_ref;
    IMFMediaEventQueue* m_events;
    IMFAttributes* m_attrs;
    IMFPresentationDescriptor* m_pd;
    BridgerMediaStream* m_stream;
    bool m_shutdown;
};

IFACEMETHODIMP BridgerMediaStream::GetMediaSource(IMFMediaSource** src) {
    if (!src) return E_POINTER;
    if (m_shutdown) return MF_E_SHUTDOWN;
    *src = static_cast<IMFMediaSource*>(m_parent);
    m_parent->AddRef();
    return S_OK;
}

class BridgerActivate : public IMFActivate {
public:
    BridgerActivate() : m_ref(1), m_attrs(nullptr) {
        g_dllRefCount++;
        MFCreateAttributes(&m_attrs, 4);
    }
    ~BridgerActivate() {
        if (m_attrs) m_attrs->Release();
        g_dllRefCount--;
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IMFAttributes || riid == IID_IMFActivate) {
            *ppv = static_cast<IMFActivate*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }

    IFACEMETHODIMP ActivateObject(REFIID riid, void** ppv) override {
        auto* src = new BridgerMediaSource();
        HRESULT hr = src->QueryInterface(riid, ppv);
        src->Release();
        return hr;
    }
    IFACEMETHODIMP ShutdownObject() override { return S_OK; }
    IFACEMETHODIMP DetachObject() override { return S_OK; }

    IFACEMETHODIMP GetItem(REFGUID k, PROPVARIANT* v) override { return m_attrs->GetItem(k, v); }
    IFACEMETHODIMP GetItemType(REFGUID k, MF_ATTRIBUTE_TYPE* t) override { return m_attrs->GetItemType(k, t); }
    IFACEMETHODIMP CompareItem(REFGUID k, REFPROPVARIANT v, BOOL* r) override { return m_attrs->CompareItem(k, v, r); }
    IFACEMETHODIMP Compare(IMFAttributes* a, MF_ATTRIBUTES_MATCH_TYPE t, BOOL* r) override { return m_attrs->Compare(a, t, r); }
    IFACEMETHODIMP GetUINT32(REFGUID k, UINT32* v) override { return m_attrs->GetUINT32(k, v); }
    IFACEMETHODIMP GetUINT64(REFGUID k, UINT64* v) override { return m_attrs->GetUINT64(k, v); }
    IFACEMETHODIMP GetDouble(REFGUID k, double* v) override { return m_attrs->GetDouble(k, v); }
    IFACEMETHODIMP GetGUID(REFGUID k, GUID* v) override { return m_attrs->GetGUID(k, v); }
    IFACEMETHODIMP GetStringLength(REFGUID k, UINT32* l) override { return m_attrs->GetStringLength(k, l); }
    IFACEMETHODIMP GetString(REFGUID k, LPWSTR s, UINT32 c, UINT32* l) override { return m_attrs->GetString(k, s, c, l); }
    IFACEMETHODIMP GetAllocatedString(REFGUID k, LPWSTR* s, UINT32* l) override { return m_attrs->GetAllocatedString(k, s, l); }
    IFACEMETHODIMP GetBlobSize(REFGUID k, UINT32* s) override { return m_attrs->GetBlobSize(k, s); }
    IFACEMETHODIMP GetBlob(REFGUID k, UINT8* b, UINT32 s, UINT32* l) override { return m_attrs->GetBlob(k, b, s, l); }
    IFACEMETHODIMP GetAllocatedBlob(REFGUID k, UINT8** b, UINT32* s) override { return m_attrs->GetAllocatedBlob(k, b, s); }
    IFACEMETHODIMP GetUnknown(REFGUID k, REFIID r, LPVOID* p) override { return m_attrs->GetUnknown(k, r, p); }
    IFACEMETHODIMP SetItem(REFGUID k, REFPROPVARIANT v) override { return m_attrs->SetItem(k, v); }
    IFACEMETHODIMP DeleteItem(REFGUID k) override { return m_attrs->DeleteItem(k); }
    IFACEMETHODIMP DeleteAllItems() override { return m_attrs->DeleteAllItems(); }
    IFACEMETHODIMP SetUINT32(REFGUID k, UINT32 v) override { return m_attrs->SetUINT32(k, v); }
    IFACEMETHODIMP SetUINT64(REFGUID k, UINT64 v) override { return m_attrs->SetUINT64(k, v); }
    IFACEMETHODIMP SetDouble(REFGUID k, double v) override { return m_attrs->SetDouble(k, v); }
    IFACEMETHODIMP SetGUID(REFGUID k, REFGUID v) override { return m_attrs->SetGUID(k, v); }
    IFACEMETHODIMP SetString(REFGUID k, LPCWSTR v) override { return m_attrs->SetString(k, v); }
    IFACEMETHODIMP SetBlob(REFGUID k, const UINT8* b, UINT32 s) override { return m_attrs->SetBlob(k, b, s); }
    IFACEMETHODIMP SetUnknown(REFGUID k, IUnknown* p) override { return m_attrs->SetUnknown(k, p); }
    IFACEMETHODIMP LockStore() override { return m_attrs->LockStore(); }
    IFACEMETHODIMP UnlockStore() override { return m_attrs->UnlockStore(); }
    IFACEMETHODIMP GetCount(UINT32* c) override { return m_attrs->GetCount(c); }
    IFACEMETHODIMP GetItemByIndex(UINT32 i, GUID* k, PROPVARIANT* v) override { return m_attrs->GetItemByIndex(i, k, v); }
    IFACEMETHODIMP CopyAllItems(IMFAttributes* d) override { return m_attrs->CopyAllItems(d); }

private:
    std::atomic<long> m_ref;
    IMFAttributes* m_attrs;
};

// ============================================================================
// PART 2: Windows 10 DirectShow Video Capture Source Filter (pure SDK, no strmbase)
// ============================================================================

static void FreeMediaTypeFields(AM_MEDIA_TYPE& mt) {
    if (mt.cbFormat != 0 && mt.pbFormat) {
        CoTaskMemFree(mt.pbFormat);
        mt.pbFormat = nullptr;
        mt.cbFormat = 0;
    }
    if (mt.pUnk) {
        mt.pUnk->Release();
        mt.pUnk = nullptr;
    }
}

static HRESULT CopyMediaTypeFields(AM_MEDIA_TYPE* dst, const AM_MEDIA_TYPE* src) {
    if (!dst || !src) return E_POINTER;
    *dst = *src;
    dst->pbFormat = nullptr;
    dst->pUnk = nullptr;
    if (src->cbFormat != 0 && src->pbFormat) {
        dst->pbFormat = static_cast<BYTE*>(CoTaskMemAlloc(src->cbFormat));
        if (!dst->pbFormat) {
            dst->cbFormat = 0;
            return E_OUTOFMEMORY;
        }
        memcpy(dst->pbFormat, src->pbFormat, src->cbFormat);
    }
    if (src->pUnk) {
        dst->pUnk = src->pUnk;
        dst->pUnk->AddRef();
    }
    return S_OK;
}

static AM_MEDIA_TYPE* CreateBridgerDShowMediaType() {
    auto* mt = static_cast<AM_MEDIA_TYPE*>(CoTaskMemAlloc(sizeof(AM_MEDIA_TYPE)));
    if (!mt) return nullptr;
    memset(mt, 0, sizeof(AM_MEDIA_TYPE));
    auto* vih = static_cast<VIDEOINFOHEADER*>(CoTaskMemAlloc(sizeof(VIDEOINFOHEADER)));
    if (!vih) {
        CoTaskMemFree(mt);
        return nullptr;
    }
    memset(vih, 0, sizeof(VIDEOINFOHEADER));
    vih->rcSource = {0, 0, static_cast<LONG>(kWidth), static_cast<LONG>(kHeight)};
    vih->rcTarget = {0, 0, static_cast<LONG>(kWidth), static_cast<LONG>(kHeight)};
    vih->dwBitRate = kFrameBytes * 30 * 8;
    vih->AvgTimePerFrame = kFrameDuration100ns;
    vih->bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    vih->bmiHeader.biWidth = static_cast<LONG>(kWidth);
    // Positive height = standard bottom-up RGB32 DIB (highest compatibility across Zoom/OBS/Chrome/Discord)
    vih->bmiHeader.biHeight = static_cast<LONG>(kHeight);
    vih->bmiHeader.biPlanes = 1;
    vih->bmiHeader.biBitCount = 32;
    vih->bmiHeader.biCompression = BI_RGB;
    vih->bmiHeader.biSizeImage = kFrameBytes;

    mt->majortype = MEDIATYPE_Video;
    mt->subtype = MEDIASUBTYPE_RGB32;
    mt->bFixedSizeSamples = TRUE;
    mt->bTemporalCompression = FALSE;
    mt->lSampleSize = kFrameBytes;
    mt->formattype = FORMAT_VideoInfo;
    mt->cbFormat = sizeof(VIDEOINFOHEADER);
    mt->pbFormat = reinterpret_cast<BYTE*>(vih);
    return mt;
}

static bool IsAcceptableBridgerMediaType(const AM_MEDIA_TYPE* pmt) {
    if (!pmt) return false;
    if (pmt->majortype != MEDIATYPE_Video) return false;
    if (pmt->subtype != MEDIASUBTYPE_RGB32 && pmt->subtype != GUID_NULL) return false;
    if (pmt->formattype == FORMAT_VideoInfo && pmt->cbFormat >= sizeof(VIDEOINFOHEADER) && pmt->pbFormat) {
        const auto* vih = reinterpret_cast<const VIDEOINFOHEADER*>(pmt->pbFormat);
        int h = vih->bmiHeader.biHeight < 0 ? -vih->bmiHeader.biHeight : vih->bmiHeader.biHeight;
        if (vih->bmiHeader.biWidth != static_cast<LONG>(kWidth) || h != static_cast<int>(kHeight)) return false;
        if (vih->bmiHeader.biBitCount != 32) return false;
    }
    return true;
}

class BridgerDShowFilter;
class BridgerDShowPin;

class BridgerEnumMediaTypes : public IEnumMediaTypes {
public:
    explicit BridgerEnumMediaTypes(ULONG pos = 0) : m_ref(1), m_pos(pos) { g_dllRefCount++; }
    ~BridgerEnumMediaTypes() { g_dllRefCount--; }
    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IEnumMediaTypes) {
            *ppv = static_cast<IEnumMediaTypes*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }
    IFACEMETHODIMP Next(ULONG cMediaTypes, AM_MEDIA_TYPE** ppMediaTypes, ULONG* pcFetched) override {
        if (!ppMediaTypes) return E_POINTER;
        ULONG fetched = 0;
        while (fetched < cMediaTypes && m_pos < 1) {
            AM_MEDIA_TYPE* mt = CreateBridgerDShowMediaType();
            if (!mt) return E_OUTOFMEMORY;
            ppMediaTypes[fetched++] = mt;
            m_pos++;
        }
        if (pcFetched) *pcFetched = fetched;
        return (fetched == cMediaTypes) ? S_OK : S_FALSE;
    }
    IFACEMETHODIMP Skip(ULONG cMediaTypes) override {
        m_pos += cMediaTypes;
        return (m_pos <= 1) ? S_OK : S_FALSE;
    }
    IFACEMETHODIMP Reset() override { m_pos = 0; return S_OK; }
    IFACEMETHODIMP Clone(IEnumMediaTypes** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new BridgerEnumMediaTypes(m_pos);
        return S_OK;
    }
private:
    std::atomic<long> m_ref;
    ULONG m_pos;
};

class BridgerEnumPins : public IEnumPins {
public:
    BridgerEnumPins(IPin* pin, ULONG pos = 0) : m_ref(1), m_pin(pin), m_pos(pos) {
        g_dllRefCount++;
        if (m_pin) m_pin->AddRef();
    }
    ~BridgerEnumPins() {
        if (m_pin) m_pin->Release();
        g_dllRefCount--;
    }
    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IEnumPins) {
            *ppv = static_cast<IEnumPins*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }
    IFACEMETHODIMP Next(ULONG cPins, IPin** ppPins, ULONG* pcFetched) override {
        if (!ppPins) return E_POINTER;
        ULONG fetched = 0;
        while (fetched < cPins && m_pos < 1 && m_pin) {
            ppPins[fetched] = m_pin;
            m_pin->AddRef();
            fetched++;
            m_pos++;
        }
        if (pcFetched) *pcFetched = fetched;
        return (fetched == cPins) ? S_OK : S_FALSE;
    }
    IFACEMETHODIMP Skip(ULONG cPins) override {
        m_pos += cPins;
        return (m_pos <= 1) ? S_OK : S_FALSE;
    }
    IFACEMETHODIMP Reset() override { m_pos = 0; return S_OK; }
    IFACEMETHODIMP Clone(IEnumPins** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new BridgerEnumPins(m_pin, m_pos);
        return S_OK;
    }
private:
    std::atomic<long> m_ref;
    IPin* m_pin;
    ULONG m_pos;
};

class BridgerDShowPin : public IPin, public IAMStreamConfig, public IKsPropertySet, public IQualityControl {
public:
    explicit BridgerDShowPin(BridgerDShowFilter* filter)
        : m_ref(1), m_filter(filter), m_connected(nullptr), m_inputPin(nullptr),
          m_allocator(nullptr), m_running(false), m_topDown(false) {
        g_dllRefCount++;
        memset(&m_mt, 0, sizeof(m_mt));
        InitializeSRWLock(&m_lock);
    }

    ~BridgerDShowPin() {
        StopStreaming();
        Disconnect();
        FreeMediaTypeFields(m_mt);
        g_dllRefCount--;
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IPin) {
            *ppv = static_cast<IPin*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == IID_IAMStreamConfig) {
            *ppv = static_cast<IAMStreamConfig*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == IID_IKsPropertySet) {
            *ppv = static_cast<IKsPropertySet*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == IID_IQualityControl) {
            *ppv = static_cast<IQualityControl*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }

    // IPin
    IFACEMETHODIMP Connect(IPin* pReceivePin, const AM_MEDIA_TYPE* pmt) override {
        if (!pReceivePin) return E_POINTER;
        AcquireSRWLockExclusive(&m_lock);
        if (m_connected) {
            ReleaseSRWLockExclusive(&m_lock);
            return VFW_E_ALREADY_CONNECTED;
        }
        AM_MEDIA_TYPE chosen = {};
        if (pmt) {
            if (!IsAcceptableBridgerMediaType(pmt)) {
                ReleaseSRWLockExclusive(&m_lock);
                return VFW_E_TYPE_NOT_ACCEPTED;
            }
            if (FAILED(CopyMediaTypeFields(&chosen, pmt))) {
                ReleaseSRWLockExclusive(&m_lock);
                return E_OUTOFMEMORY;
            }
        } else {
            AM_MEDIA_TYPE* def = CreateBridgerDShowMediaType();
            if (!def) {
                ReleaseSRWLockExclusive(&m_lock);
                return E_OUTOFMEMORY;
            }
            chosen = *def;
            CoTaskMemFree(def);
        }

        HRESULT hr = pReceivePin->ReceiveConnection(this, &chosen);
        if (FAILED(hr)) {
            FreeMediaTypeFields(chosen);
            ReleaseSRWLockExclusive(&m_lock);
            return hr;
        }

        IMemInputPin* inputPin = nullptr;
        hr = pReceivePin->QueryInterface(IID_IMemInputPin, reinterpret_cast<void**>(&inputPin));
        if (FAILED(hr) || !inputPin) {
            pReceivePin->Disconnect();
            FreeMediaTypeFields(chosen);
            ReleaseSRWLockExclusive(&m_lock);
            return VFW_E_NO_TRANSPORT;
        }

        IMemAllocator* alloc = nullptr;
        hr = inputPin->GetAllocator(&alloc);
        if (FAILED(hr) || !alloc) {
            hr = CoCreateInstance(CLSID_MemoryAllocator, nullptr, CLSCTX_INPROC_SERVER,
                                  IID_IMemAllocator, reinterpret_cast<void**>(&alloc));
        }
        if (SUCCEEDED(hr) && alloc) {
            ALLOCATOR_PROPERTIES req = {};
            ALLOCATOR_PROPERTIES actual = {};
            req.cBuffers = 2;
            req.cbBuffer = static_cast<long>(kFrameBytes);
            req.cbAlign = 1;
            req.cbPrefix = 0;
            hr = alloc->SetProperties(&req, &actual);
            if (SUCCEEDED(hr)) {
                hr = inputPin->NotifyAllocator(alloc, FALSE);
            }
        }
        if (FAILED(hr) || !alloc) {
            if (alloc) alloc->Release();
            inputPin->Release();
            pReceivePin->Disconnect();
            FreeMediaTypeFields(chosen);
            ReleaseSRWLockExclusive(&m_lock);
            return hr;
        }

        FreeMediaTypeFields(m_mt);
        m_mt = chosen;
        m_topDown = false;
        if (m_mt.formattype == FORMAT_VideoInfo && m_mt.cbFormat >= sizeof(VIDEOINFOHEADER) && m_mt.pbFormat) {
            const auto* vih = reinterpret_cast<const VIDEOINFOHEADER*>(m_mt.pbFormat);
            m_topDown = (vih->bmiHeader.biHeight < 0);
        }
        m_connected = pReceivePin;
        m_connected->AddRef();
        m_inputPin = inputPin;
        m_allocator = alloc;
        ReleaseSRWLockExclusive(&m_lock);
        return S_OK;
    }
    IFACEMETHODIMP ReceiveConnection(IPin*, const AM_MEDIA_TYPE*) override { return E_UNEXPECTED; }
    IFACEMETHODIMP Disconnect() override {
        StopStreaming();
        AcquireSRWLockExclusive(&m_lock);
        if (m_allocator) {
            m_allocator->Decommit();
            m_allocator->Release();
            m_allocator = nullptr;
        }
        if (m_inputPin) {
            m_inputPin->Release();
            m_inputPin = nullptr;
        }
        if (m_connected) {
            m_connected->Release();
            m_connected = nullptr;
        }
        ReleaseSRWLockExclusive(&m_lock);
        return S_OK;
    }
    IFACEMETHODIMP ConnectedTo(IPin** pPin) override {
        if (!pPin) return E_POINTER;
        AcquireSRWLockShared(&m_lock);
        *pPin = m_connected;
        if (m_connected) m_connected->AddRef();
        HRESULT hr = m_connected ? S_OK : VFW_E_NOT_CONNECTED;
        ReleaseSRWLockShared(&m_lock);
        return hr;
    }
    IFACEMETHODIMP ConnectionMediaType(AM_MEDIA_TYPE* pmt) override {
        if (!pmt) return E_POINTER;
        AcquireSRWLockShared(&m_lock);
        if (!m_connected) {
            ReleaseSRWLockShared(&m_lock);
            return VFW_E_NOT_CONNECTED;
        }
        HRESULT hr = CopyMediaTypeFields(pmt, &m_mt);
        ReleaseSRWLockShared(&m_lock);
        return hr;
    }
    IFACEMETHODIMP QueryPinInfo(PIN_INFO* pInfo) override;
    IFACEMETHODIMP QueryDirection(PIN_DIRECTION* pPinDir) override {
        if (!pPinDir) return E_POINTER;
        *pPinDir = PINDIR_OUTPUT;
        return S_OK;
    }
    IFACEMETHODIMP QueryId(LPWSTR* Id) override {
        if (!Id) return E_POINTER;
        const wchar_t* idStr = L"Capture";
        size_t bytes = (wcslen(idStr) + 1) * sizeof(wchar_t);
        *Id = static_cast<LPWSTR>(CoTaskMemAlloc(bytes));
        if (!*Id) return E_OUTOFMEMORY;
        memcpy(*Id, idStr, bytes);
        return S_OK;
    }
    IFACEMETHODIMP QueryAccept(const AM_MEDIA_TYPE* pmt) override {
        return IsAcceptableBridgerMediaType(pmt) ? S_OK : S_FALSE;
    }
    IFACEMETHODIMP EnumMediaTypes(IEnumMediaTypes** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new BridgerEnumMediaTypes();
        return S_OK;
    }
    IFACEMETHODIMP QueryInternalConnections(IPin**, ULONG*) override { return E_NOTIMPL; }
    IFACEMETHODIMP EndOfStream() override { return S_OK; }
    IFACEMETHODIMP BeginFlush() override { return S_OK; }
    IFACEMETHODIMP EndFlush() override { return S_OK; }
    IFACEMETHODIMP NewSegment(REFERENCE_TIME, REFERENCE_TIME, double) override { return S_OK; }

    // IAMStreamConfig
    IFACEMETHODIMP SetFormat(AM_MEDIA_TYPE* pmt) override {
        if (!pmt) return E_POINTER;
        if (!IsAcceptableBridgerMediaType(pmt)) return VFW_E_INVALIDMEDIATYPE;
        AcquireSRWLockExclusive(&m_lock);
        FreeMediaTypeFields(m_mt);
        HRESULT hr = CopyMediaTypeFields(&m_mt, pmt);
        if (SUCCEEDED(hr) && m_mt.formattype == FORMAT_VideoInfo && m_mt.cbFormat >= sizeof(VIDEOINFOHEADER) && m_mt.pbFormat) {
            const auto* vih = reinterpret_cast<const VIDEOINFOHEADER*>(m_mt.pbFormat);
            m_topDown = (vih->bmiHeader.biHeight < 0);
        }
        ReleaseSRWLockExclusive(&m_lock);
        return hr;
    }
    IFACEMETHODIMP GetFormat(AM_MEDIA_TYPE** ppmt) override {
        if (!ppmt) return E_POINTER;
        *ppmt = CreateBridgerDShowMediaType();
        return *ppmt ? S_OK : E_OUTOFMEMORY;
    }
    IFACEMETHODIMP GetNumberOfCapabilities(int* piCount, int* piSize) override {
        if (!piCount || !piSize) return E_POINTER;
        *piCount = 1;
        *piSize = sizeof(VIDEO_STREAM_CONFIG_CAPS);
        return S_OK;
    }
    IFACEMETHODIMP GetStreamCaps(int iIndex, AM_MEDIA_TYPE** ppmt, BYTE* pSCC) override {
        if (iIndex != 0) return S_FALSE;
        if (!ppmt || !pSCC) return E_POINTER;
        *ppmt = CreateBridgerDShowMediaType();
        if (!*ppmt) return E_OUTOFMEMORY;
        auto* caps = reinterpret_cast<VIDEO_STREAM_CONFIG_CAPS*>(pSCC);
        memset(caps, 0, sizeof(VIDEO_STREAM_CONFIG_CAPS));
        caps->guid = FORMAT_VideoInfo;
        caps->VideoStandard = 0;
        caps->InputSize = {static_cast<LONG>(kWidth), static_cast<LONG>(kHeight)};
        caps->MinCroppingSize = caps->InputSize;
        caps->MaxCroppingSize = caps->InputSize;
        caps->CropGranularityX = 1;
        caps->CropGranularityY = 1;
        caps->MinOutputSize = caps->InputSize;
        caps->MaxOutputSize = caps->InputSize;
        caps->OutputGranularityX = 1;
        caps->OutputGranularityY = 1;
        caps->MinFrameInterval = kFrameDuration100ns;
        caps->MaxFrameInterval = 666666;
        caps->MinBitsPerSecond = kFrameBytes * 15 * 8;
        caps->MaxBitsPerSecond = kFrameBytes * 30 * 8;
        return S_OK;
    }

    // IKsPropertySet (exposes PIN_CATEGORY_CAPTURE for Chrome/OBS/Zoom/Discord)
    IFACEMETHODIMP Set(REFGUID, DWORD, LPVOID, DWORD, LPVOID, DWORD) override { return E_NOTIMPL; }
    IFACEMETHODIMP Get(REFGUID guidPropSet, DWORD dwPropID, LPVOID, DWORD, LPVOID pPropData, DWORD cbPropData, DWORD* pcbReturned) override {
        if (guidPropSet != AMPROPSETID_Pin) return E_PROP_SET_UNSUPPORTED;
        if (dwPropID != AMPROPERTY_PIN_CATEGORY) return E_PROP_ID_UNSUPPORTED;
        if (pcbReturned) *pcbReturned = sizeof(GUID);
        if (!pPropData) return S_OK;
        if (cbPropData < sizeof(GUID)) return E_UNEXPECTED;
        *reinterpret_cast<GUID*>(pPropData) = PIN_CATEGORY_CAPTURE;
        return S_OK;
    }
    IFACEMETHODIMP QuerySupported(REFGUID guidPropSet, DWORD dwPropID, DWORD* pTypeSupport) override {
        if (guidPropSet != AMPROPSETID_Pin) return E_PROP_SET_UNSUPPORTED;
        if (dwPropID != AMPROPERTY_PIN_CATEGORY) return E_PROP_ID_UNSUPPORTED;
        if (pTypeSupport) *pTypeSupport = KSPROPERTY_SUPPORT_GET;
        return S_OK;
    }

    // IQualityControl
    IFACEMETHODIMP Notify(IBaseFilter*, Quality) override { return S_OK; }
    IFACEMETHODIMP SetSink(IQualityControl*) override { return S_OK; }

    void StartStreaming() {
        if (m_running.exchange(true)) return;
        AcquireSRWLockShared(&m_lock);
        IMemAllocator* alloc = m_allocator;
        IMemInputPin* inputPin = m_inputPin;
        bool topDown = m_topDown;
        if (alloc) alloc->AddRef();
        if (inputPin) inputPin->AddRef();
        ReleaseSRWLockShared(&m_lock);

        if (!alloc || !inputPin) {
            if (alloc) alloc->Release();
            if (inputPin) inputPin->Release();
            m_running.store(false);
            return;
        }
        alloc->Commit();
        m_worker = std::thread([this, alloc, inputPin, topDown]() {
            CoInitializeEx(nullptr, COINIT_MULTITHREADED);
            HANDLE shm = nullptr;
            const uint8_t* view = nullptr;
            REFERENCE_TIME ts = 0;
            while (m_running.load(std::memory_order_acquire)) {
                auto frameStart = std::chrono::steady_clock::now();
                if (!view) {
                    shm = OpenBridgerShm();
                    if (shm) {
                        view = static_cast<const uint8_t*>(
                            MapViewOfFile(shm, FILE_MAP_READ, 0, 0, kShmSize));
                    }
                }
                IMediaSample* sample = nullptr;
                if (SUCCEEDED(alloc->GetBuffer(&sample, nullptr, nullptr, 0)) && sample) {
                    BYTE* dst = nullptr;
                    if (SUCCEEDED(sample->GetPointer(&dst)) && dst && sample->GetSize() >= static_cast<long>(kFrameBytes)) {
                        if (!ReadSeqlockFrame(view, dst, !topDown)) {
                            FillStandbyFrameBGRA(dst);
                        }
                        sample->SetActualDataLength(static_cast<long>(kFrameBytes));
                        REFERENCE_TIME stopTs = ts + kFrameDuration100ns;
                        sample->SetTime(&ts, &stopTs);
                        sample->SetSyncPoint(TRUE);
                        ts = stopTs;
                        if (FAILED(inputPin->Receive(sample))) {
                            sample->Release();
                            break;
                        }
                    }
                    sample->Release();
                }
                auto elapsed = std::chrono::steady_clock::now() - frameStart;
                auto target = std::chrono::milliseconds(33);
                if (elapsed < target) std::this_thread::sleep_for(target - elapsed);
            }
            if (view) UnmapViewOfFile(view);
            if (shm) CloseHandle(shm);
            alloc->Release();
            inputPin->Release();
            CoUninitialize();
        });
    }

    void StopStreaming() {
        if (!m_running.exchange(false)) return;
        AcquireSRWLockShared(&m_lock);
        if (m_allocator) m_allocator->Decommit();
        ReleaseSRWLockShared(&m_lock);
        if (m_worker.joinable()) m_worker.join();
    }

private:
    std::atomic<long> m_ref;
    BridgerDShowFilter* m_filter;
    SRWLOCK m_lock;
    IPin* m_connected;
    IMemInputPin* m_inputPin;
    IMemAllocator* m_allocator;
    AM_MEDIA_TYPE m_mt;
    std::atomic<bool> m_running;
    bool m_topDown;
    std::thread m_worker;
};

class BridgerDShowFilter : public IBaseFilter, public IAMFilterMiscFlags {
public:
    BridgerDShowFilter()
        : m_ref(1), m_state(State_Stopped), m_clock(nullptr), m_graph(nullptr) {
        g_dllRefCount++;
        m_name[0] = L'\0';
        StringCchCopyW(m_name, 128, kFriendlyName);
        m_pin = new BridgerDShowPin(this);
    }
    ~BridgerDShowFilter() {
        if (m_pin) {
            m_pin->StopStreaming();
            m_pin->Release();
        }
        if (m_clock) m_clock->Release();
        g_dllRefCount--;
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IPersist || riid == IID_IMediaFilter || riid == IID_IBaseFilter) {
            *ppv = static_cast<IBaseFilter*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == IID_IAMFilterMiscFlags) {
            *ppv = static_cast<IAMFilterMiscFlags*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }

    // IPersist
    IFACEMETHODIMP GetClassID(CLSID* pClassID) override {
        if (!pClassID) return E_POINTER;
        *pClassID = CLSID_BridgerDroidDShowVCam;
        return S_OK;
    }

    // IMediaFilter
    IFACEMETHODIMP Stop() override {
        m_state = State_Stopped;
        if (m_pin) m_pin->StopStreaming();
        return S_OK;
    }
    IFACEMETHODIMP Pause() override {
        m_state = State_Paused;
        return S_OK;
    }
    IFACEMETHODIMP Run(REFERENCE_TIME) override {
        m_state = State_Running;
        if (m_pin) m_pin->StartStreaming();
        return S_OK;
    }
    IFACEMETHODIMP GetState(DWORD, FILTER_STATE* State) override {
        if (!State) return E_POINTER;
        *State = m_state;
        return (m_state == State_Paused) ? VFW_S_CANT_CUE : S_OK;
    }
    IFACEMETHODIMP SetSyncSource(IReferenceClock* pClock) override {
        if (m_clock) m_clock->Release();
        m_clock = pClock;
        if (m_clock) m_clock->AddRef();
        return S_OK;
    }
    IFACEMETHODIMP GetSyncSource(IReferenceClock** pClock) override {
        if (!pClock) return E_POINTER;
        *pClock = m_clock;
        if (m_clock) m_clock->AddRef();
        return S_OK;
    }

    // IBaseFilter
    IFACEMETHODIMP EnumPins(IEnumPins** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new BridgerEnumPins(static_cast<IPin*>(m_pin));
        return S_OK;
    }
    IFACEMETHODIMP FindPin(LPCWSTR Id, IPin** ppPin) override {
        if (!ppPin) return E_POINTER;
        *ppPin = nullptr;
        if (Id && wcscmp(Id, L"Capture") == 0 && m_pin) {
            *ppPin = static_cast<IPin*>(m_pin);
            (*ppPin)->AddRef();
            return S_OK;
        }
        return VFW_E_NOT_FOUND;
    }
    IFACEMETHODIMP QueryFilterInfo(FILTER_INFO* pInfo) override {
        if (!pInfo) return E_POINTER;
        StringCchCopyW(pInfo->achName, MAX_FILTER_NAME, m_name);
        pInfo->pGraph = m_graph;
        if (m_graph) m_graph->AddRef();
        return S_OK;
    }
    IFACEMETHODIMP JoinFilterGraph(IFilterGraph* pGraph, LPCWSTR pName) override {
        m_graph = pGraph;
        if (pName) StringCchCopyW(m_name, 128, pName);
        return S_OK;
    }
    IFACEMETHODIMP QueryVendorInfo(LPWSTR* pVendorInfo) override {
        if (!pVendorInfo) return E_POINTER;
        const wchar_t* v = L"BridgerDroid";
        size_t bytes = (wcslen(v) + 1) * sizeof(wchar_t);
        *pVendorInfo = static_cast<LPWSTR>(CoTaskMemAlloc(bytes));
        if (!*pVendorInfo) return E_OUTOFMEMORY;
        memcpy(*pVendorInfo, v, bytes);
        return S_OK;
    }

    // IAMFilterMiscFlags
    IFACEMETHODIMP_(ULONG) GetMiscFlags() override {
        return AM_FILTER_MISC_FLAGS_IS_SOURCE;
    }

private:
    std::atomic<long> m_ref;
    FILTER_STATE m_state;
    IReferenceClock* m_clock;
    IFilterGraph* m_graph;
    wchar_t m_name[128];
    BridgerDShowPin* m_pin;
};

IFACEMETHODIMP BridgerDShowPin::QueryPinInfo(PIN_INFO* pInfo) {
    if (!pInfo) return E_POINTER;
    pInfo->pFilter = static_cast<IBaseFilter*>(m_filter);
    if (m_filter) m_filter->AddRef();
    pInfo->dir = PINDIR_OUTPUT;
    StringCchCopyW(pInfo->achName, MAX_PIN_NAME, L"Capture");
    return S_OK;
}

// ============================================================================
// PART 3: COM Class Factories, Registration & Exported BridgerDroid Entrypoints
// ============================================================================

class BridgerClassFactory : public IClassFactory {
public:
    explicit BridgerClassFactory(bool isDShow) : m_ref(1), m_isDShow(isDShow) { g_dllRefCount++; }
    ~BridgerClassFactory() { g_dllRefCount--; }
    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IClassFactory) {
            *ppv = static_cast<IClassFactory*>(this);
            AddRef();
            return S_OK;
        }
        return E_NOINTERFACE;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return static_cast<ULONG>(++m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override {
        long r = --m_ref;
        if (r == 0) delete this;
        return static_cast<ULONG>(r);
    }
    IFACEMETHODIMP CreateInstance(IUnknown* outer, REFIID riid, void** ppv) override {
        if (outer) return CLASS_E_NOAGGREGATION;
        if (m_isDShow) {
            auto* flt = new BridgerDShowFilter();
            HRESULT hr = flt->QueryInterface(riid, ppv);
            flt->Release();
            return hr;
        }
        // Windows 11 FrameServer queries IID_IUnknown first and then QI(IID_IMFActivate)!
        if (riid == IID_IMFMediaSource || riid == IID_IMFMediaSourceEx || riid == IID_IMFGetService) {
            auto* src = new BridgerMediaSource();
            HRESULT hr = src->QueryInterface(riid, ppv);
            src->Release();
            return hr;
        }
        auto* act = new BridgerActivate();
        HRESULT hr = act->QueryInterface(riid, ppv);
        act->Release();
        return hr;
    }
    IFACEMETHODIMP LockServer(BOOL lock) override {
        if (lock) g_dllRefCount++; else g_dllRefCount--;
        return S_OK;
    }
private:
    std::atomic<long> m_ref;
    bool m_isDShow;
};

static HRESULT SetRegStr(HKEY root, const wchar_t* subkey, const wchar_t* valueName, const wchar_t* data) {
    HKEY key = nullptr;
    LSTATUS st = RegCreateKeyExW(root, subkey, 0, nullptr, REG_OPTION_NON_VOLATILE, KEY_SET_VALUE | KEY_WOW64_64KEY, nullptr, &key, nullptr);
    if (st != ERROR_SUCCESS) return HRESULT_FROM_WIN32(st);
    st = RegSetValueExW(key, valueName, 0, REG_SZ,
        reinterpret_cast<const BYTE*>(data),
        static_cast<DWORD>((wcslen(data) + 1) * sizeof(wchar_t)));
    RegCloseKey(key);
    return HRESULT_FROM_WIN32(st);
}

static HRESULT DeleteRegTree(HKEY root, const wchar_t* subkey) {
    LSTATUS st = RegDeleteTreeW(root, subkey);
    if (st == ERROR_SUCCESS || st == ERROR_FILE_NOT_FOUND) return S_OK;
    return HRESULT_FROM_WIN32(st);
}

static bool VerifyHklmInprocMatches(const wchar_t* clsidStr, const wchar_t* expectedPath) {
    wchar_t inprocKey[224] = {};
    StringCchPrintfW(inprocKey, 224, L"SOFTWARE\\Classes\\CLSID\\%s\\InprocServer32", clsidStr);
    HKEY key = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, inprocKey, 0, KEY_READ | KEY_WOW64_64KEY, &key) != ERROR_SUCCESS) {
        return false;
    }
    wchar_t stored[MAX_PATH] = {};
    DWORD type = 0;
    DWORD bytes = sizeof(stored);
    LSTATUS st = RegQueryValueExW(key, nullptr, nullptr, &type, reinterpret_cast<LPBYTE>(stored), &bytes);
    RegCloseKey(key);
    if (st != ERROR_SUCCESS || (type != REG_SZ && type != REG_EXPAND_SZ)) return false;
    stored[MAX_PATH - 1] = L'\0';
    return _wcsicmp(stored, expectedPath) == 0;
}

static HRESULT RegisterClsidAtRoot(HKEY root, const wchar_t* prefix, const wchar_t* clsidStr, const wchar_t* dllPath) {
    wchar_t clsidKey[192] = {};
    wchar_t inprocKey[224] = {};
    StringCchPrintfW(clsidKey, 192, L"%sCLSID\\%s", prefix, clsidStr);
    StringCchPrintfW(inprocKey, 224, L"%sCLSID\\%s\\InprocServer32", prefix, clsidStr);

    HRESULT hr = SetRegStr(root, clsidKey, nullptr, kFriendlyName);
    if (FAILED(hr)) return hr;
    hr = SetRegStr(root, inprocKey, nullptr, dllPath);
    if (FAILED(hr)) return hr;
    return SetRegStr(root, inprocKey, L"ThreadingModel", L"Both");
}

static bool IsDShowFilterRegistered() {
    // Check HKLM directly (64-bit view) so HKCU never shadows machine-wide DirectShow visibility
    HKEY key = nullptr;
    LSTATUS st = RegOpenKeyExW(
        HKEY_LOCAL_MACHINE,
        L"SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\\Instance\\BridgerDroid Camera",
        0,
        KEY_READ | KEY_WOW64_64KEY,
        &key
    );
    if (st == ERROR_SUCCESS) {
        RegCloseKey(key);
        return true;
    }
    st = RegOpenKeyExW(
        HKEY_LOCAL_MACHINE,
        L"SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11d0-BD3B-00A0C911CE86}\\Instance\\{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D56}",
        0,
        KEY_READ | KEY_WOW64_64KEY,
        &key
    );
    if (st == ERROR_SUCCESS) {
        RegCloseKey(key);
        return true;
    }
    return false;
}

static HRESULT RegisterDShowCaptureCategory() {
    HRESULT coHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(coHr);
    IFilterMapper2* mapper = nullptr;
    HRESULT hr = CoCreateInstance(CLSID_FilterMapper2, nullptr, CLSCTX_INPROC_SERVER,
                                  IID_IFilterMapper2, reinterpret_cast<void**>(&mapper));
    if (SUCCEEDED(hr) && mapper) {
        REGPINTYPES pinTypes = {&MEDIATYPE_Video, &MEDIASUBTYPE_RGB32};
        REGFILTERPINS2 pin = {};
        pin.dwFlags = REG_PINFLAG_B_OUTPUT;
        pin.cInstances = 1;
        pin.nMediaTypes = 1;
        pin.lpMediaType = &pinTypes;
        pin.clsPinCategory = &PIN_CATEGORY_CAPTURE;

        REGFILTER2 rf2 = {};
        rf2.dwVersion = 2;
        rf2.dwMerit = MERIT_DO_NOT_USE;
        rf2.cPins2 = 1;
        rf2.rgPins2 = &pin;

        IMoniker* moniker = nullptr;
        hr = mapper->RegisterFilter(
            CLSID_BridgerDroidDShowVCam,
            kFriendlyName,
            &moniker,
            &CLSID_VideoInputDeviceCategory,
            kFriendlyName,
            &rf2
        );
        if (moniker) moniker->Release();
        mapper->Release();
    }
    if (needUninit) CoUninitialize();
    return hr;
}

static void UnregisterDShowCaptureCategory() {
    HRESULT coHr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool needUninit = SUCCEEDED(coHr);
    IFilterMapper2* mapper = nullptr;
    if (SUCCEEDED(CoCreateInstance(CLSID_FilterMapper2, nullptr, CLSCTX_INPROC_SERVER,
                                   IID_IFilterMapper2, reinterpret_cast<void**>(&mapper))) && mapper) {
        mapper->UnregisterFilter(&CLSID_VideoInputDeviceCategory, kFriendlyName, CLSID_BridgerDroidDShowVCam);
        mapper->Release();
    }
    if (needUninit) CoUninitialize();
}

BOOL APIENTRY DllMain(HMODULE hMod, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) {
        g_module = hMod;
        DisableThreadLibraryCalls(hMod);
    }
    return TRUE;
}

STDAPI DllCanUnloadNow() {
    return (g_dllRefCount.load() == 0) ? S_OK : S_FALSE;
}

STDAPI DllGetClassObject(REFCLSID rclsid, REFIID riid, LPVOID* ppv) {
    if (rclsid == CLSID_BridgerDroidVCam) {
        auto* factory = new BridgerClassFactory(false);
        HRESULT hr = factory->QueryInterface(riid, ppv);
        factory->Release();
        return hr;
    }
    if (rclsid == CLSID_BridgerDroidDShowVCam) {
        auto* factory = new BridgerClassFactory(true);
        HRESULT hr = factory->QueryInterface(riid, ppv);
        factory->Release();
        return hr;
    }
    return CLASS_E_CLASSNOTAVAILABLE;
}

STDAPI DllRegisterServer() {
    wchar_t path[MAX_PATH] = {};
    if (!GetModuleFileNameW(g_module, path, MAX_PATH)) return E_FAIL;

    // Write DIRECTLY to HKLM\SOFTWARE\Classes FIRST — NEVER HKEY_CLASSES_ROOT!
    // On Windows, HKCR is a merged view that redirects writes back to HKCU whenever a CLSID
    // already exists under HKCU, which left HKLM empty and prevented Win11 FrameServer (LOCAL SERVICE)
    // from seeing BridgerDroid Camera even when regsvr32.exe ran elevated.
    HRESULT hrSysMf = RegisterClsidAtRoot(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Classes\\", kClsidStr, path);
    HRESULT hrSysDs = RegisterClsidAtRoot(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Classes\\", kDShowClsidStr, path);

    wchar_t userMfKey[192] = {}, userDsKey[192] = {};
    StringCchPrintfW(userMfKey, 192, L"Software\\Classes\\CLSID\\%s", kClsidStr);
    StringCchPrintfW(userDsKey, 192, L"Software\\Classes\\CLSID\\%s", kDShowClsidStr);

    if (SUCCEEDED(hrSysMf) && SUCCEEDED(hrSysDs)) {
        // Remove stale per-user HKCU keys so they can never shadow HKLM machine registration.
        DeleteRegTree(HKEY_CURRENT_USER, userMfKey);
        DeleteRegTree(HKEY_CURRENT_USER, userDsKey);
    } else if (hrSysMf == HRESULT_FROM_WIN32(ERROR_ACCESS_DENIED) ||
               hrSysDs == HRESULT_FROM_WIN32(ERROR_ACCESS_DENIED)) {
        // Never pollute HKCU when non-elevated: HKCU keys shadow HKLM and break FrameServer.
        // Return E_ACCESSDENIED so the caller triggers an elevated regsvr32 prompt.
        return HRESULT_FROM_WIN32(ERROR_ACCESS_DENIED);
    } else {
        return FAILED(hrSysMf) ? hrSysMf : hrSysDs;
    }

    // On Windows 10 (where MFCreateVirtualCamera is absent), register DirectShow Video Capture category.
    // On Windows 11, unregister DirectShow category to avoid duplicate "BridgerDroid Camera" entries.
    if (!IsWin11MfVirtualCamAvailable()) {
        HRESULT hrCat = RegisterDShowCaptureCategory();
        if (FAILED(hrCat)) return hrCat;
    } else {
        UnregisterDShowCaptureCategory();
    }
    return S_OK;
}

STDAPI DllUnregisterServer() {
    UnregisterDShowCaptureCategory();
    wchar_t k1[192] = {}, k2[192] = {}, k3[192] = {}, k4[192] = {};
    StringCchPrintfW(k1, 192, L"SOFTWARE\\Classes\\CLSID\\%s", kClsidStr);
    StringCchPrintfW(k2, 192, L"Software\\Classes\\CLSID\\%s", kClsidStr);
    StringCchPrintfW(k3, 192, L"SOFTWARE\\Classes\\CLSID\\%s", kDShowClsidStr);
    StringCchPrintfW(k4, 192, L"Software\\Classes\\CLSID\\%s", kDShowClsidStr);
    LSTATUS stSys1 = RegDeleteTreeW(HKEY_LOCAL_MACHINE, k1);
    LSTATUS stUser1 = RegDeleteTreeW(HKEY_CURRENT_USER, k2);
    LSTATUS stSys2 = RegDeleteTreeW(HKEY_LOCAL_MACHINE, k3);
    LSTATUS stUser2 = RegDeleteTreeW(HKEY_CURRENT_USER, k4);
    auto sysOk = [](LSTATUS s) {
        return s == ERROR_SUCCESS || s == ERROR_FILE_NOT_FOUND || s == ERROR_ACCESS_DENIED;
    };
    auto userOk = [](LSTATUS s) {
        return s == ERROR_SUCCESS || s == ERROR_FILE_NOT_FOUND;
    };
    if (sysOk(stSys1) && sysOk(stSys2) && userOk(stUser1) && userOk(stUser2)) return S_OK;
    LSTATUS err = !userOk(stUser1) ? stUser1 : (!userOk(stUser2) ? stUser2 : (!sysOk(stSys1) ? stSys1 : stSys2));
    return HRESULT_FROM_WIN32(err);
}

// Returns 1 for Windows 11 Media Foundation, 2 for Windows 10 DirectShow
extern "C" int __stdcall BridgerVCamGetBackend() {
    return IsWin11MfVirtualCamAvailable() ? 1 : 2;
}

extern "C" HRESULT __stdcall BridgerVCamStart() {
    AcquireSRWLockExclusive(&g_vcamLock);
    if (g_virtualCam || g_dshowSessionActive) {
        ReleaseSRWLockExclusive(&g_vcamLock);
        return S_OK;
    }

    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    // Verify HKLM CLSID exists AND points to this exact DLL path (handles updates/moved installs).
    // Never write HKCU on non-elevated runs; propagate E_ACCESSDENIED so Desktop triggers UAC regsvr32.
    wchar_t curDllPath[MAX_PATH] = {};
    const wchar_t* activeClsid = IsWin11MfVirtualCamAvailable() ? kClsidStr : kDShowClsidStr;
    bool regValid = GetModuleFileNameW(g_module, curDllPath, MAX_PATH) != 0
        && VerifyHklmInprocMatches(activeClsid, curDllPath);
    if (!regValid) {
        HRESULT hrReg = DllRegisterServer();
        if (FAILED(hrReg)) {
            ReleaseSRWLockExclusive(&g_vcamLock);
            return hrReg;
        }
    }

    PFN_MFCreateVirtualCamera fnCreate = ResolveMFCreateVirtualCamera();
    if (!fnCreate) {
        // Windows 10 path: DirectShow capture filter reads Local/Global\BridgerDroid_VCam directly
        HRESULT hrReg = RegisterDShowCaptureCategory();
        if (FAILED(hrReg) && IsDShowFilterRegistered()) {
            hrReg = S_OK;
        }
        if (SUCCEEDED(hrReg)) {
            g_dshowSessionActive = true;
        }
        ReleaseSRWLockExclusive(&g_vcamLock);
        return hrReg;
    }

    MFStartup(MF_VERSION, MFSTARTUP_LITE);
    IMFVirtualCamera* cam = nullptr;
    HRESULT hr = fnCreate(
        MFVirtualCameraType_SoftwareCameraSource,
        MFVirtualCameraLifetime_Session,
        MFVirtualCameraAccess_CurrentUser,
        kFriendlyName,
        kClsidStr,
        nullptr,
        0,
        &cam
    );
    if (SUCCEEDED(hr) && cam) {
        hr = cam->Start(nullptr);
        if (SUCCEEDED(hr)) {
            g_virtualCam = cam;
        } else {
            cam->Shutdown();
            cam->Release();
        }
    }
    ReleaseSRWLockExclusive(&g_vcamLock);
    return hr;
}

extern "C" void __stdcall BridgerVCamStop() {
    AcquireSRWLockExclusive(&g_vcamLock);
    if (g_virtualCam) {
        g_virtualCam->Stop();
        g_virtualCam->Remove();
        g_virtualCam->Shutdown();
        g_virtualCam->Release();
        g_virtualCam = nullptr;
        MFShutdown();
    }
    g_dshowSessionActive = false;
    ReleaseSRWLockExclusive(&g_vcamLock);
}

extern "C" BOOL __stdcall BridgerVCamIsActive() {
    AcquireSRWLockShared(&g_vcamLock);
    BOOL active = (g_virtualCam != nullptr || g_dshowSessionActive) ? TRUE : FALSE;
    ReleaseSRWLockShared(&g_vcamLock);
    return active;
}
