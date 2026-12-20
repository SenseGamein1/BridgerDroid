# BridgerDroid — Wire Protocol Specification (`PROTOCOL.md`)

> **Protocol Version:** `1` (`PROTOCOL_VERSION = 1`)  
> **Wire Encoding:** Length-prefixed **Protobuf v3** (`shared-proto/schema/bridge.proto`)  
> **Transport Security:** **TLS 1.3** with mutual pinned **Ed25519** certificates (SHA-256 SPKI fingerprint pinning)

---

## 1. Design Principles

1. **Transport-Agnostic:** Identical framing over USB ADB TCP tunnels, LAN Wi-Fi/Ethernet, and Tailscale/WireGuard subnets.
2. **Forward & Backward Compatible:** Every handshake negotiates `protocol_version`, `min_supported_version`, and a 64-bit `capabilities` bitmask + `feature_flags[]`. Unknown Protobuf fields or unsupported capability bits are safely ignored; UI disables unsupported toggles gracefully instead of crashing.
3. **Zero Head-of-Line Blocking:** Three distinct logical socket channels over TLS 1.3:
   - **Channel `0x00` (Control):** Reliable, ordered, `TCP_NODELAY`, monotonic `seq`/`ack` for seamless USB↔LAN failover.
   - **Channel `0x01` (Bulk):** On-demand pooled TLS connections for gallery thumbnails, file transfers, and drag-drop staging (supports byte-offset resume).
   - **Channel `0x02` (Realtime):** `TCP_NODELAY` stream for H.264 video frames, Virtual Camera frames, Opus audio packets, and high-rate touch/mouse deltas, with bounded userspace drop-oldest congestion handling.

---

## 2. Binary Frame Envelope

Every frame on every TLS 1.3 channel begins with an 8-byte big-endian header followed by `payload_len` bytes of serialized Protobuf `Envelope`:

```text
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|   Magic (0x42, 0x44 = "BD")   |  Version (1)  |  Channel / Flg|
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                       Payload Length (u32 BE)                 |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                   Protobuf Envelope (N bytes)                 |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

- **Magic:** `0x42 0x44` (`"BD"`). Immediate disconnect if mismatched.
- **Version:** `0x01`.
- **Channel / Flags byte:**
  - Bits `0..1`: Channel (`0 = Control`, `1 = Bulk`, `2 = Realtime`)
  - Bit `2`: `FLAG_COMPRESSED_LZ4` (optional for large metadata/gallery batches)
  - Bit `3`: `FLAG_SENSITIVE` (hints peers never to persist payload to disk logs)
  - Bits `4..7`: Reserved (`0`)
- **Max Frame Size:** `16 MiB` (`16_777_216` bytes) hard guard against OOM/malformed length headers.

---

## 3. Pairing & Mutual Authentication Flow

### 3.1 QR Code / 1-Click USB Pairing Payload
Encoded as a compact URI (`BridgerDroid://pair?v=1&...`):
```json
{
  "v": 1,
  "device_id": "uuid-v4",
  "name": "Desktop-Win11",
  "platform": "windows",
  "ips": ["192.168.1.42"],
  "port": 53317,
  "fp": "sha256-hex-of-ed25519-spki",
  "secret": "base64url-256bit-ephemeral-token",
  "exp": 1797600000
}
```
1. Phone connects via TLS 1.3 to PC (over USB ADB tunnel `127.0.0.1:53317` or LAN IP).
2. Both sides verify the peer's TLS certificate SPKI SHA-256 against the pinned fingerprint (or compute a 6-digit SAS code `SHA256(client_fp || server_fp || nonce)` during manual PIN pairing).
3. Client sends `Hello` containing `device_id`, `device_name`, `platform`, `protocol_version`, `capabilities`, and `pair_secret` (on initial pair) or `session_resume` token (on reconnect).
4. Server validates `pair_secret` (or previously stored pinned `device_id -> cert_fp` in trusted store), responds with `HelloAck`, and persists the mutual pin.

### 3.2 Session Resume & USB ↔ LAN Failover
- On a link transition (e.g., USB plugged in while LAN is active, or USB unplugged):
  - New socket completes TLS 1.3 mutual pin check and sends `Hello` with `resume_session_id` + `last_rx_seq`.
  - Peer replays any unacknowledged control frames (`seq > last_rx_seq`) from its 256-entry ring buffer and promotes the higher-priority transport (`USB > LAN > VPN`).

---

