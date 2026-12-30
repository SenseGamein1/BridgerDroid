export interface ConnectionSnapshot {
  connected: boolean;
  peer_device_id: string | null;
  peer_name: string | null;
  peer_platform: string | null;
  transport: string;
  session_id: string | null;
  rtt_ms: number | null;
  negotiated_capabilities: number;
  last_error: string | null;
}

export interface TrustedPeer {
  device_id: string;
  device_name: string;
  platform: string;
  cert_spki_sha256: string;
  paired_at: string;
}

export interface DiscoveredPeer {
  device_id: string;
  device_name: string;
  platform: string;
  ip: string;
  port: number;
  fp: string;
  last_seen_unix: number;
}

export interface AdbDevice {
  serial: string;
  state: string;
  model: string | null;
  reverse_active: boolean;
  is_wireless?: boolean;
}

export interface WirelessAdbService {
  name: string;
  kind: "pairing" | "connect" | string;
  endpoint: string;
}

export interface PeerCapabilitiesDto {
  edition: "standard" | "full" | string;
  accessibility_enabled: boolean;
  notif_listener_enabled: boolean;
  overlay_enabled: boolean;
  read_logs_granted: boolean;
  sms_granted: boolean;
  sdk_int: number;
}

export interface FirewallStatus {
  supported: boolean;
  private_rule_present: boolean;
  details: string;
}

export interface OtpAlertState {
  id: string;
  code: string;
  sender: string;
  preview: string;
  received_unix: number;
  expires_unix: number;
}

export interface ClipboardHistoryItem {
  id: string;
  kind: string;
  text: string;
  image_data_url: string | null;
  content_hash: string;
  source: string;
  pinned: boolean;
  is_sensitive: boolean;
  created_unix: number;
  expires_unix: number | null;
}

export interface AppSettings {
  schema_version?: number;
  listen_port: number;
  theme: string;
  accent_seed: string;
  tray_hibernation: boolean;
  launch_on_startup: boolean;
  auto_usb_tunnel: boolean;
  auto_lan_discovery: boolean;
  clipboard_auto_sync: boolean;
  clipboard_history_retention_sec: number;
  clipboard_sensitive_expiry_sec: number;
  otp_auto_copy: boolean;
  otp_show_pill: boolean;
  connection_alerts_enabled: boolean;
  auto_lock_enabled: boolean;
  auto_lock_delay_sec: number;
  multi_control_enabled: boolean;
  multi_control_edge_handoff: boolean;
  multi_control_edge_side: string;
  mic_noise_suppress: boolean;
  mic_route_target: string;
  pc_audio_relay_enabled: boolean;
  auto_privacy_shield: boolean;
  privacy_shield_apps: string[];
  wallpaper_accent_sync: boolean;
  game_mode_auto: boolean;
  battery_limit_alert_pct: number;
  battery_overheat_alert_c: number;
  watched_folder: string;
  reverse_screenshot_enabled: boolean;
  paste_stack_enabled: boolean;
  magnetic_drop_enabled: boolean;
  onboarding_done: boolean;
  remote_mode_enabled: boolean;
  remote_peer_ip: string;
  auto_update_check: boolean;
  last_pinged_update_ver?: string;
  telemetry_checkin_enabled: boolean;
  last_checkin_day: string;
  first_checkin_done: boolean;
  termux_hooks_enabled: boolean;
  convert_heic_webp: boolean;
  gallery_ask_save_path: boolean;
  wireless_headset_echo_guard: boolean;
  desk_stand_auto_launch: boolean;
  file_auto_accept_trusted: boolean;
  file_open_folder_on_receive: boolean;
  sharedrop_require_approval: boolean;
  clipboard_max_image_mb: number;
  home_cards: Record<string, boolean>;
  home_card_order?: string[];
  device_friendly_names: Record<string, string>;
  modules: Record<string, boolean>;
}

export interface ScratchpadState {
  content: string;
  revision: number;
  updated_unix_ms: number;
  snippets: string[];
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_url: string;
  installer_url: string | null;
  checksums_url: string | null;
  notes: string;
  error: string | null;
}

export interface DashboardSnapshot {
  device_name: string;
  device_id: string;
  platform: string;
  spki_sha256: string;
  listen_port: number;
  port_switched_from: number | null;
  ram_mb: number;
  system_accent_hex: string | null;
  launch_on_startup_active: boolean;
  connection: ConnectionSnapshot;
  trusted_peers: TrustedPeer[];
  discovered_peers: DiscoveredPeer[];
  adb_devices: AdbDevice[];
  adb_attached: boolean;
  peer_capabilities: PeerCapabilitiesDto | null;
  firewall: FirewallStatus;
  latest_otp: OtpAlertState | null;
  download_dir: string;
  host_mac_address: string;
  app_version: string;
  multi_control_active: boolean;
  game_mode_active: boolean;
  auto_lock_countdown_sec: number | null;
  settings: AppSettings;
}

