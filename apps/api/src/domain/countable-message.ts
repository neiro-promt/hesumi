export interface TelegramUserMessage {
  from?: { id?: unknown; is_bot?: unknown } | null;
  sender_chat?: unknown;
  via_bot?: unknown;
  chat?: { id?: unknown; type?: unknown } | null;
  text?: unknown;
  caption?: unknown;
  entities?: Array<{ type?: unknown }>;
  caption_entities?: Array<{ type?: unknown }>;
  [field: string]: unknown;
}

export interface TelegramUpdateLike {
  update_id?: unknown;
  message?: TelegramUserMessage;
  [field: string]: unknown;
}

const SERVICE_MESSAGE_FIELDS = [
  "new_chat_members", "left_chat_member", "new_chat_title", "new_chat_photo",
  "delete_chat_photo", "group_chat_created", "supergroup_chat_created",
  "channel_chat_created", "message_auto_delete_timer_changed", "migrate_to_chat_id",
  "migrate_from_chat_id", "pinned_message", "forum_topic_created",
  "forum_topic_edited", "forum_topic_closed", "forum_topic_reopened",
  "general_forum_topic_hidden", "general_forum_topic_unhidden",
  "video_chat_scheduled", "video_chat_started", "video_chat_ended",
  "video_chat_participants_invited", "web_app_data", "write_access_allowed",
  "users_shared", "chat_shared", "giveaway_created", "giveaway",
  "giveaway_winners", "giveaway_completed", "boost_added", "paid_message",
  "suggested_post_info", "suggested_post_approved", "suggested_post_declined",
  "suggested_post_paid", "suggested_post_refunded", "invoice", "successful_payment", "passport_data"
] as const;

const USER_CONTENT_FIELDS = [
  "text", "photo", "video", "document", "audio", "voice", "video_note",
  "sticker", "animation", "poll", "contact", "location", "venue", "dice",
  "game", "paid_media", "story"
] as const;

function hasPayload(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null && value !== false;
}

function hasBotCommand(entities: unknown): boolean {
  return Array.isArray(entities) && entities.some(
    (entity) => typeof entity === "object" && entity !== null
      && (entity as { type?: unknown }).type === "bot_command"
  );
}

/**
 * HESUMI counts only a real user's ordinary group message update.
 * It intentionally does not inspect or persist message content.
 */
export function isCountableTelegramMessage(update: TelegramUpdateLike): boolean {
  const message = update.message;
  if (!message || typeof message !== "object") return false;

  const sender = message.from;
  const chat = message.chat;
  if (!sender || typeof sender !== "object" || sender.is_bot !== false) return false;
  if (!Number.isSafeInteger(sender.id) || !sender.id) return false;
  if (message.sender_chat !== undefined && message.sender_chat !== null) return false;
  if (message.via_bot !== undefined && message.via_bot !== null) return false;
  if (!chat || (chat.type !== "group" && chat.type !== "supergroup")) return false;

  if (SERVICE_MESSAGE_FIELDS.some((field) => hasPayload(message[field]))) return false;

  const text = typeof message.text === "string" ? message.text : "";
  const caption = typeof message.caption === "string" ? message.caption : "";
  if (text.trimStart().startsWith("/") || caption.trimStart().startsWith("/")) return false;
  if (hasBotCommand(message.entities) || hasBotCommand(message.caption_entities)) return false;

  return USER_CONTENT_FIELDS.some((field) => hasPayload(message[field]));
}
