// BridgerDroid Windows 11 Media Foundation Virtual Camera COM DLL
// Exposes CLSID {B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55} ("BridgerDroid Camera")
// Reads live 1280x720 RGB32 (BGRA) frames from shared memory "Local\BridgerDroid_VCam".
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <objbase.h>
#include <shlwapi.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mfobjects.h>
#include <mfvirtualcamera.h>
#include <strsafe.h>
#include <atomic>
#include <cstdint>
#include <cstring>

#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "mfsensorgroup.lib")
#pragma comment(lib, "shlwapi.lib")

// {B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55}
static const CLSID CLSID_BridgerDroidVCam = {
    0xb8f5d4e2, 0x31a9, 0x4c77, {0x9d, 0x2b, 0x4f, 0x8e, 0x6a, 0x1c, 0x0d, 0x55}
};
static const wchar_t* kClsidStr = L"{B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55}";
static const wchar_t* kFriendlyName = L"BridgerDroid Camera";
static const wchar_t* kShmName = L"Local\\BridgerDroid_VCam";

static const uint32_t kWidth = 1280;
static const uint32_t kHeight = 720;
static const uint32_t kStride = kWidth * 4;
static const uint32_t kHeaderSize = 32;
static const uint32_t kFrameBytes = kStride * kHeight;
static const uint32_t kShmSize = kHeaderSize + kFrameBytes;
static const int64_t kFrameDuration100ns = 333333; // ~30 fps

static HMODULE g_module = nullptr;
static std::atomic<long> g_dllRefCount{0};
static IMFVirtualCamera* g_virtualCam = nullptr;
static SRWLOCK g_vcamLock = SRWLOCK_INIT;

class BridgerMediaSource;

class BridgerMediaStream : public IMFMediaStream {
public:
    BridgerMediaStream(BridgerMediaSource* parent, IMFStreamDescriptor* sd)
        : m_ref(1), m_parent(parent), m_sd(sd), m_events(nullptr),
          m_active(false), m_shutdown(false), m_shm(nullptr), m_view(nullptr) {
        g_dllRefCount++;
        if (m_sd) m_sd->AddRef();
        MFCreateEventQueue(&m_events);
        m_shm = OpenFileMappingW(FILE_MAP_READ, FALSE, kShmName);
        if (m_shm) {
            m_view = static_cast<const uint8_t*>(
                MapViewOfFile(m_shm, FILE_MAP_READ, 0, 0, kShmSize));
        }
    }

    ~BridgerMediaStream() {
        if (m_view) UnmapViewOfFile(m_view);
        if (m_shm) CloseHandle(m_shm);
        if (m_events) m_events->Release();
        if (m_sd) m_sd->Release();
        g_dllRefCount--;
    }

