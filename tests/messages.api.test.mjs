import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-messages-api-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const axiosMod = reqFromApp("axios");

const makeJwt = (payload) => {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
};

describe("Messages API & Scheduled API (Phase 1)", () => {
  let server;
  let port;
  let originalLoad;
  let prevApiUrl;

  const asyncStoreMap = new Map();
  const secureStoreMap = new Map();
  const recordedRequests = [];
  let routeHandler = null;

  let messagesApiMod;
  let scheduledApiMod;
  let tokenStorageMod;

  before(async () => {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    execFileSync(
      path.join(APP_DIR, "node_modules/.bin/tsc"),
      [
        "--ignoreConfig",
        "--outDir",
        OUT_DIR,
        "--rootDir",
        path.join(APP_DIR, "src"),
        "--module",
        "commonjs",
        "--target",
        "es2022",
        "--moduleResolution",
        "node",
        "--ignoreDeprecations",
        "6.0",
        "--esModuleInterop",
        "--noCheck",
        "--skipLibCheck",
        path.join(APP_DIR, "src/lib/storage/authState.ts"),
        path.join(APP_DIR, "src/lib/storage/tokenStorage.ts"),
        path.join(APP_DIR, "src/lib/storage/appLockStorage.ts"),
        path.join(APP_DIR, "src/lib/api/client.ts"),
        path.join(APP_DIR, "src/lib/api/messages.api.ts"),
        path.join(APP_DIR, "src/lib/api/scheduled.api.ts"),
      ],
      { cwd: APP_DIR },
    );

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const buf = Buffer.concat(chunks);
      const rawText = buf.toString("utf8");
      const contentType = String(req.headers["content-type"] || "");
      let body = undefined;
      if (rawText && contentType.includes("application/json")) {
        body = JSON.parse(rawText);
      }

      recordedRequests.push({
        method: req.method,
        pathname: url.pathname,
        search: url.search,
        query: Object.fromEntries(url.searchParams.entries()),
        headers: req.headers,
        body,
        rawText,
      });

      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };

      if (routeHandler) {
        await routeHandler(req, url, body, rawText, send);
        return;
      }
      send(200, { success: true, data: {} });
    });

    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    prevApiUrl = process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${port}/api/v1`;

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "axios") return axiosMod;
      if (request === "react-native") {
        return {
          Platform: { OS: "ios" },
          AppState: { addEventListener: () => ({ remove() {} }) },
        };
      }
      if (request === "expo-constants") return { default: { expoConfig: {} } };
      if (request === "expo-device") return { isDevice: true };
      if (request === "expo-secure-store") {
        return {
          getItemAsync: async (k) => secureStoreMap.get(k) ?? null,
          setItemAsync: async (k, v) => {
            secureStoreMap.set(k, v);
          },
          deleteItemAsync: async (k) => {
            secureStoreMap.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          default: {
            getItem: async (k) => asyncStoreMap.get(k) ?? null,
            setItem: async (k, v) => {
              asyncStoreMap.set(k, v);
            },
            removeItem: async (k) => {
              asyncStoreMap.delete(k);
            },
          },
        };
      }
      if (request === "expo-crypto") {
        return { getRandomBytes: (n) => new Uint8Array(n) };
      }
      if (request === "expo-application") {
        return { nativeApplicationVersion: "1.0.0" };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    const reqOut = createRequire(path.join(OUT_DIR, "package.json"));
    tokenStorageMod = reqOut("./lib/storage/tokenStorage.js");
    messagesApiMod = reqOut("./lib/api/messages.api.js");
    scheduledApiMod = reqOut("./lib/api/scheduled.api.js");
  });

  beforeEach(async () => {
    recordedRequests.length = 0;
    routeHandler = null;
    asyncStoreMap.clear();
    secureStoreMap.clear();
    messagesApiMod.clearChatUnlockTokens();
    messagesApiMod.configureChatUnlock({
      getUnlockToken: undefined,
      requestUnlock: undefined,
      onChatLocked: undefined,
    });
    const validAccess = makeJwt({
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    await tokenStorageMod.tokenStorage.clear();
    await tokenStorageMod.tokenStorage.setTokens({
      accessToken: validAccess,
      refreshToken: "refresh-token-1",
    });
  });

  after(async () => {
    Module._load = originalLoad;
    if (prevApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = prevApiUrl;
    await new Promise((r) => server.close(r));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  it("calls all conversation core, reactions, pins, threads, polls, disappearing, view-once, archive, report, and location endpoints with exact contracts", async () => {
    routeHandler = async (req, url, body, _rawText, send) => {
      const p = url.pathname;
      if (req.method === "GET" && p === "/api/v1/messages") {
        return send(200, { success: true, data: [{ id: "u2", fullName: "Bob" }] });
      }
      if (req.method === "GET" && p === "/api/v1/messages/u2") {
        return send(200, { success: true, data: [{ id: "m1", text: "hi" }] });
      }
      if (req.method === "PATCH" && p === "/api/v1/messages/seen/u2") {
        return send(200, {
          success: true,
          data: { count: 2, conversationId: "u2", unreadCount: 0 },
        });
      }
      if (req.method === "PATCH" && p === "/api/v1/messages/edit/m1") {
        return send(200, {
          success: true,
          data: { messageId: "m1", text: body.text, isEdited: true },
        });
      }
      if (req.method === "DELETE" && p === "/api/v1/messages/delete-for-me/m1") {
        return send(200, { success: true, data: { messageId: "m1" } });
      }
      if (
        req.method === "DELETE" &&
        p === "/api/v1/messages/delete-for-everyone/m1"
      ) {
        return send(200, { success: true, data: { messageId: "m1" } });
      }
      if (req.method === "POST" && p === "/api/v1/messages/forward/m1") {
        return send(200, { success: true, data: [{ id: "m2" }] });
      }
      if (req.method === "GET" && p === "/api/v1/messages/search/u2") {
        return send(200, {
          success: true,
          data: [{ id: "m1", senderId: "u1", text: "hello", createdAt: "2026-01-01" }],
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/m1/reactions") {
        return send(200, {
          success: true,
          data: { messageId: "m1", action: "added", reactions: [], summary: [], total: 1 },
        });
      }
      if (req.method === "GET" && p === "/api/v1/messages/m1/reactions") {
        return send(200, {
          success: true,
          data: { messageId: "m1", total: 1, summary: [], reactions: [] },
        });
      }
      if (req.method === "PATCH" && p === "/api/v1/messages/react/m1") {
        return send(200, {
          success: true,
          data: { messageId: "m1", reactions: [{ userId: "u1", emoji: "🔥" }] },
        });
      }
      if (req.method === "PATCH" && p === "/api/v1/messages/pin/m1") {
        return send(200, {
          success: true,
          data: { messageId: "m1", isPinned: true, pinnedBy: "u1" },
        });
      }
      if (req.method === "GET" && p === "/api/v1/messages/pinned/u2") {
        return send(200, { success: true, data: [{ id: "m1", isPinned: true }] });
      }
      if (req.method === "GET" && p === "/api/v1/messages/m1/thread") {
        return send(200, {
          success: true,
          data: {
            parentMessage: { id: "m1" },
            replies: [],
            totalReplies: 0,
            page: 1,
            limit: 50,
            totalPages: 0,
          },
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/m1/thread") {
        return send(201, {
          success: true,
          data: {
            id: "r1",
            reply: { id: "r1", text: body.text },
            parentMessage: { id: "m1", threadReplyCount: 1 },
          },
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/polls") {
        return send(201, {
          success: true,
          data: { message: { id: "pm1" }, poll: { question: body.question, options: [] } },
        });
      }
      if (req.method === "GET" && p === "/api/v1/messages/pm1/poll") {
        return send(200, {
          success: true,
          data: { messageId: "pm1", isGroup: false, groupId: null, poll: { question: "Q?" } },
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/pm1/poll/vote") {
        return send(200, {
          success: true,
          data: { messageId: "pm1", isGroup: false, groupId: null, poll: { totalVotes: 1 } },
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/pm1/poll/close") {
        return send(200, {
          success: true,
          data: { messageId: "pm1", isGroup: false, groupId: null, poll: { isClosed: true } },
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/pm1/poll/end") {
        return send(200, {
          success: true,
          data: { messageId: "pm1", isGroup: false, groupId: null, poll: { isClosed: true } },
        });
      }
      if (req.method === "GET" && p === "/api/v1/messages/disappearing/u2") {
        return send(200, { success: true, data: { seconds: 86400 } });
      }
      if (req.method === "PUT" && p === "/api/v1/messages/disappearing/u2") {
        return send(200, { success: true, data: { seconds: body.seconds } });
      }
      if (req.method === "POST" && p === "/api/v1/messages/m1/view-once/open") {
        return send(200, {
          success: true,
          data: { success: true, messageId: "m1", viewOnceExpired: true },
        });
      }
      if (req.method === "PATCH" && p === "/api/v1/messages/archive/u2") {
        return send(200, {
          success: true,
          data: { userId: "u2", archived: body.archived },
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/report/u2") {
        return send(201, {
          success: true,
          data: { report: { id: "rep1", reason: body.reason, status: "pending" } },
        });
      }
      if (req.method === "POST" && p === "/api/v1/messages/location/share") {
        return send(201, {
          success: true,
          data: { share: { _id: "sh1" }, message: { id: "lm1" } },
        });
      }
      if (req.method === "PATCH" && p === "/api/v1/messages/location/stop/sh1") {
        return send(200, { success: true, data: { shareId: "sh1" } });
      }
      if (req.method === "GET" && p === "/api/v1/messages/location/active") {
        return send(200, { success: true, data: { mine: [], forMe: [] } });
      }
      return send(404, { success: false, message: `Unexpected ${req.method} ${p}` });
    };

    const sidebar = await messagesApiMod.getChatSidebar({ search: "bob", limit: 20 });
    assert.equal(sidebar.length, 1);

    const conv = await messagesApiMod.getConversation("u2", { cursor: "c1", limit: 30 });
    assert.equal(conv[0].id, "m1");

    const seen = await messagesApiMod.markSeen("u2");
    assert.equal(seen.count, 2);

    const edited = await messagesApiMod.editMessage("m1", "updated");
    assert.equal(edited.text, "updated");

    const delMe = await messagesApiMod.deleteForMe("m1");
    assert.equal(delMe.messageId, "m1");

    const delAll = await messagesApiMod.deleteForEveryone("m1");
    assert.equal(delAll.messageId, "m1");

    const fwd = await messagesApiMod.forwardMessage("m1", ["u2", "u3"]);
    assert.equal(fwd.length, 1);

    const searched = await messagesApiMod.searchMessages("u2", "hello", { limit: 10 });
    assert.equal(searched[0].text, "hello");

    const react = await messagesApiMod.toggleReaction("m1", "👍");
    assert.equal(react.action, "added");

    const reactDetails = await messagesApiMod.getReactionDetails("m1");
    assert.equal(reactDetails.total, 1);

    const legacyReact = await messagesApiMod.legacyReactMessage("m1", "🔥");
    assert.equal(legacyReact.reactions[0].emoji, "🔥");

    const pinRes = await messagesApiMod.togglePin("m1");
    assert.equal(pinRes.isPinned, true);

    const pinnedList = await messagesApiMod.getPinned("u2");
    assert.equal(pinnedList.length, 1);

    const thread = await messagesApiMod.getThread("m1", { page: 1, limit: 50 });
    assert.equal(thread.parentMessage.id, "m1");

    const reply = await messagesApiMod.sendThreadReply("m1", "reply text");
    assert.equal(reply.reply.text, "reply text");

    const poll = await messagesApiMod.createPoll({
      receiverId: "u2",
      question: "Lunch?",
      options: ["Pizza", "Tacos"],
    });
    assert.equal(poll.poll.question, "Lunch?");

    const pollDetails = await messagesApiMod.getPollDetails("pm1");
    assert.equal(pollDetails.poll.question, "Q?");

    const voted = await messagesApiMod.castVote("pm1", "opt1");
    assert.equal(voted.poll.totalVotes, 1);

    const closed = await messagesApiMod.closePoll("pm1");
    assert.equal(closed.poll.isClosed, true);

    const endedAlias = await messagesApiMod.endPollAlias("pm1");
    assert.equal(endedAlias.poll.isClosed, true);

    const disGet = await messagesApiMod.getDisappearing("u2");
    assert.equal(disGet.seconds, 86400);

    const disSet = await messagesApiMod.setDisappearing("u2", 604800);
    assert.equal(disSet.seconds, 604800);

    const viewOnce = await messagesApiMod.markViewOnceOpened("m1");
    assert.equal(viewOnce.viewOnceExpired, true);

    const archived = await messagesApiMod.setArchive("u2", true);
    assert.equal(archived.archived, true);

    const reported = await messagesApiMod.reportUser("u2", {
      reason: "spam",
      details: "promo link",
      messageId: "m1",
    });
    assert.equal(reported.report.id, "rep1");

    const locStarted = await messagesApiMod.startShare({
      receiverId: "u2",
      mode: "live",
      lat: 23.0225,
      lng: 72.5714,
      durationMin: 15,
    });
    assert.equal(locStarted.share._id, "sh1");

    const locStopped = await messagesApiMod.stopShare("sh1");
    assert.equal(locStopped.shareId, "sh1");

    const locActive = await messagesApiMod.getActiveShares();
    assert.deepEqual(locActive, { mine: [], forMe: [] });

    // Verify query params on search + sidebar + forward body shape
    const searchReq = recordedRequests.find((r) => r.pathname === "/api/v1/messages/search/u2");
    assert.deepEqual(searchReq.query, { q: "hello", limit: "10" });
    const voteReq = recordedRequests.find((r) => r.pathname === "/api/v1/messages/pm1/poll/vote");
    assert.deepEqual(voteReq.body, { optionIds: ["opt1"] });
    const fwdReq = recordedRequests.find((r) => r.pathname === "/api/v1/messages/forward/m1");
    assert.deepEqual(fwdReq.body, { userIds: ["u2", "u3"] });
  });

  it("calls all /messages/schedule* and /scheduled* endpoints with exact contracts", async () => {
    routeHandler = async (req, url, body, _rawText, send) => {
      const p = url.pathname;
      if (req.method === "POST" && p === "/api/v1/messages/schedule/u2") {
        return send(201, { success: true, data: { _id: "sc1", text: body.text } });
      }
      if (req.method === "GET" && p === "/api/v1/messages/scheduled") {
        return send(200, { success: true, data: [{ _id: "sc1", status: "pending" }] });
      }
      if (req.method === "PATCH" && p === "/api/v1/messages/scheduled/sc1") {
        return send(200, { success: true, data: { _id: "sc1", text: body.text } });
      }
      if (req.method === "DELETE" && p === "/api/v1/messages/scheduled/sc1") {
        return send(200, { success: true, data: { id: "sc1" } });
      }
      if (req.method === "POST" && p === "/api/v1/messages/scheduled/sc1/send-now") {
        return send(200, { success: true, data: { _id: "sc1", status: "sent" } });
      }
      if (req.method === "POST" && p === "/api/v1/messages/scheduled/sc1/send") {
        return send(200, { success: true, data: { _id: "sc1", status: "sent" } });
      }
      if (req.method === "GET" && p === "/api/v1/scheduled") {
        return send(200, { success: true, data: [{ _id: "sc2", status: "pending" }] });
      }
      if (req.method === "POST" && p === "/api/v1/scheduled") {
        return send(201, { success: true, data: { _id: "sc2", text: body.text } });
      }
      if (req.method === "PATCH" && p === "/api/v1/scheduled/sc2") {
        return send(200, { success: true, data: { _id: "sc2", text: body.text } });
      }
      if (req.method === "DELETE" && p === "/api/v1/scheduled/sc2") {
        return send(200, { success: true, data: { id: "sc2" } });
      }
      if (req.method === "POST" && p === "/api/v1/scheduled/sc2/send-now") {
        return send(200, { success: true, data: { _id: "sc2", status: "sent" } });
      }
      if (req.method === "POST" && p === "/api/v1/scheduled/sc2/send") {
        return send(200, { success: true, data: { _id: "sc2", status: "sent" } });
      }
      return send(404, { success: false, message: `Unexpected ${req.method} ${p}` });
    };

    const s1 = await messagesApiMod.scheduleMessage("u2", {
      text: "later",
      scheduledFor: "2027-01-01T10:00:00.000Z",
    });
    assert.equal(s1._id, "sc1");
    const listDm = await messagesApiMod.getScheduled({ to: "u2" });
    assert.equal(listDm.length, 1);
    const updDm = await messagesApiMod.updateScheduled("sc1", { text: "edited" });
    assert.equal(updDm.text, "edited");
    const nowDm = await messagesApiMod.sendScheduledNow("sc1");
    assert.equal(nowDm.status, "sent");
    const aliasDm = await messagesApiMod.sendScheduledAlias("sc1");
    assert.equal(aliasDm.status, "sent");
    const cancelDm = await messagesApiMod.cancelScheduled("sc1");
    assert.equal(cancelDm.id, "sc1");

    const rCreate = await scheduledApiMod.createScheduledMessage({
      groupId: "g1",
      messageType: "group",
      text: "group ping",
      scheduledFor: "2027-01-01T12:00:00.000Z",
      timezone: "UTC",
    });
    assert.equal(rCreate._id, "sc2");
    const rList = await scheduledApiMod.listScheduledMessages({
      groupId: "g1",
      type: "group",
    });
    assert.equal(rList[0]._id, "sc2");
    const rUpd = await scheduledApiMod.updateScheduledMessage("sc2", {
      text: "group ping 2",
    });
    assert.equal(rUpd.text, "group ping 2");
    const rNow = await scheduledApiMod.sendScheduledMessageNow("sc2");
    assert.equal(rNow.status, "sent");
    const rAlias = await scheduledApiMod.sendScheduledMessageAlias("sc2");
    assert.equal(rAlias.status, "sent");
    const rCancel = await scheduledApiMod.cancelScheduledMessage("sc2");
    assert.equal(rCancel.id, "sc2");

    const reqListRoot = recordedRequests.find((r) => r.pathname === "/api/v1/scheduled" && r.method === "GET");
    assert.deepEqual(reqListRoot.query, { groupId: "g1", type: "group" });
  });

  it("uploads multipart FormData via field 'image' and fires upload progress callbacks", async () => {
    routeHandler = async (req, url, _body, rawText, send) => {
      assert.equal(req.method, "POST");
      assert.equal(url.pathname, "/api/v1/messages/send/u2");
      assert.match(String(req.headers["content-type"]), /multipart\/form-data/i);
      assert.match(rawText, /name="image"/);
      assert.match(rawText, /name="text"/);
      assert.match(rawText, /hello attachment/);
      assert.match(rawText, /name="clientId"/);
      assert.match(rawText, /cid-123/);
      assert.match(rawText, /name="isViewOnce"/);
      return send(201, {
        success: true,
        data: { id: "m99", text: "hello attachment", clientId: "cid-123" },
      });
    };

    const progressEvents = [];
    const percentages = [];
    const blob = new Blob(["fake-image-bytes"], { type: "image/png" });

    const saved = await messagesApiMod.sendMessage(
      "u2",
      {
        text: "hello attachment",
        clientId: "cid-123",
        attachment: blob,
        isViewOnce: true,
        replyTo: "m0",
      },
      {
        onUploadProgress: (evt) => progressEvents.push(evt),
        onProgress: (pct) => percentages.push(pct),
      },
    );

    assert.equal(saved.id, "m99");
    assert.ok(progressEvents.length >= 1);
    assert.equal(percentages.at(-1), 100);
  });

  it("attaches X-Chat-Unlock-Token when present and unlocks + retries ONCE on 423 CHAT_LOCKED", async () => {
    let unlockCalls = 0;
    let lockedHookCalls = 0;
    let getAttempt = 0;

    routeHandler = async (req, url, _body, _rawText, send) => {
      if (url.pathname === "/api/v1/messages/uLocked") {
        getAttempt += 1;
        const tok = req.headers["x-chat-unlock-token"];
        if (tok !== "tok-valid-1") {
          return send(423, {
            success: false,
            code: "CHAT_LOCKED",
            message: "Conversation is locked.",
          });
        }
        return send(200, { success: true, data: [{ id: "mUnlocked" }] });
      }
      return send(404, { success: false, message: "not found" });
    };

    messagesApiMod.configureChatUnlock({
      onChatLocked: () => {
        lockedHookCalls += 1;
      },
      requestUnlock: async (chatId) => {
        unlockCalls += 1;
        assert.equal(chatId, "uLocked");
        return "tok-valid-1";
      },
    });

    const msgs = await messagesApiMod.getConversation("uLocked");
    assert.equal(msgs[0].id, "mUnlocked");
    assert.equal(getAttempt, 2);
    assert.equal(unlockCalls, 1);
    assert.equal(lockedHookCalls, 1);

    // Subsequent call reuses cached token with no second unlock prompt
    const msgs2 = await messagesApiMod.getConversation("uLocked");
    assert.equal(msgs2[0].id, "mUnlocked");
    assert.equal(unlockCalls, 1);
    assert.equal(
      recordedRequests[2].headers["x-chat-unlock-token"],
      "tok-valid-1",
    );

    // If retry also returns 423, must NOT infinite-loop
    messagesApiMod.clearChatUnlockTokens();
    let failAttempts = 0;
    let secondUnlockCalls = 0;
    routeHandler = async (_req, _url, _body, _rawText, send) => {
      failAttempts += 1;
      return send(423, {
        success: false,
        code: "CHAT_LOCKED",
        message: "Still locked.",
      });
    };
    messagesApiMod.configureChatUnlock({
      requestUnlock: async () => {
        secondUnlockCalls += 1;
        return "tok-wrong";
      },
    });

    await assert.rejects(
      () => messagesApiMod.getPinned("uLocked"),
      (err) => {
        assert.equal(err instanceof messagesApiMod.MessagesApiError, true);
        assert.equal(err.code, "CHAT_LOCKED");
        assert.equal(err.status, 423);
        return true;
      },
    );
    assert.equal(failAttempts, 2);
    assert.equal(secondUnlockCalls, 1);
  });

  it("validates distinct IDs and normalizes backend error statuses to { code, message, status }", async () => {
    await assert.rejects(
      () => messagesApiMod.getConversation("   "),
      (e) => e.code === "INVALID_USER_ID" && e.status === 400,
    );
    await assert.rejects(
      () => messagesApiMod.editMessage("", "hi"),
      (e) => e.code === "INVALID_MESSAGE_ID" && e.status === 400,
    );
    await assert.rejects(
      () => messagesApiMod.cancelScheduled(" "),
      (e) => e.code === "INVALID_SCHEDULE_ID" && e.status === 400,
    );
    await assert.rejects(
      () => messagesApiMod.stopShare(""),
      (e) => e.code === "INVALID_SHARE_ID" && e.status === 400,
    );
    assert.equal(recordedRequests.length, 0);

    const cases = [
      {
        status: 403,
        body: { code: "CONTACT_NOT_ACCEPTED", message: "You must become contacts before sending messages." },
        expectedCode: "CONTACT_NOT_ACCEPTED",
        fn: () => messagesApiMod.getConversation("u2"),
      },
      {
        status: 400,
        body: { message: "Edit time is over." },
        expectedCode: "EDIT_WINDOW_EXPIRED",
        fn: () => messagesApiMod.editMessage("m1", "x"),
      },
      {
        status: 400,
        body: { message: "You can pin up to 3 messages." },
        expectedCode: "MAX_PINS_REACHED",
        fn: () => messagesApiMod.togglePin("m1"),
      },
      {
        status: 409,
        body: { message: "You already reported this user in the last 24 hours." },
        expectedCode: "ALREADY_REPORTED",
        fn: () => messagesApiMod.reportUser("u2", { reason: "spam" }),
      },
      {
        status: 413,
        body: { message: "File too large" },
        expectedCode: "PAYLOAD_TOO_LARGE",
        fn: () => messagesApiMod.sendMessage("u2", { text: "x" }),
      },
      {
        status: 429,
        body: { message: "Slow down" },
        expectedCode: "RATE_LIMITED",
        fn: () => messagesApiMod.forwardMessage("m1", ["u2"]),
      },
      {
        status: 404,
        body: { message: "Scheduled message not found." },
        expectedCode: "SCHEDULE_NOT_FOUND",
        fn: () => scheduledApiMod.cancelScheduledMessage("sc404"),
      },
    ];

    for (const c of cases) {
      routeHandler = async (_req, _url, _body, _raw, send) =>
        send(c.status, { success: false, ...c.body });

      await assert.rejects(c.fn, (err) => {
        const json = err.toJSON();
        assert.equal(json.code, c.expectedCode);
        assert.equal(json.status, c.status);
        assert.ok(typeof json.message === "string" && json.message.length > 0);
        return true;
      });
    }
  });

  it("calls POST /ai/translate with text and targetLanguage and unwraps translation", async () => {
    routeHandler = async (req, url, body, _rawText, send) => {
      if (req.method === "POST" && url.pathname === "/api/v1/ai/translate") {
        return send(200, {
          success: true,
          data: {
            original: body.text,
            translated: "Hello my friend",
            targetLanguage: body.targetLanguage,
          },
        });
      }
      return send(404, { success: false, message: "Unhandled route" });
    };

    const res = await messagesApiMod.translateMessage({
      text: "Hola mi amigo",
      targetLanguage: "en",
    });
    assert.equal(res.original, "Hola mi amigo");
    assert.equal(res.translated, "Hello my friend");
    assert.equal(res.targetLanguage, "en");
    assert.equal(recordedRequests[0].method, "POST");
    assert.equal(recordedRequests[0].pathname, "/api/v1/ai/translate");
    assert.deepEqual(recordedRequests[0].body, {
      text: "Hola mi amigo",
      targetLanguage: "en",
    });
  });
});
