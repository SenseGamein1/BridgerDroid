// BridgerDroid Windows 11 Media Foundation Virtual Camera COM DLL
// Exposes CLSID {B8F5D4E2-31A9-4C77-9D2B-4F8E6A1C0D55} ("BridgerDroid Camera")
// Implements IMFMediaSourceEx + IMFGetService + IKsControl + IMFMediaStream2 + IMFAttributes
// and reads live 1280x720 RGB32 (BGRA) frames from shared memory "Local\BridgerDroid_VCam".
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <objbase.h>
#include <shlwapi.h>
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

static HMODULE g_module = nullptr;
static std::atomic<long> g_dllRefCount{0};
static IMFVirtualCamera* g_virtualCam = nullptr;
static SRWLOCK g_vcamLock = SRWLOCK_INIT;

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

    // IUnknown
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
            if (m_view && memcmp(m_view, "BDCV", 4) == 0) {
                memcpy(dst, m_view + kHeaderSize, kFrameBytes);
            } else {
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

    // IMFMediaStream2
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

    // IKsControl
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

    // IMFMediaSource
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

    // IMFMediaSourceEx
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
    IFACEMETHODIMP SetD3DManager(IUnknown*) override {
        return S_OK;
    }

    // IMFGetService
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

    // IKsControl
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

    // IMFActivate
    IFACEMETHODIMP ActivateObject(REFIID riid, void** ppv) override {
        auto* src = new BridgerMediaSource();
        HRESULT hr = src->QueryInterface(riid, ppv);
        src->Release();
        return hr;
    }
    IFACEMETHODIMP ShutdownObject() override { return S_OK; }
    IFACEMETHODIMP DetachObject() override { return S_OK; }

    // IMFAttributes forwarding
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
        // FrameServer asks for IMFActivate when activating virtual camera media source factories;
        // direct COM callers may ask for IMFMediaSource / IMFMediaSourceEx directly.
        if (riid == IID_IMFActivate || riid == IID_IMFAttributes) {
            auto* act = new BridgerActivate();
            HRESULT hr = act->QueryInterface(riid, ppv);
            act->Release();
            return hr;
        }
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

    HRESULT hrUser = RegisterClsidAtRoot(HKEY_CURRENT_USER, L"Software\\Classes\\", path);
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

extern "C" HRESULT __stdcall BridgerVCamStart() {
    AcquireSRWLockExclusive(&g_vcamLock);
    if (g_virtualCam) {
        ReleaseSRWLockExclusive(&g_vcamLock);
        return S_OK;
    }

    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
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