    // IUnknown
    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IMFMediaEventGenerator || riid == IID_IMFMediaStream) {
            *ppv = static_cast<IMFMediaStream*>(this);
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

    // IMFMediaEventGenerator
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

    // IMFMediaStream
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
        if (!m_active) return MF_E_INVALIDREQUEST;

        if (!m_view) {
            m_shm = OpenFileMappingW(FILE_MAP_READ, FALSE, kShmName);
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
            if (m_view && memcmp(m_view, "BDCV", 4) == 0) {
                memcpy(dst, m_view + kHeaderSize, kFrameBytes);
            } else {
                // Clean calm dark slate idle frame (#121420 BGRA)
                for (uint32_t i = 0; i < kWidth * kHeight; ++i) {
                    dst[i * 4 + 0] = 0x20;
                    dst[i * 4 + 1] = 0x14;
                    dst[i * 4 + 2] = 0x12;
                    dst[i * 4 + 3] = 0xFF;
                }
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

    void NotifyStart(const PROPVARIANT* pos) {
        m_active = true;
        if (m_events) m_events->QueueEventParamVar(MEStreamStarted, GUID_NULL, S_OK, pos);
    }
    void NotifyStop() {
        m_active = false;
        PROPVARIANT empty;
        PropVariantInit(&empty);
        if (m_events) m_events->QueueEventParamVar(MEStreamStopped, GUID_NULL, S_OK, &empty);
    }
    void Shutdown() {
        m_shutdown = true;
        m_active = false;
        if (m_events) m_events->Shutdown();
    }

private:
    std::atomic<long> m_ref;
    BridgerMediaSource* m_parent;
    IMFStreamDescriptor* m_sd;
    IMFMediaEventQueue* m_events;
    bool m_active;
    bool m_shutdown;
    HANDLE m_shm;
    const uint8_t* m_view;
};

class BridgerMediaSource : public IMFMediaSource {
public:
    BridgerMediaSource()
        : m_ref(1), m_events(nullptr), m_pd(nullptr), m_stream(nullptr), m_shutdown(false) {
        g_dllRefCount++;
        MFCreateEventQueue(&m_events);
        InitDescriptors();
    }

    ~BridgerMediaSource() {
        if (m_stream) m_stream->Release();
        if (m_pd) m_pd->Release();
        if (m_events) m_events->Release();
        g_dllRefCount--;
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IMFMediaEventGenerator || riid == IID_IMFMediaSource) {
            *ppv = static_cast<IMFMediaSource*>(this);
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
            m_events->QueueEventParamUnk(MENewStream, GUID_NULL, S_OK, m_stream);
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
    IMFPresentationDescriptor* m_pd;
    BridgerMediaStream* m_stream;
    bool m_shutdown;
};

IFACEMETHODIMP BridgerMediaStream::GetMediaSource(IMFMediaSource** src) {
    if (!src) return E_POINTER;
    if (m_shutdown) return MF_E_SHUTDOWN;
    *src = m_parent;
    m_parent->AddRef();
    return S_OK;
}

class BridgerClassFactory : public IClassFactory {
public:
    BridgerClassFactory() : m_ref(1) { g_dllRefCount++; }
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
        auto* src = new BridgerMediaSource();
        HRESULT hr = src->QueryInterface(riid, ppv);
        src->Release();
        return hr;
    }
    IFACEMETHODIMP LockServer(BOOL lock) override {
        if (lock) g_dllRefCount++; else g_dllRefCount--;
        return S_OK;
    }
private:
    std::atomic<long> m_ref;
};

static HRESULT SetRegStr(HKEY root, const wchar_t* subkey, const wchar_t* valueName, const wchar_t* data) {
    HKEY key = nullptr;
    LSTATUS st = RegCreateKeyExW(root, subkey, 0, nullptr, REG_OPTION_NON_VOLATILE, KEY_SET_VALUE, nullptr, &key, nullptr);
    if (st != ERROR_SUCCESS) return HRESULT_FROM_WIN32(st);
    st = RegSetValueExW(key, valueName, 0, REG_SZ,
        reinterpret_cast<const BYTE*>(data),
        static_cast<DWORD>((wcslen(data) + 1) * sizeof(wchar_t)));
    RegCloseKey(key);
    return HRESULT_FROM_WIN32(st);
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
    if (rclsid != CLSID_BridgerDroidVCam) return CLASS_E_CLASSNOTAVAILABLE;
    auto* factory = new BridgerClassFactory();
    HRESULT hr = factory->QueryInterface(riid, ppv);
    factory->Release();
    return hr;
}

static HRESULT RegisterClsidAtRoot(HKEY root, const wchar_t* prefix, const wchar_t* dllPath) {
    wchar_t clsidKey[192] = {};
    wchar_t inprocKey[224] = {};
    StringCchPrintfW(clsidKey, 192, L"%sCLSID\\%s", prefix, kClsidStr);
    StringCchPrintfW(inprocKey, 224, L"%sCLSID\\%s\\InprocServer32", prefix, kClsidStr);

    HRESULT hr = SetRegStr(root, clsidKey, nullptr, kFriendlyName);
    if (FAILED(hr)) return hr;
    hr = SetRegStr(root, inprocKey, nullptr, dllPath);
    if (FAILED(hr)) return hr;
    return SetRegStr(root, inprocKey, L"ThreadingModel", L"Both");
}

STDAPI DllRegisterServer() {
    wchar_t path[MAX_PATH] = {};
    if (!GetModuleFileNameW(g_module, path, MAX_PATH)) return E_FAIL;

    // Register per-user (HKCU) always so MFCreateVirtualCamera works without admin rights.
    HRESULT hrUser = RegisterClsidAtRoot(HKEY_CURRENT_USER, L"Software\\Classes\\", path);
    // Best-effort machine-wide (HKCR) registration if elevated.
    HRESULT hrSys = RegisterClsidAtRoot(HKEY_CLASSES_ROOT, L"", path);
    return (SUCCEEDED(hrSys) || SUCCEEDED(hrUser)) ? S_OK : hrUser;
}

STDAPI DllUnregisterServer() {
    wchar_t clsidKeySys[192] = {};
    wchar_t clsidKeyUser[192] = {};
    StringCchPrintfW(clsidKeySys, 192, L"CLSID\\%s", kClsidStr);
    StringCchPrintfW(clsidKeyUser, 192, L"Software\\Classes\\CLSID\\%s", kClsidStr);
    LSTATUS stSys = RegDeleteTreeW(HKEY_CLASSES_ROOT, clsidKeySys);
    LSTATUS stUser = RegDeleteTreeW(HKEY_CURRENT_USER, clsidKeyUser);
    bool ok = (stSys == ERROR_SUCCESS || stSys == ERROR_FILE_NOT_FOUND || stSys == ERROR_ACCESS_DENIED)
           && (stUser == ERROR_SUCCESS || stUser == ERROR_FILE_NOT_FOUND);
    return ok ? S_OK : HRESULT_FROM_WIN32(stUser);
}

// Host-process entrypoints: activate a live Windows 11 Media Foundation Software Virtual Camera.
// Apps (Zoom, Discord, Meet, OBS, Windows Camera) enumerate devices started via MFCreateVirtualCamera.
extern "C" HRESULT __stdcall BridgerVCamStart() {
    AcquireSRWLockExclusive(&g_vcamLock);
    if (g_virtualCam) {
        ReleaseSRWLockExclusive(&g_vcamLock);
        return S_OK;
    }

    // Ensure HKCU CLSID registration exists for zero-admin activation
    DllRegisterServer();

    MFStartup(MF_VERSION, MFSTARTUP_LITE);
    IMFVirtualCamera* cam = nullptr;
    HRESULT hr = MFCreateVirtualCamera(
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
    }
    ReleaseSRWLockExclusive(&g_vcamLock);
}

extern "C" BOOL __stdcall BridgerVCamIsActive() {
    AcquireSRWLockShared(&g_vcamLock);
    BOOL active = (g_virtualCam != nullptr) ? TRUE : FALSE;
    ReleaseSRWLockShared(&g_vcamLock);
    return active;
}