## 4. Capability Bitmask (`uint64`)

| Bit | Constant | Description |
| :--- | :--- | :--- |
| `0` | `CAP_CLIPBOARD_TEXT` | Two-way plain/rich text clipboard |
| `1` | `CAP_CLIPBOARD_IMAGE` | Two-way image clipboard (PNG/WebP/JPEG) |
| `2` | `CAP_OTP_BRIDGE` | OTP detection & auto-type bridge |
| `3` | `CAP_GALLERY_MEDIASTORE` | Native MediaStore gallery streaming & drag-drop |
| `4` | `CAP_FILE_TRANSFER` | Resumable chunked file/folder transfer |
| `5` | `CAP_NOTIFICATIONS` | Two-way notifications + inline quick reply |
| `6` | `CAP_CALLS_SMS` | Calls & SMS hub + auto-pause media |
| `7` | `CAP_DOCK_CONTROLS` | Custom PC Dock + macros + context auto-switch |
| `8` | `CAP_AUDIO_MIXER` | Per-app volume mixer & audio output switcher |
| `9` | `CAP_INPUT_TO_PC` | Phone trackpad/keyboard/gyro → PC |
| `10` | `CAP_INPUT_TO_PHONE` | PC mouse/keyboard → Phone |
| `11` | `CAP_VIRTUAL_CAM` | Phone camera → PC Virtual Camera |
| `12` | `CAP_VIRTUAL_MIC` | Phone mic → PC Virtual Mic |
| `13` | `CAP_PC_AUDIO_TO_PHONE` | WASAPI PC audio → Phone headphones |
| `14` | `CAP_SCREEN_MIRROR` | Hardware H.264/HEVC screen mirroring |
| `15` | `CAP_MIRROR_AUDIO` | Phone internal audio forwarding |
| `16` | `CAP_POWER_COMMANDS` | Remote PC power & whitelisted commands |
| `17` | `CAP_MEDIA_SMTC` | Two-way SMTC media controls & album art |
| `18` | `CAP_FIND_DEVICE` | Ring / Find My Phone & ringer mode control |
| `19` | `CAP_STORAGE_BROWSE` | On-demand quick file browser / drawer |

---

## 5. Canonical Protobuf v3 Schema (`shared-proto/schema/bridge.proto`)

