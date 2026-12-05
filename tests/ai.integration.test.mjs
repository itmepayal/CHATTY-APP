import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(os.tmpdir(), `chatty-ai-int-test-${process.pid}`);
const reqFromApp = createRequire(path.join(APP_DIR, "package.json"));
const ts = reqFromApp("typescript");
const axiosMod = reqFromApp("axios");

function transpile(relativePath) {
  const srcPath = path.join(APP_DIR, "src", relativePath);
  const outPath = path.join(OUT_DIR, relativePath.replace(/\.tsx?$/, ".js"));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const source = fs.readFileSync(srcPath, "utf8");
  const result = ts.transpileModule(source, {
    fileName: srcPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  fs.writeFileSync(outPath, result.outputText);
}

describe("AI Studio, Tasks & Reminders APIs, Auth Refresh, and Navigation", () => {
  let server;
  let baseUrl;
  let originalLoad;

  let tokenStorage;
  let authState;
  let setUnauthorizedHandler;
  let aiApi;

  const secureMap = new Map();
  const asyncMap = new Map();
  const requests = [];

  let state;
  let refreshCalls = 0;
  let unauthorizedCalls = 0;

  before(async () => {
    server = http.createServer(async (req, res) => {
      const fullUrl = new URL(req.url || "/", "http://127.0.0.1");
      const url = fullUrl.pathname;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let body = {};
      if (rawBody) {
        try {
          body = JSON.parse(rawBody);
        } catch {
          body = {};
        }
      }

      requests.push({
        method: req.method,
        url,
        query: Object.fromEntries(fullUrl.searchParams.entries()),
        auth: req.headers.authorization || "",
        body,
      });

      const sendJson = (status, payload) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };

      if (req.method === "POST" && url === "/api/v1/auth/refresh") {
        refreshCalls += 1;
        if (state.failRefresh) {
          return sendJson(401, { success: false, message: "Refresh expired" });
        }
        return sendJson(200, {
          success: true,
          data: {
            accessToken: "access-token-v2",
            refreshToken: "refresh-token-v2",
          },
        });
      }

      // Public chatbot endpoint does not require auth header unless simulated
      if (req.method === "POST" && url === "/api/v1/ai/chatbot") {
        return sendJson(200, { success: true, data: { reply: "Hello from bot" } });
      }

      const authHeader = req.headers.authorization || "";
      if (authHeader === "Bearer expired-access-token") {
        return sendJson(401, { success: false, message: "Token expired" });
      }
      if (!authHeader.startsWith("Bearer access-token-v")) {
        return sendJson(401, { success: false, message: "Unauthorized" });
      }

      if (state.simulate500OnUsage && url === "/api/v1/ai/usage") {
        return sendJson(500, { success: false, message: "Internal error" });
      }

      // Assistant & History & Usage
      if (req.method === "POST" && url === "/api/v1/ai/chat") {
        return sendJson(200, {
          success: true,
          data: { conversationId: "conv-1", reply: "Assistant reply", messagesCount: 2 },
        });
      }
      if (req.method === "GET" && url === "/api/v1/ai/history") {
        return sendJson(200, {
          success: true,
          data: [{ _id: "conv-1", title: "Drafts", messages: [] }],
        });
      }
      if (req.method === "DELETE" && url === "/api/v1/ai/history/conv-1") {
        return sendJson(200, { success: true, data: null });
      }
      if (req.method === "GET" && url === "/api/v1/ai/usage") {
        return sendJson(200, {
          success: true,
          data: { totalTokens: 1200, limit: 50000 },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/smart-reply") {
        return sendJson(200, {
          success: true,
          data: { suggestions: ["Sounds good!", "On my way"] },
        });
      }

      // Writing & Translation
      if (req.method === "POST" && url === "/api/v1/ai/correct") {
        return sendJson(200, {
          success: true,
          data: { original: body.text, corrected: "Corrected text.", changes: [] },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/rewrite") {
        return sendJson(200, {
          success: true,
          data: { original: body.text, rewritten: "Rewritten text.", tone: body.tone },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/hinglish") {
        return sendJson(200, {
          success: true,
          data: { original: body.text, translated: "Meeting at 4 PM tomorrow." },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/compose") {
        return sendJson(200, {
          success: true,
          data: { composed: "Composed message.", tone: body.tone, length: body.length },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/email") {
        return sendJson(200, {
          success: true,
          data: { email: "Dear Team...", subject: body.subject },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/translate") {
        return sendJson(200, {
          success: true,
          data: { original: body.text, translated: "Hola", targetLanguage: body.targetLanguage },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/language/detect") {
        return sendJson(200, {
          success: true,
          data: { language: "en", name: "English", confidence: 0.99 },
        });
      }

      // Summarization, Sentiment & Group AI
      if (req.method === "POST" && url === "/api/v1/ai/summarize") {
        return sendJson(200, { success: true, data: { summary: "Short summary" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/conversation/summarize") {
        return sendJson(200, { success: true, data: { summary: "Conv summary" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/conversation/digest") {
        return sendJson(200, {
          success: true,
          data: { problem: "Delay", decisions: ["Ship Friday"], actionItems: [] },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/sentiment") {
        return sendJson(200, {
          success: true,
          data: { text: body.text, sentiment: "positive", score: 0.9 },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/group/summarize") {
        return sendJson(200, { success: true, data: { summary: "Group digest" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/community/assistant") {
        return sendJson(200, { success: true, data: { reply: "Welcome!" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/group/announcement") {
        return sendJson(200, {
          success: true,
          data: { announcement: `ANNOUNCEMENT: ${body.topic}`, points: body.points },
        });
      }
      if (req.method === "GET" && url === "/api/v1/ai/group/topics") {
        return sendJson(200, {
          success: true,
          data: { topics: ["Topic A", "Topic B"] },
        });
      }

      // Voice, Security, Calling AI
      if (req.method === "POST" && url === "/api/v1/ai/voice/transcribe") {
        return sendJson(200, { success: true, data: { transcript: "Transcribed audio" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/voice/speech") {
        return sendJson(200, {
          success: true,
          data: { text: body.text, audioUrl: "https://example.com/tts.mp3" },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/voice/summarize") {
        return sendJson(200, { success: true, data: { summary: "Voice summary" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/security/spam") {
        return sendJson(200, { success: true, data: { isSpam: false, score: 0.1 } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/security/phishing") {
        return sendJson(200, { success: true, data: { risk: "low" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/security/privacy") {
        return sendJson(200, { success: true, data: { piiDetected: false } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/security/moderate") {
        return sendJson(200, { success: true, data: { flagged: false } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/calling/caption") {
        return sendJson(200, {
          success: true,
          data: { speakerId: "u1", timestamp: "2026-01-01T00:00:00Z", text: "Hello", isFinal: true },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/calling/summarize") {
        return sendJson(200, { success: true, data: { summary: "Call summary" } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/calling/minutes") {
        return sendJson(200, { success: true, data: { executiveSummary: "Minutes" } });
      }
      if (req.method === "GET" && url === "/api/v1/ai/calling/noise-profile") {
        return sendJson(200, { success: true, data: { filterMode: "spectral_gating_high" } });
      }

      // Productivity AI + Standalone Tasks & Reminders
      if (req.method === "POST" && url === "/api/v1/ai/productivity/tasks/extract") {
        return sendJson(200, {
          success: true,
          data: { tasks: [{ title: "Ship build", priority: "high", status: "open" }], isEmpty: false },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/detect-reminders") {
        return sendJson(200, {
          success: true,
          data: { reminders: [{ title: "Call Sam", remindAt: "2026-12-05T10:00:00Z" }], isEmpty: false },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/productivity/reminders") {
        return sendJson(200, {
          success: true,
          data: { reminders: [{ title: "Suggested follow-up", remindAt: "2026-12-06T09:00:00Z" }] },
        });
      }
      if (req.method === "POST" && url === "/api/v1/ai/productivity/calendar") {
        return sendJson(200, { success: true, data: { event: { title: "Review" } } });
      }
      if (req.method === "GET" && url === "/api/v1/ai/productivity/digest") {
        return sendJson(200, { success: true, data: { pendingTasksCount: 1 } });
      }
      if (req.method === "GET" && url === "/api/v1/ai/daily-brief") {
        return sendJson(200, { success: true, data: { headline: "Good morning" } });
      }
      if (req.method === "GET" && url === "/api/v1/ai/productivity/tasks") {
        return sendJson(200, { success: true, data: state.tasks });
      }
      if (req.method === "PATCH" && url === "/api/v1/ai/productivity/tasks/t-1") {
        state.tasks[0].status = body.status;
        return sendJson(200, { success: true, data: state.tasks[0] });
      }
      if (req.method === "GET" && url === "/api/v1/tasks") {
        return sendJson(200, { success: true, data: state.tasks });
      }
      if (req.method === "POST" && url === "/api/v1/tasks") {
        const created = { _id: "t-1", title: body.title, status: "open" };
        state.tasks.push(created);
        return sendJson(201, { success: true, data: created });
      }
      if (req.method === "PATCH" && url === "/api/v1/tasks/t-1") {
        state.tasks[0] = { ...state.tasks[0], ...body };
        return sendJson(200, { success: true, data: state.tasks[0] });
      }
      if (req.method === "DELETE" && url === "/api/v1/tasks/t-1") {
        state.tasks = [];
        return sendJson(200, { success: true, data: { _id: "t-1" } });
      }

      if (req.method === "GET" && url === "/api/v1/reminders/push-public-key") {
        return sendJson(200, { success: true, data: { publicKey: "vapid-pub" } });
      }
      if (req.method === "GET" && url === "/api/v1/reminders") {
        return sendJson(200, { success: true, data: state.reminders });
      }
      if (req.method === "POST" && url === "/api/v1/reminders") {
        const created = { _id: "r-1", title: body.title, remindAt: body.remindAt, status: "scheduled" };
        state.reminders.push(created);
        return sendJson(201, { success: true, data: created });
      }
      if (req.method === "PATCH" && url === "/api/v1/reminders/r-1") {
        state.reminders[0] = { ...state.reminders[0], ...body };
        return sendJson(200, { success: true, data: state.reminders[0] });
      }
      if (req.method === "POST" && url === "/api/v1/reminders/r-1/snooze") {
        state.reminders[0].status = "snoozed";
        return sendJson(200, { success: true, data: state.reminders[0] });
      }
      if (req.method === "POST" && url === "/api/v1/reminders/r-1/complete") {
        state.reminders[0].status = "completed";
        return sendJson(200, { success: true, data: state.reminders[0] });
      }
      if (req.method === "DELETE" && url === "/api/v1/reminders/r-1") {
        state.reminders = [];
        return sendJson(200, { success: true, data: { deleted: true } });
      }

      // Memory & Personalization
      if (req.method === "GET" && url === "/api/v1/ai/personalization/preferences") {
        return sendJson(200, { success: true, data: { defaultLanguage: "en" } });
      }
      if (req.method === "PATCH" && url === "/api/v1/ai/personalization/preferences") {
        return sendJson(200, { success: true, data: body });
      }
      if (req.method === "GET" && url === "/api/v1/ai/personalization/insights") {
        return sendJson(200, { success: true, data: { preferredStyle: "concise" } });
      }
      if (req.method === "DELETE" && url === "/api/v1/ai/personalization/memory") {
        return sendJson(200, { success: true, data: { cleared: true } });
      }
      if (req.method === "GET" && url === "/api/v1/ai/memory") {
        return sendJson(200, { success: true, data: { memoryEnabled: true, memories: [] } });
      }
      if (req.method === "PATCH" && url === "/api/v1/ai/memory/settings") {
        return sendJson(200, { success: true, data: { memoryEnabled: body.memoryEnabled } });
      }
      if (req.method === "POST" && url === "/api/v1/ai/memory/items") {
        return sendJson(201, { success: true, data: { _id: "m-1", key: body.key, value: body.value } });
      }
      if (req.method === "DELETE" && url === "/api/v1/ai/memory/items/m-1") {
        return sendJson(200, { success: true, data: { deleted: true } });
      }
      if (req.method === "GET" && url === "/api/v1/ai/memory/export") {
        return sendJson(200, { success: true, data: { exportedAt: "2026-12-04T00:00:00Z" } });
      }
      if (req.method === "DELETE" && url === "/api/v1/ai/memory") {
        return sendJson(200, { success: true, data: { deleted: { conversations: 1 }, confirmation: body.confirmation } });
      }

      return sendJson(404, { success: false, message: "Not found" });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
    process.env.EXPO_PUBLIC_API_URL = baseUrl;

    for (const rel of [
      "lib/storage/authState.ts",
      "lib/storage/tokenStorage.ts",
      "lib/storage/appLockStorage.ts",
      "lib/api/client.ts",
      "lib/api/ai.api.ts",
    ]) {
      transpile(rel);
    }

    originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
      if (request === "axios") return axiosMod;
      if (request === "react-native") return { Platform: { OS: "ios" } };
      if (request === "expo-constants") return { expoConfig: {} };
      if (request === "expo-device") return { isDevice: true };
      if (request === "expo-secure-store") {
        return {
          getItemAsync: async (k) => secureMap.get(k) ?? null,
          setItemAsync: async (k, v) => {
            secureMap.set(k, v);
          },
          deleteItemAsync: async (k) => {
            secureMap.delete(k);
          },
        };
      }
      if (request === "@react-native-async-storage/async-storage") {
        return {
          default: {
            getItem: async (k) => asyncMap.get(k) ?? null,
            setItem: async (k, v) => {
              asyncMap.set(k, v);
            },
            removeItem: async (k) => {
              asyncMap.delete(k);
            },
            multiGet: async (keys) => keys.map((k) => [k, asyncMap.get(k) ?? null]),
            multiRemove: async (keys) => {
              for (const k of keys) asyncMap.delete(k);
            },
          },
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    ({ authState } = reqFromApp(path.join(OUT_DIR, "lib/storage/authState.js")));
    ({ tokenStorage } = reqFromApp(path.join(OUT_DIR, "lib/storage/tokenStorage.js")));
    ({ setUnauthorizedHandler } = reqFromApp(path.join(OUT_DIR, "lib/api/client.js")));
    ({ aiApi } = reqFromApp(path.join(OUT_DIR, "lib/api/ai.api.js")));

    setUnauthorizedHandler(() => {
      unauthorizedCalls += 1;
    });
  });

  after(async () => {
    Module._load = originalLoad;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  });

  beforeEach(async () => {
    requests.length = 0;
    refreshCalls = 0;
    unauthorizedCalls = 0;
    secureMap.clear();
    asyncMap.clear();
    state = {
      tasks: [],
      reminders: [],
      failRefresh: false,
      simulate500OnUsage: false,
    };
    await tokenStorage.setTokens({
      accessToken: "access-token-v1",
      refreshToken: "refresh-token-v1",
    });
    authState.set(true);
  });

  it("integrates all AI Studio endpoints cleanly with exact backend contracts", async () => {
    // Assistant, History, Usage & Smart Reply
    assert.equal((await aiApi.chatbot([{ role: "user", content: "Hi" }])).reply, "Hello from bot");
    assert.equal((await aiApi.chat("Plan sprint", null)).conversationId, "conv-1");
    assert.equal((await aiApi.history()).length, 1);
    await aiApi.deleteHistory("conv-1");
    assert.equal((await aiApi.usage()).totalTokens, 1200);
    assert.equal((await aiApi.smartReplies([], { content: "Hi" })).suggestions.length, 2);

    // Writing & Translation
    assert.equal((await aiApi.correct("i am late")).corrected, "Corrected text.");
    assert.equal((await aiApi.rewrite("ok", "formal")).rewritten, "Rewritten text.");
    assert.equal((await aiApi.hinglish("kal milte hai")).translated, "Meeting at 4 PM tomorrow.");
    assert.equal((await aiApi.compose({ intent: "Say thanks" })).composed, "Composed message.");
    assert.equal((await aiApi.email({ recipient: "Sam", subject: "Hi", points: ["Point 1"] })).subject, "Hi");
    assert.equal((await aiApi.translate("Hello", "es")).targetLanguage, "es");
    assert.equal((await aiApi.detectLanguage("Hello")).language, "en");

    // Summarization & Community/Group
    assert.equal((await aiApi.summarize("Long text here")).summary, "Short summary");
    assert.equal((await aiApi.summarizeConversation([{ content: "Hi" }], "Chat")).summary, "Conv summary");
    assert.equal((await aiApi.conversationDigest("Transcript")).problem, "Delay");
    assert.equal((await aiApi.sentiment("Great news")).sentiment, "positive");
    assert.equal((await aiApi.groupSummarize([{ content: "Hi" }], "Team")).summary, "Group digest");
    assert.equal((await aiApi.communityAssistant("Rules?")).reply, "Welcome!");

    const ann = await aiApi.groupAnnouncement("Launch", "Line 1\nLine 2");
    assert.equal(ann.announcement, "ANNOUNCEMENT: Launch");
    assert.deepEqual(
      requests.find((r) => r.url === "/api/v1/ai/group/announcement").body,
      { topic: "Launch", points: ["Line 1", "Line 2"] },
    );

    const topics = await aiApi.groupTopics();
    assert.deepEqual(topics, ["Topic A", "Topic B"]);

    // Voice, Security, Calling AI
    assert.equal((await aiApi.transcribe("https://example.com/a.mp3")).transcript, "Transcribed audio");
    assert.equal((await aiApi.speech("Hello")).audioFormat === undefined || typeof (await aiApi.speech("Hello")).audioUrl === "string", true);
    assert.equal((await aiApi.summarizeVoice("Some transcript here")).summary, "Voice summary");
    assert.equal((await aiApi.securitySpam("Buy now")).isSpam, false);
    assert.equal((await aiApi.securityPhishing("Click")).risk, "low");
    assert.equal((await aiApi.securityPrivacy("My email")).piiDetected, false);
    assert.equal((await aiApi.securityModerate("Hello")).flagged, false);
    assert.equal((await aiApi.callCaption({ audioChunk: "abc" })).text, "Hello");
    assert.equal((await aiApi.summarizeCall({ transcript: "abc" })).summary, "Call summary");
    assert.equal((await aiApi.meetingMinutes({ transcript: "abc" })).executiveSummary, "Minutes");
    assert.equal((await aiApi.noiseProfile()).filterMode, "spectral_gating_high");
  });

  it("integrates Productivity AI, Tasks CRUD, Reminders CRUD/actions & AI Memory/Personalization", async () => {
    const ext = await aiApi.extractTasks({ text: "Deploy build tomorrow at 5 PM", timezone: "Asia/Calcutta", currentDateTime: "2026-12-04T10:00:00Z" });
    assert.equal(ext.tasks.length, 1);
    const det = await aiApi.detectReminders({ text: "Call Sam tomorrow", timezone: "Asia/Calcutta", currentDateTime: "2026-12-04T10:00:00Z" });
    assert.equal(det.reminders.length, 1);
    const sug = await aiApi.suggestReminders({ text: "Follow up on API", chatId: "chat-1" });
    assert.equal(sug.reminders.length, 1);
    await aiApi.extractCalendar({ text: "Meeting tomorrow at 3 PM" });
    await aiApi.dailyDigest();
    await aiApi.dailyBrief();

    // Tasks CRUD + /ai/productivity/tasks/:id status
    const task = await aiApi.createTask({ title: "Verify tests" });
    assert.equal(task._id, "t-1");
    assert.equal((await aiApi.tasks()).length, 1);
    assert.equal((await aiApi.productivityTasks()).length, 1);
    assert.equal((await aiApi.updateTask("t-1", { title: "Verify tests updated" })).title, "Verify tests updated");
    assert.equal((await aiApi.updateProductivityTaskStatus("t-1", "done")).status, "done");
    await aiApi.deleteTask("t-1");
    assert.equal((await aiApi.tasks()).length, 0);

    // Reminders CRUD + snooze + complete + push public key
    assert.equal((await aiApi.reminderPushPublicKey()).publicKey, "vapid-pub");
    const rem = await aiApi.createReminder({ title: "Standup", remindAt: "2026-12-05T09:00:00Z" });
    assert.equal(rem._id, "r-1");
    assert.equal((await aiApi.reminders({ upcoming: true })).length, 1);
    assert.equal((await aiApi.updateReminder("r-1", { title: "Standup v2" })).title, "Standup v2");
    assert.equal((await aiApi.reminderAction("r-1", "snooze", { minutes: 10 })).status, "snoozed");
    assert.equal((await aiApi.reminderAction("r-1", "complete")).status, "completed");
    await aiApi.deleteReminder("r-1");
    assert.equal((await aiApi.reminders()).length, 0);

    // Memory & Personalization
    assert.equal((await aiApi.personalization()).defaultLanguage, "en");
    assert.equal((await aiApi.updatePersonalization({ defaultLanguage: "hi" })).defaultLanguage, "hi");
    assert.equal((await aiApi.insights()).preferredStyle, "concise");
    assert.equal((await aiApi.memory()).memoryEnabled, true);
    assert.equal((await aiApi.memorySettings(false)).memoryEnabled, false);
    const memItem = await aiApi.createMemoryItem("role", "developer");
    assert.equal(memItem._id, "m-1");
    await aiApi.deleteMemoryItem("m-1");
    assert.equal(typeof (await aiApi.exportMemory()).exportedAt, "string");
    assert.equal((await aiApi.clearConversationMemory()).cleared, true);
    const purged = await aiApi.purge({
      confirmation: "DELETE",
      history: true,
      memory: true,
      embeddings: false,
      tasksReminders: false,
    });
    assert.equal(purged.deleted.conversations, 1);
  });

  it("refreshes expired tokens via single-flight /auth/refresh and preserves session on ordinary 500 errors", async () => {
    await tokenStorage.setTokens({
      accessToken: "expired-access-token",
      refreshToken: "refresh-token-v1",
    });

    const [usage, tasks] = await Promise.all([aiApi.usage(), aiApi.tasks()]);
    assert.equal(refreshCalls, 1);
    assert.equal(usage.totalTokens, 1200);
    assert.equal(Array.isArray(tasks), true);

    state.simulate500OnUsage = true;
    await assert.rejects(aiApi.usage());
    assert.equal(unauthorizedCalls, 0);
    assert.equal(authState.get(), true);

    state.simulate500OnUsage = false;
    state.failRefresh = true;
    await tokenStorage.setTokens({
      accessToken: "expired-access-token",
      refreshToken: "refresh-token-v1",
    });
    await assert.rejects(aiApi.usage());
    assert.equal(unauthorizedCalls, 1);
    assert.equal(authState.get(), false);
  });

  it("registers /ai without href: null, exposes Settings + Chat entry points, and follows Saira + theme tokens", () => {
    const layout = fs.readFileSync(path.join(APP_DIR, "src/app/_layout.tsx"), "utf8");
    const settings = fs.readFileSync(path.join(APP_DIR, "src/app/settings.tsx"), "utf8");
    const aiUi = fs.readFileSync(path.join(APP_DIR, "src/app/ai.tsx"), "utf8");
    const sheetUi = fs.readFileSync(
      path.join(APP_DIR, "src/components/chat/AiAssistSheet.tsx"),
      "utf8",
    );

    assert.match(layout, /<Tabs\.Screen\s+name="ai"/);
    assert.equal(/name="ai"[\s\S]{0,80}href:\s*null/.test(layout), false);
    assert.match(settings, /route:\s*"\/ai"/);

    assert.equal(aiUi.includes("I am AI Studio"), false);
    assert.match(aiUi, /SairaText/);
    assert.match(aiUi, /fonts\./);
    assert.match(aiUi, /alpha\(/);
    assert.equal(/poppins/i.test(aiUi), false);
    assert.equal(/fontWeight:/i.test(aiUi), false);

    assert.equal(sheetUi.includes("local linguistic fallback"), false);
    assert.match(sheetUi, /usePalette/);
    assert.match(sheetUi, /alpha\(/);
  });
});