export interface PairingPayloadInfo {
  uri: string;
  qr_svg: string;
  pin: string;
  ips: string[];
  port: number;
  preferred_port: number;
  port_switched_from: number | null;
  fingerprint: string;
  expires_unix: number;
}

export interface LogEntry {
  id: number;
  timestamp: string;
  level: string;
  component: string;
  message: string;
}

// Phase 3: Gallery, Transfer, Storage, ShareDrop
export interface GalleryAlbumDto {
  bucket_id: string;
  name: string;
  item_count: number;
  cover_media_id: string;
}

export interface GalleryItemDto {
  media_id: string;
  filename: string;
  mime_type: string;
  kind: string;
  size_bytes: number;
  width: number;
  height: number;
  duration_ms: number;
  date_modified_sec: number;
  bucket_id: string;
  bucket_name: string;
  thumb_data_url: string | null;
}

export interface ScreenshotBannerDto {
  item: GalleryItemDto;
  preview_data_url: string | null;
  received_unix: number;
}

export interface GallerySnapshotDto {
  items: GalleryItemDto[];
  albums: GalleryAlbumDto[];
  total_count: number;
  cache_size_bytes: number;
  latest_screenshot: ScreenshotBannerDto | null;
  staged_files: Record<string, string>;
  last_action_msg: string | null;
}

export interface TransferItemDto {
  transfer_id: string;
  filename: string;
  direction: string;
  total_bytes: number;
  transferred_bytes: number;
  state: string;
  local_path: string;
  error: string | null;
  speed_kbps: number;
  is_drag_stage: boolean;
  started_unix: number;
}

export interface StorageEntryDto {
  name: string;
  path: string;
  is_dir: boolean;
  size_bytes: number;
  modified_sec: number;
}

export interface StorageBrowseDto {
  path: string;
  entries: StorageEntryDto[];
  error: string;
}

export interface SharedSnippet {
  id: string;
  text: string;
  from: string;
  timestamp: string;
}

export interface SharedFileEntry {
  id: string;
  filename: string;
  size_bytes: number;
}

export interface ShareDropStatus {
  running: boolean;
  url: string | null;
  token: string | null;
  port: number;
  qr_svg: string | null;
  require_approval: boolean;
  received_count: number;
  shared_texts: SharedSnippet[];
  shared_files: SharedFileEntry[];
}

// Phase 4: Notifications, Calls, SMS, Media, Telemetry
export interface NotificationActionDto {
  action_key: string;
  title: string;
  supports_inline_reply: boolean;
}

export interface NotificationRecordDto {
  key: string;
  package_name: string;
  app_name: string;
  title: string;
  text: string;
  sub_text: string;
  group_key: string;
  category: string;
  channel_name: string;
  is_ongoing: boolean;
  is_system: boolean;
  is_silent: boolean;
  is_clearable: boolean;
  is_group_summary: boolean;
  badge_count: number;
  priority: number;
  accent_color_hex: string | null;
  progress_max: number;
  progress_current: number;
  progress_indeterminate: boolean;
  message_lines: string[];
  post_time_ms: number;
  app_icon_data_url: string | null;
  small_icon_data_url: string | null;
  large_icon_data_url: string | null;
  big_picture_data_url: string | null;
  actions: NotificationActionDto[];
  updated_unix: number;
}

export interface NotificationPrefs {
  win_toasts_enabled: boolean;
  mirror_system_notifications: boolean;
  mirror_ongoing_notifications: boolean;
  mirror_silent_notifications: boolean;
  filter_input_method_notifications: boolean;
  show_images_in_toasts: boolean;
  show_big_picture_in_hub: boolean;
  inline_reply_in_toasts: boolean;
  privacy_hide_body_in_toasts: boolean;
  ultra_privacy_mode: boolean;
  privacy_hide_logo: boolean;
  privacy_show_app_name: boolean;
  privacy_show_sender: boolean;
  privacy_show_snippet: boolean;
  privacy_snippet_chars: number;
  toast_privacy_style: string;
  toast_show_source_icon: boolean;
  toast_show_attribution: boolean;
  toast_show_actions: boolean;
  toast_silent: boolean;
  toast_pill_width_px: number;
  toast_pill_timeout_sec: number;
  quiet_hours_enabled: boolean;
  quiet_hours_start_hour: number;
  quiet_hours_end_hour: number;
  dnd_enabled: boolean;
  dnd_sync_to_phone: boolean;
  suppress_popups_fullscreen: boolean;
  suppress_popups_when_focused: boolean;
  suppress_popups_quiet_hours: boolean;
  suppress_popups_screen_share: boolean;
  auto_pause_media_on_call: boolean;
  auto_resume_media_after_call: boolean;
  battery_alerts_enabled: boolean;
  noise_keywords: string[];
  blocked_packages: string[];
  muted_toast_packages: string[];
  priority_packages: string[];
}

