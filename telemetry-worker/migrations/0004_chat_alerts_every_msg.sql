-- BridgerDroid v3.8.0: Deliver every website chat message & feedback alert immediately (no 10m cooldown, no silent overnight drop)
UPDATE owner_alert_settings
SET alert_chat = 1,
    chat_cooldown_min = 0,
    quiet_start_ist = 0,
    quiet_end_ist = 0
WHERE id = 1;
