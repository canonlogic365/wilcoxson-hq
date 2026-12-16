import { describe, expect, it } from "vitest";
import { HQ_PAUSE_MESSAGE } from "../supabase/functions/_shared/policy";
import { createDemoStore } from "./store/demo";

const now = new Date("2026-12-15T15:00:00Z");

function porch() {
  const store = createDemoStore({ now, animate: false });
  store.enterDemo();
  return store;
}

describe("demo porch", () => {
  it("walks chat, invites, the board, HQ, and retention", async () => {
    const store = porch();
    const me = store.getSnapshot().me;
    expect(me?.role).toBe("owner");
    expect(store.getSnapshot().messages.some((message) => message.body === "REUNION SATURDAY")).toBe(true);

    await store.sendMessage({ roomId: store.getSnapshot().activeRoomId!, body: "Bring the coleslaw", kind: "text" });
    const sent = store.getSnapshot().messages.at(-1);
    expect(sent?.body).toBe("Bring the coleslaw");
    await store.toggleReaction(sent!.id, "❤️");
    expect(store.getSnapshot().reactions.some((reaction) => reaction.messageId === sent!.id)).toBe(true);
    await store.toggleReaction(sent!.id, "❤️");
    expect(store.getSnapshot().reactions.some((reaction) => reaction.messageId === sent!.id && reaction.emoji === "❤️")).toBe(false);

    await expect(store.sendMessage({ roomId: sent!.roomId, body: "x".repeat(81), kind: "shout" })).rejects.toThrow(/80/);
    await store.sendMessage({ roomId: sent!.roomId, body: "DINNER AT SIX", kind: "shout", replyTo: sent!.id });
    expect(store.getSnapshot().burst).toBe(1);

    await store.createRoom("Game night");
    expect(store.getSnapshot().rooms.some((room) => room.name === "Game night")).toBe(true);
    const june = store.getSnapshot().profiles.find((profile) => profile.username === "june")!;
    const dm = await store.openDm(june.id);
    expect(await store.openDm(june.id)).toBe(dm);

    const invite = await store.createInvite();
    await store.redeemInvite(invite.token!, { username: "alex", password: "porchlight", displayName: "Alex" });
    await expect(store.redeemInvite(invite.token!, { username: "alex2", password: "porchlight" })).rejects.toThrow(/already used/);
    await expect(store.redeemInvite("expired-demo", { username: "alex3", password: "porchlight" })).rejects.toThrow(/expired/);

    const owner = store.getSnapshot().profiles.find((profile) => profile.role === "owner")!;
    await expect(store.removeMember(owner.id)).rejects.toThrow(/another adult/);
    await store.removeMember(june.id);
    expect(store.getSnapshot().profiles.find((profile) => profile.id === june.id)?.removedAt).toBeTruthy();

    const task = store.getSnapshot().tasks.find((item) => item.status === "todo")!;
    await store.moveTask(task.id, "done", 0);
    expect(store.getSnapshot().tasks.find((item) => item.id === task.id)?.status).toBe("done");

    await store.sendMessage({ roomId: store.getSnapshot().activeRoomId!, body: "@HQ plan dinner june brings salad", kind: "text" });
    expect(store.getSnapshot().plans.length).toBeGreaterThan(1);
    expect(store.getSnapshot().tasks.some((task) => task.assigneeId === store.getSnapshot().profiles.find((profile) => profile.username === "june")?.id)).toBe(true);
    await store.setHqInRoom(store.getSnapshot().activeRoomId!, false);
    await store.sendMessage({ roomId: store.getSnapshot().activeRoomId!, body: "@HQ hello", kind: "text" });
    expect(store.getSnapshot().messages.at(-1)?.body).toMatch(/not in this room/);
    await store.setHqInRoom(store.getSnapshot().activeRoomId!, true);
    await store.askHq("joke");
    expect(store.getSnapshot().messages.at(-1)?.senderId).not.toBe(me?.id);
    store.previewCap(true);
    await store.askHq("trivia");
    expect(store.getSnapshot().messages.at(-1)?.body).toBe(HQ_PAUSE_MESSAGE);

    const preview = store.retentionPreview();
    expect(preview.messages).toBe(1);
    expect(preview.tasks).toBe(1);
    expect(preview.media).toBe(1);
    expect(store.getSnapshot().messages.some((message) => message.body.includes("last season"))).toBe(false);
  });
});
