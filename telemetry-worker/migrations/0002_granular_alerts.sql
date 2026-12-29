-- BridgerDroid v3.5.0: Granular owner alert toggles per feedback category
ALTER TABLE owner_alert_settings ADD COLUMN alert_bug INTEGER NOT NULL DEFAULT 1;
ALTER TABLE owner_alert_settings ADD COLUMN alert_feature INTEGER NOT NULL DEFAULT 1;
ALTER TABLE owner_alert_settings ADD COLUMN alert_question INTEGER NOT NULL DEFAULT 1;
