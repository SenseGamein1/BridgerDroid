import { Env, currentIstHour, isWithinQuietHours, sanitizeHeaderValue } from "./security";

export interface AlertSettings {
  master_enabled: number;
  wa_enabled: number;
  ntfy_enabled: number;
  extra_enabled: number;
  alert_crash: number;
  alert_feedback: number;
  alert_chat: number;
  chat_cooldown_min: number;
  quiet_start_ist: number;
  quiet_end_ist: number;
  last_chat_alert_at: number;
}

export type AlertEventKind = "crash" | "feedback" | "chat" | "test";

export async function getAlertSettings(db: D1Database): Promise<AlertSettings> {
  const row = await db
    .prepare("SELECT * FROM owner_alert_settings WHERE id = 1")
    .first<AlertSettings>();
  return (
    row ?? {
      master_enabled: 1,
      wa_enabled: 1,
      ntfy_enabled: 1,
      extra_enabled: 0,
      alert_crash: 1,
      alert_feedback: 1,
      alert_chat: 0,
      chat_cooldown_min: 10,
      quiet_start_ist: 23,
      quiet_end_ist: 8,
      last_chat_alert_at: 0,
    }
  );
}

/**
 * Self-healing multi-channel alert dispatcher.
 * Uses Promise.allSettled so one provider failing NEVER blocks saving data or other providers.
 */
export async function dispatchOwnerAlert(
  env: Env,
  origin: string,
  kind: AlertEventKind,
  title: string,
  body: string
): Promise<{ sent: string[]; skipped?: string; errors: string[] }> {
  const settings = await getAlertSettings(env.DB);
  const sent: string[] = [];
  const errors: string[] = [];

  if (kind !== "test") {
    if (!settings.master_enabled) return { sent, skipped: "master_off", errors };
    if (kind === "crash" && !settings.alert_crash) return { sent, skipped: "crash_off", errors };
    if (kind === "feedback" && !settings.alert_feedback) return { sent, skipped: "feedback_off", errors };
    if (kind === "chat") {
      if (!settings.alert_chat) return { sent, skipped: "chat_off", errors };
      const nowSec = Math.floor(Date.now() / 1000);
      if (nowSec - settings.last_chat_alert_at < Math.max(1, settings.chat_cooldown_min) * 60) {
        return { sent, skipped: "chat_cooldown", errors };
      }
      await env.DB.prepare("UPDATE owner_alert_settings SET last_chat_alert_at = ? WHERE id = 1")
        .bind(nowSec)
        .run();
    }
    if (kind !== "crash" && isWithinQuietHours(currentIstHour(), settings.quiet_start_ist, settings.quiet_end_ist)) {
      return { sent, skipped: "quiet_hours", errors };
    }
  }

  const adminUrl = `${origin}/admin`;
  const cleanBody = body.slice(0, 380);
  const tasks: Array<Promise<void>> = [];

  // 1. WhatsApp via CallMeBot Free API
  if (settings.wa_enabled && env.WA_PHONE && env.CALLMEBOT_KEY) {
    tasks.push(
      (async () => {
        const text = `*BridgerBase · ${sanitizeHeaderValue(title, 80)}*\n${cleanBody}\n${adminUrl}`;
        const url =
          `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(env.WA_PHONE!)}` +
          `&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(env.CALLMEBOT_KEY!)}`;
        const r = await fetch(url, { method: "GET", signal: AbortSignal.timeout(6000) });
        if (r.ok) sent.push("whatsapp");
        else errors.push(`whatsapp HTTP ${r.status}`);
      })()
    );
  }

  // 2. ntfy.sh Native Android Push (ultra-reliable free backup/primary)
  if (settings.ntfy_enabled && env.NTFY_TOPIC) {
    tasks.push(
      (async () => {
        const priority = kind === "crash" ? "urgent" : kind === "chat" ? "low" : "default";
        const tags = kind === "crash" ? "rotating_light,bug" : kind === "test" ? "white_check_mark" : "speech_balloon";
        const r = await fetch(`https://ntfy.sh/${encodeURIComponent(env.NTFY_TOPIC!)}`, {
          method: "POST",
          signal: AbortSignal.timeout(6000),
          headers: {
            Title: sanitizeHeaderValue(`BridgerBase: ${title}`, 100),
            Priority: priority,
            Tags: tags,
            Click: adminUrl,
          },
          body: cleanBody,
        });
        if (r.ok) sent.push("ntfy");
        else errors.push(`ntfy HTTP ${r.status}`);
      })()
    );
  }

  // 3. Optional Telegram / Discord Webhook
  if (settings.extra_enabled) {
    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
      tasks.push(
        (async () => {
          const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: "POST",
            signal: AbortSignal.timeout(6000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: env.TELEGRAM_CHAT_ID,
              text: `BridgerBase · ${sanitizeHeaderValue(title, 80)}\n${cleanBody}\n${adminUrl}`,
              disable_web_page_preview: true,
            }),
          });
          if (r.ok) sent.push("telegram");
          else errors.push(`telegram HTTP ${r.status}`);
        })()
      );
    }
    if (env.DISCORD_WEBHOOK_URL) {
      tasks.push(
        (async () => {
          const r = await fetch(env.DISCORD_WEBHOOK_URL!, {
            method: "POST",
            signal: AbortSignal.timeout(6000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              content: `**BridgerBase · ${sanitizeHeaderValue(title, 80)}**\n${cleanBody}\n${adminUrl}`,
            }),
          });
          if (r.ok) sent.push("discord");
          else errors.push(`discord HTTP ${r.status}`);
        })()
      );
    }
  }

  const settled = await Promise.allSettled(tasks);
  for (const s of settled) {
    if (s.status === "rejected") {
      // Never echo provider URLs, topics, or tokens in error strings
      errors.push("provider_timeout_or_network_error");
    }
  }
  return { sent, errors };
}