export interface CallBannerDto {
  status: string;
  phone_number: string;
  display_name: string;
  updated_unix: number;
}

export interface SmsMessageDto {
  id: number;
  thread_id: number;
  address: string;
  contact_name: string;
  body: string;
  timestamp_ms: number;
  is_outgoing: boolean;
  is_read: boolean;
}

export interface PhoneTelemetryDto {
  battery_pct: number;
  is_charging: boolean;
  charge_eta_min: number;
  wifi_rssi_dbm: number;
  storage_free_bytes: number;
  storage_total_bytes: number;
  ringer_mode: string;
  wallpaper_seed_hex: string;
  battery_temp_c: number;
  updated_unix: number;
}

export interface MediaSnapshot {
  is_playing: boolean;
  title: string;
  artist: string;
  album: string;
  source_app: string;
}

export interface WhisperPillDto {
  id: number;
  app_name: string;
  title: string;
  body: string;
  icon_data_url: string | null;
  width_px: number;
  expires_unix_ms: number;
}

export interface CommsSnapshotDto {
  notifications: NotificationRecordDto[];
  history: NotificationRecordDto[];
  prefs: NotificationPrefs;
  active_call: CallBannerDto | null;
  sms_messages: SmsMessageDto[];
  telemetry: PhoneTelemetryDto | null;
  pc_media: MediaSnapshot;
  whisper_pill: WhisperPillDto | null;
  auto_privacy_app: string | null;
}

// Phase 5: Dock, Audio Mixer, Mirror, Cam
export interface DockTile {
  id: string;
  label: string;
  icon: string;
  color: string;
  action_kind: string;
  payload: string;
  confirm: boolean;
}

export interface DockPage {
  id: string;
  name: string;
  match_process: string | null;
  cols: number;
  tiles: DockTile[];
}

export interface WhitelistedCommand {
  id: string;
  label: string;
  command: string;
  confirm: boolean;
}

export interface DockConfig {
  revision: number;
  context_auto_switch: boolean;
  pages: DockPage[];
  whitelisted_commands: WhitelistedCommand[];
}

export interface DeckPreviewItem {
  page_name: string;
  tile_label: string;
  action_kind: string;
  payload: string;
  risky: boolean;
}

export interface DeckImportPreview {
  path: string;
  raw_json: string;
  page_count: number;
  tile_count: number;
  risky_count: number;
  items: DeckPreviewItem[];
}

export interface AudioSessionDto {
  session_id: string;
  pid: number;
  app_name: string;
  volume: number;
  muted: boolean;
}

export interface AudioEndpointDto {
  endpoint_id: string;
  name: string;
  is_default: boolean;
}

export interface AudioMixerSnapshot {
  master_volume: number;
  master_muted: boolean;
  sessions: AudioSessionDto[];
  outputs: AudioEndpointDto[];
  inputs: AudioEndpointDto[];
}

export interface StreamFrameDto {
  seq: number;
  pts_us: number;
  is_keyframe: boolean;
  is_config: boolean;
  width: number;
  height: number;
  nal_b64: string;
}

export interface MicStatusDto {
  active: boolean;
  sample_rate_hz: number;
  vu_level_pct: number;
  packets_received: number;
  last_packet_unix: number;
  monitor_enabled: boolean;
  noise_suppress: boolean;
  route_target: string;
  virtual_cable_name: string | null;
  virtual_mic_input_name: string | null;
  waveout_devices: string[];
}

export interface AudioRelayStatusDto {
  active: boolean;
  sample_rate_hz: number;
  packets_sent: number;
}

export interface VcamStatusDto {
  dll_built: boolean;
  dll_registered: boolean;
  session_active: boolean;
  active: boolean;
  frames_written: number;
  width: number;
  height: number;
  dll_path: string;
  status_msg: string;
  session_error: string | null;
}

export interface PeripheralsSnapshotDto {
  dock: DockConfig;
  mixer: AudioMixerSnapshot;
  active_foreground_process: string;
  mirroring_active: boolean;
  webcam_active: boolean;
  mic: MicStatusDto;
  audio_relay: AudioRelayStatusDto;
  vcam: VcamStatusDto;
  latest_mirror_config: StreamFrameDto | null;
  latest_mirror_frame: StreamFrameDto | null;
  latest_camera_frame: StreamFrameDto | null;
  pc_cpu_pct: number;
  pc_ram_pct: number;
}

export interface PcScreenStatus {
  running: boolean;
  url: string | null;
  usb_url: string | null;
  port: number;
  qr_svg: string | null;
  max_width: number;
  fps: number;
  quality: number;
  allow_touch_input: boolean;
  active_viewers: number;
  frames_served: number;
}