```protobuf
syntax = "proto3";
package BridgerDroid.proto.v1;

enum Platform {
  PLATFORM_UNKNOWN = 0;
  PLATFORM_WINDOWS = 1;
  PLATFORM_ANDROID = 2;
  PLATFORM_MACOS   = 3;
  PLATFORM_IOS     = 4;
  PLATFORM_LINUX   = 5;
  PLATFORM_WEB     = 6;
}

enum TransportKind {
  TRANSPORT_UNKNOWN = 0;
  TRANSPORT_USB_ADB = 1;
  TRANSPORT_LAN     = 2;
  TRANSPORT_VPN     = 3;
}

message Envelope {
  uint64 seq = 1;
  uint64 ack = 2;
  int64 timestamp_ms = 3;

  oneof payload {
    // Core Session & Health
    Hello hello = 10;
    HelloAck hello_ack = 11;
    Ping ping = 12;
    Pong pong = 13;
    UnpairRequest unpair = 14;
    ErrorMessage error = 15;

    // Clipboard & OTP
    ClipboardSync clipboard_sync = 20;
    OtpAlert otp_alert = 21;

    // Native Gallery & Instant Screenshot
    GalleryListRequest gallery_list_req = 30;
    GalleryListResponse gallery_list_res = 31;
    GalleryThumbRequest gallery_thumb_req = 32;
    GalleryThumbResponse gallery_thumb_res = 33;
    GalleryActionRequest gallery_action_req = 34;
    GalleryActionResponse gallery_action_res = 35;
    ScreenshotEvent screenshot_event = 36;

    // Resumable File Transfer (Control + Bulk Channel)
    TransferOffer transfer_offer = 40;
    TransferAccept transfer_accept = 41;
    TransferChunk transfer_chunk = 42;
    TransferAck transfer_ack = 43;
    TransferComplete transfer_complete = 44;

    // Two-Way Notifications
    NotificationEvent notification_event = 50;
    NotificationAction notification_action = 51;
    DndSync dnd_sync = 52;

    // Calls, SMS & Media SMTC
    CallEvent call_event = 60;
    CallCommand call_command = 61;
    SmsSyncRequest sms_sync_req = 62;
    SmsThreadList sms_threads = 63;
    SmsSendRequest sms_send = 64;
    MediaState media_state = 65;
    MediaCommand media_command = 66;

    // Custom PC Dock, Audio Mixer & Power
    DockLayoutSync dock_layout = 70;
    DockTrigger dock_trigger = 71;
    DockContextSwitch dock_context = 72;
    AudioMixerState audio_mixer_state = 73;
    AudioMixerCommand audio_mixer_cmd = 74;
    PowerCommand power_cmd = 75;
    TelemetrySnapshot telemetry = 76;
    FindDeviceCommand find_device = 77;

    // Peripherals & Screen Mirroring (Control + Realtime Channel)
    InputEvent input_event = 80;
    MirrorControl mirror_control = 81;
    MirrorVideoFrame mirror_video = 82;
    CameraControl camera_control = 83;
    CameraVideoFrame camera_video = 84;
    AudioStreamPacket audio_packet = 85;
    AudioStreamControl audio_control = 86;

    // Quick Storage Drawer & Browser Extension
    FileBrowseRequest file_browse_req = 90;
    FileBrowseResponse file_browse_res = 91;
    TabHandoff tab_handoff = 92;
  }
}

message Hello {
  uint32 protocol_version = 1;
  uint32 min_supported_version = 2;
  string device_id = 3;
  string device_name = 4;
  Platform platform = 5;
  uint64 capabilities = 6;
  string pair_secret = 7;          // Set only during initial pairing
  string resume_session_id = 8;    // Set on reconnect / USB<->LAN handoff
  uint64 last_rx_seq = 9;
  TransportKind transport = 10;
  string app_version = 11;
}

message HelloAck {
  bool accepted = 1;
  string reject_reason = 2;
  uint32 negotiated_version = 3;
  string device_id = 4;
  string device_name = 5;
  Platform platform = 6;
  uint64 capabilities = 7;
  string session_id = 8;
  uint64 last_rx_seq = 9;
}

message Ping { uint64 nonce = 1; int64 client_ts_ns = 2; }
message Pong { uint64 nonce = 1; int64 client_ts_ns = 2; int64 server_ts_ns = 3; }
message UnpairRequest { string reason = 1; }
message ErrorMessage { string code = 1; string message = 2; bool recoverable = 3; }

// --- Clipboard & OTP ---
enum ClipboardKind {
  CLIP_TEXT = 0;
  CLIP_HTML = 1;
  CLIP_IMAGE_PNG = 2;
  CLIP_IMAGE_WEBP = 3;
  CLIP_FILE_REF = 4;
}

message ClipboardSync {
  string item_id = 1;
  ClipboardKind kind = 2;
  string text = 3;
  string html = 4;
  bytes binary_data = 5;
  string content_hash = 6;
  string source_device_id = 7;
  bool is_sensitive = 8;
  uint32 auto_expire_sec = 9;
}

message OtpAlert {
  string id = 1;
  string code = 2;
  string sender = 3;
  string preview = 4;
  uint32 auto_expire_sec = 5;
}

// --- Native Gallery ---
enum MediaKind { MEDIA_IMAGE = 0; MEDIA_VIDEO = 1; }

message GalleryAlbum {
  string bucket_id = 1;
  string name = 2;
  uint32 item_count = 3;
  string cover_media_id = 4;
}

message GalleryItem {
  string media_id = 1;
  string filename = 2;
  string mime_type = 3;
  MediaKind kind = 4;
  uint64 size_bytes = 5;
  uint32 width = 6;
  uint32 height = 7;
  uint64 duration_ms = 8;
  int64 date_modified_sec = 9;
  string bucket_id = 10;
  string bucket_name = 11;
}

message GalleryListRequest {
  string bucket_id = 1; // Empty = All
  uint32 offset = 2;
  uint32 limit = 3;
  bool include_albums = 4;
}

message GalleryListResponse {
  repeated GalleryItem items = 1;
  repeated GalleryAlbum albums = 2;
  uint32 total_count = 3;
}

message GalleryThumbRequest { repeated string media_ids = 1; uint32 size_px = 2; }
message GalleryThumbResponse { string media_id = 1; bytes webp_bytes = 2; }

enum GalleryActionKind {
  GALLERY_DELETE = 0;
  GALLERY_FAVORITE = 1;
  GALLERY_UNFAVORITE = 2;
  GALLERY_FETCH_FULL = 3;
}

message GalleryActionRequest {
  string request_id = 1;
  string media_id = 2;
  GalleryActionKind action = 3;
}

message GalleryActionResponse {
  string request_id = 1;
  bool ok = 2;
  string error = 3;
  string transfer_id = 4; // Set for GALLERY_FETCH_FULL
}

message ScreenshotEvent { GalleryItem item = 1; bytes preview_webp = 2; }

// --- File Transfer ---
message TransferOffer {
  string transfer_id = 1;
  string filename = 2;
  string relative_path = 3;
  string mime_type = 4;
  uint64 total_bytes = 5;
  string sha256_hex = 6;
  bool is_drag_stage = 7;
  string media_id = 8; // Optional MediaStore source
}

message TransferAccept { string transfer_id = 1; bool accepted = 2; uint64 resume_offset = 3; string reason = 4; }
message TransferChunk { string transfer_id = 1; uint64 offset = 2; bytes data = 3; }
message TransferAck { string transfer_id = 1; uint64 received_bytes = 2; }
message TransferComplete { string transfer_id = 1; bool ok = 2; string sha256_hex = 3; string error = 4; }

// --- Notifications ---
enum NotificationOp { NOTIF_POSTED = 0; NOTIF_UPDATED = 1; NOTIF_REMOVED = 2; }

message NotificationActionButton {
  string action_key = 1;
  string title = 2;
  bool supports_inline_reply = 3;
}

message NotificationEvent {
  string key = 1;
  NotificationOp op = 2;
  string package_name = 3;
  string app_name = 4;
  string title = 5;
  string text = 6;
  string sub_text = 7;
  string group_key = 8;
  bool is_ongoing = 9;
  bytes app_icon_png = 10;
  bytes large_icon_png = 11;
  repeated NotificationActionButton actions = 12;
}

message NotificationAction {
  string key = 1;
  string action_key = 2; // "__dismiss__" for sync dismiss
  string reply_text = 3;
}

message DndSync { bool enabled = 1; }

// --- Calls, SMS & Media ---
enum CallStatus { CALL_IDLE = 0; CALL_RINGING = 1; CALL_OFFHOOK = 2; }

message CallEvent {
  CallStatus status = 1;
  string phone_number = 2;
  string display_name = 3;
}

enum CallAction { CALL_ACCEPT = 0; CALL_REJECT = 1; CALL_HANGUP = 2; CALL_QUICK_SMS = 3; }
message CallCommand { CallAction action = 1; string quick_sms_text = 2; }

message SmsSyncRequest { uint64 thread_id = 1; uint32 limit = 2; }
message SmsMessageItem {
  uint64 id = 1;
  uint64 thread_id = 2;
  string address = 3;
  string contact_name = 4;
  string body = 5;
  int64 timestamp_ms = 6;
  bool is_outgoing = 7;
  bool is_read = 8;
}
message SmsThreadList { repeated SmsMessageItem messages = 1; }
message SmsSendRequest { string address = 1; string body = 2; uint32 subscription_id = 3; }

message MediaState {
  bool is_playing = 1;
  string title = 2;
  string artist = 3;
  string album = 4;
  string source_app = 5;
  bytes album_art_png = 6;
  uint64 position_ms = 7;
  uint64 duration_ms = 8;
}

enum MediaAction { MEDIA_PLAY_PAUSE = 0; MEDIA_NEXT = 1; MEDIA_PREV = 2; MEDIA_STOP = 3; }
message MediaCommand { MediaAction action = 1; }

// --- PC Dock, Audio Mixer & Power ---
message DockLayoutSync { string json_config = 1; uint64 revision = 2; }
message DockTrigger { string tile_id = 1; string action_kind = 2; string payload_json = 3; }
message DockContextSwitch { string active_process = 1; string matched_page_id = 2; }

message AudioSessionInfo {
  string session_id = 1;
  uint32 pid = 2;
  string app_name = 3;
  float volume = 4; // 0.0 .. 1.0
  bool muted = 5;
}

message AudioEndpointInfo {
  string endpoint_id = 1;
  string name = 2;
  bool is_default = 3;
}

message AudioMixerState {
  float master_volume = 1;
  bool master_muted = 2;
  repeated AudioSessionInfo sessions = 3;
  repeated AudioEndpointInfo outputs = 4;
}

message AudioMixerCommand {
  string target_id = 1; // "__master__" | session_id | endpoint_id
  bool set_default_output = 2;
  optional float volume = 3;
  optional bool muted = 4;
}

enum PowerAction {
  POWER_LOCK = 0;
  POWER_SLEEP = 1;
  POWER_HIBERNATE = 2;
  POWER_RESTART = 3;
  POWER_SHUTDOWN = 4;
  POWER_MONITOR_OFF = 5;
  POWER_WAKE_SCREEN = 6;
  POWER_RUN_WHITELISTED_CMD = 7;
}
message PowerCommand { PowerAction action = 1; string command_id = 2; }

enum RingerMode { RINGER_NORMAL = 0; RINGER_VIBRATE = 1; RINGER_SILENT = 2; }
message TelemetrySnapshot {
  uint32 battery_pct = 1;
  bool is_charging = 2;
  uint32 charge_eta_min = 3;
  int32 wifi_rssi_dbm = 4;
  uint64 storage_free_bytes = 5;
  uint64 storage_total_bytes = 6;
  RingerMode ringer_mode = 7;
  float pc_cpu_pct = 8;
  float pc_ram_pct = 9;
}

message FindDeviceCommand { bool ring_start = 1; optional RingerMode set_ringer = 2; }

// --- Peripherals & Screen Mirroring ---
enum InputKind {
  INPUT_MOUSE_MOVE_REL = 0;
  INPUT_MOUSE_MOVE_ABS = 1;
  INPUT_MOUSE_BUTTON   = 2;
  INPUT_MOUSE_SCROLL   = 3;
  INPUT_KEY_EVENT      = 4;
  INPUT_TEXT_UTF8      = 5;
  INPUT_TOUCH_EVENT    = 6;
  INPUT_GESTURE        = 7;
}

message InputEvent {
  InputKind kind = 1;
  float dx = 2;
  float dy = 3;
  uint32 button_or_key = 4;
  bool pressed = 5;
  string text = 6;
  uint32 pointer_id = 7;
  uint32 screen_w = 8;
  uint32 screen_h = 9;
}

message MirrorControl {
  bool start = 1;
  uint32 max_dimension = 2;
  uint32 max_fps = 3;
  uint32 bitrate_bps = 4;
  string codec = 5; // "h264" | "hevc"
  bool screen_off = 6;
  bool forward_audio = 7;
  bool request_idr = 8;
}

message MirrorVideoFrame {
  uint64 pts_us = 1;
  bool is_keyframe = 2;
  bool is_config = 3; // SPS/PPS
  uint32 width = 4;
  uint32 height = 5;
  bytes nal_data = 6;
}

message CameraControl {
  bool start = 1;
  string lens = 2; // "front" | "rear" | "ultrawide"
  uint32 width = 3;
  uint32 height = 4;
  uint32 fps = 5;
  uint32 bitrate_bps = 6;
  bool torch = 7;
  int32 exposure_comp = 8;
  uint32 rotation_deg = 9;
  bool mirror_horizontal = 10;
}

message CameraVideoFrame {
  uint64 pts_us = 1;
  bool is_keyframe = 2;
  bool is_config = 3;
  uint32 width = 4;
  uint32 height = 5;
  bytes nal_data = 6;
}

enum AudioStreamDirection { AUDIO_PHONE_MIC_TO_PC = 0; AUDIO_PHONE_SYS_TO_PC = 1; AUDIO_PC_SYS_TO_PHONE = 2; }
message AudioStreamControl {
  AudioStreamDirection direction = 1;
  bool start = 2;
  uint32 sample_rate = 3;
  uint32 channels = 4;
  float gain = 5;
  bool mute = 6;
  bool noise_suppress = 7;
}
message AudioStreamPacket {
  AudioStreamDirection direction = 1;
  uint64 seq = 2;
  bytes opus_frame = 3;
}

// --- Storage Drawer & Browser Extension ---
message FileEntry { string name = 1; string path = 2; bool is_dir = 3; uint64 size_bytes = 4; int64 modified_sec = 5; }
message FileBrowseRequest { string path = 1; }
message FileBrowseResponse { string path = 1; repeated FileEntry entries = 2; string error = 3; }
message TabHandoff { string url = 1; string title = 2; bool open_immediately = 3; }
```

---

## 6. Protocol Compatibility Rules

1. Never reuse or renumber existing Protobuf field tags.
2. Any new feature adds a new `CAP_*` bit + optional `Envelope.payload` variant without modifying existing messages.
3. Peers check `(local_caps & remote_caps) & CAP_X != 0` before rendering controls or invoking features.
