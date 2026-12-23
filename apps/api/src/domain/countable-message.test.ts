import { describe, expect, it } from "vitest";
import { isCountableTelegramMessage } from "./countable-message";

const base = {
  update_id: 100,
  message: {
    message_id: 1,
    from: { id: 123, is_bot: false },
    chat: { id: -100123, type: "supergroup" },
    text: "hello"
  }
};

describe("Telegram message counting rules", () => {
  it.each([
    ["plain text", { text: "hello" }],
    ["photo with caption", { photo: [{ file_id: "photo" }], caption: "look" }],
    ["photo without caption", { photo: [{ file_id: "photo" }] }],
    ["video", { video: { file_id: "video" } }],
    ["document", { document: { file_id: "doc" } }],
    ["audio", { audio: { file_id: "audio" } }],
    ["voice", { voice: { file_id: "voice" } }],
    ["video note", { video_note: { file_id: "note" } }],
    ["sticker", { sticker: { file_id: "sticker" } }],
    ["GIF animation", { animation: { file_id: "gif" } }],
    ["poll", { poll: { id: "poll" } }],
    ["contact", { contact: { phone_number: "redacted" } }],
    ["location", { location: { latitude: 1, longitude: 2 } }],
    ["venue", { venue: { title: "place" } }],
    ["dice", { dice: { value: 3 } }],
    ["forwarded user post", { forward_origin: { type: "user" }, text: "forwarded" }]
  ])("counts %s as one user message", (_name, content) => {
    const update = {
      ...base,
      message: { ...base.message, text: undefined, ...content }
    };
    expect(isCountableTelegramMessage(update)).toBe(true);
  });

  it.each([
    ["bot sender", { from: { id: 9, is_bot: true } }],
    ["missing sender", { from: undefined }],\n    ["sender without bot flag", { from: { id: 123 } }],
    ["anonymous admin sender chat", { sender_chat: { id: -100, title: "Group" } }],
    ["inline integration sender", { via_bot: { id: 99, is_bot: true } }],
    ["private chat", { chat: { id: 123, type: "private" } }],
    ["channel post", { chat: { id: -100, type: "channel" } }],
    ["empty message", { text: "   " }],
    ["command text", { text: "/start" }],
    ["command with leading whitespace", { text: "  /help" }],
    ["command caption", { photo: [{ file_id: "p" }], caption: "/command" }],
    ["bot command entity", { text: "hello", entities: [{ type: "bot_command", offset: 0, length: 6 }] }],
    ["new member service event", { new_chat_members: [{ id: 456 }] }],
    ["left member service event", { left_chat_member: { id: 456 } }],
    ["pinned message event", { pinned_message: { message_id: 3 } }],
    ["group title change", { new_chat_title: "New title" }],
    ["topic creation event", { forum_topic_created: { name: "Topic" } }],
    ["video chat event", { video_chat_started: {} }],\n    ["invoice service message", { invoice: { title: "Plus" } }],\n    ["successful payment service message", { successful_payment: { currency: "XTR", total_amount: 1 } }],\n    ["passport data service message", { passport_data: {} }]
  ])("does not count %s", (_name, override) => {
    const update = {
      ...base,
      message: { ...base.message, ...override }
    };
    expect(isCountableTelegramMessage(update)).toBe(false);
  });

  it("ignores edited messages and other update types because only update.message is accepted", () => {
    expect(isCountableTelegramMessage({ update_id: 101, edited_message: base.message } as never)).toBe(false);
    expect(isCountableTelegramMessage({ update_id: 102, channel_post: base.message } as never)).toBe(false);
  });

  it("counts a forwarded post once when Telegram includes the real forwarding user", () => {
    expect(isCountableTelegramMessage({
      ...base,
      message: { ...base.message, forward_origin: { type: "channel" }, text: "quoted post" }
    })).toBe(true);
  });
});
