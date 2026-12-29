import { Env, currentIstHour, isWithinQuietHours, sanitizeHeaderValue } from "./security";

export interface AlertSettings {
  master_enabled: number;
  wa_enabled: number;
  ntfy_enabled: number;
  extra_enabled: number;
  alert_crash: number;
  alert_bug: number;
  alert_feature: number;
  alert_question: number;
  alert_feedback: number;
  alert_chat: number;
  chat_cooldown_min: number;
  quiet_start_ist: number;
  quiet_end_ist: number;
  last_chat_alert_at: number;
}

export type AlertEventKind =
  | "crash"
  | "bug"
  | "feature"
  | "question"
  | "feedback"
  | "chat"
  | "test";

export async function getAlertSettings(db: D1Database): Promise<AlertSettings> {
  const row = await db
    .prepare("SELECT * FROM owner_alert_settings WHERE id = 1")
    .first<Partial<AlertSettings>>();
  const feedbackFallback = row?.alert_feedback ?? 1;
  return {
    master_enabled: row?.master_enabled ?? 1,
    wa_enabled: row?.wa_enabled ?? 1,
    ntfy_enabled: row?.ntfy_enabled ?? 1,
    extra_enabled: row?.extra_enabled ?? 0,
    alert_crash: row?.alert_crash ?? 1,
    alert_bug: row?.alert_bug ?? feedbackFallback,
    alert_feature: row?.alert_feature ?? feedbackFallback,
    alert_question: row?.alert_question ?? feedbackFallback,
    alert_feedback: feedbackFallback,
    alert_chat: row?.alert_chat ?? 0,
    chat_cooldown_min: row?.chat_cooldown_min ?? 10,
    quiet_start_ist: row?.quiet_start_ist ?? 23,
    quiet_end_ist: row?.quiet_end_ist ?? 8,
    last_chat_alert_at: row?.last_chat_alert_at ?? 0,
  };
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
    if (kind === "bug" && !settings.alert_bug) return { sent, skipped: "bug_off", errors };
    if (kind === "feature" && !settings.alert_feature) return { sent, skipped: "feature_off", errors };
    if (kind === "question" && !settings.alert_question) return { sent, skipped: "question_off", errors };
    if (kind === "feedback" && !settings.alert_feedback) return { sent, skipped: "feedback_off", errors };
    if (kind === "chat" && !settings.alert_chat) return { sent, skipped: "chat_off", errors };
    if (kind !== "crash" && isWithinQuietHours(currentIstHour(), settings.quiet_start_ist, settings.quiet_end_ist)) {
      return { sent, skipped: "quiet_hours", errors };
    }
    if (kind === "chat") {
      const cooldownSec = Math.max(0, Number(settings.chat_cooldown_min ?? 0)) * 60;
      const nowSec = Math.floor(Date.now() / 1000);
      if (cooldownSec > 0 && nowSec - settings.last_chat_alert_at < cooldownSec) {
        return { sent, skipped: "chat_cooldown", errors };
      }
      await env.DB.prepare("UPDATE owner_alert_settings SET last_chat_alert_at = ? WHERE id = 1")
        .bind(nowSec)
        .run();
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

  // 2. ntfy.sh Native Android Push (minimalist owner alert)
  if (settings.ntfy_enabled && env.NTFY_TOPIC) {
    tasks.push(
      (async () => {
        const baseUrl = (env.NTFY_URL || "https://ntfy.sh").replace(/\/+$/, "");
        const priority = kind === "crash" ? "urgent" : kind === "chat" ? "low" : "default";
        const tag =
          kind === "crash"
            ? "rotating_light"
            : kind === "bug"
            ? "bug"
            : kind === "feature"
            ? "sparkles"
            : kind === "question"
            ? "question"
            : kind === "chat"
            ? "speech_balloon"
            : "bell";
        const safeTitle = sanitizeHeaderValue(`BridgerBase - ${title}`, 80).replace(/[^\x20-\x7E]/g, " ");
        const ntfyHeaders: Record<string, string> = {
          Title: safeTitle,
          Priority: priority,
          Tags: tag,
          Click: adminUrl,
        };
        if (env.NTFY_TOKEN) {
          ntfyHeaders.Authorization = `Bearer ${env.NTFY_TOKEN}`;
        }
        const r = await fetch(`${baseUrl}/${encodeURIComponent(env.NTFY_TOPIC!)}`, {
          method: "POST",
          signal: AbortSignal.timeout(6000),
          headers: ntfyHeaders,
          body: cleanBody || "Open BridgerBase /admin to view.",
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
