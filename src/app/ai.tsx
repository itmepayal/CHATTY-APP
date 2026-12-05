import { RADIUS } from "../theme/radius";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useVideoPlayer } from "expo-video";
import * as Clipboard from "expo-clipboard";
import { Screen, ScreenTop, fonts, usePalette, space } from "../components/ui";
import { SairaText, SairaTextInput } from "../components/ui/SairaText";
import { alpha } from "../theme/theme";
import {
  aiApi,
  AiChatMessage,
  AiConversation,
  AiMemoryData,
  AiReminder,
  AiTask,
} from "../lib/api/ai.api";
import { useAiRequests } from "../hooks/useAiRequests";
import { storeAiDraft } from "../lib/ai/aiDraftBridge";
import { takeAiConversationContext } from "../lib/ai/aiContextBridge";

type Tab =
  | "assistant"
  | "public"
  | "writing"
  | "translation"
  | "sentiment"
  | "summary"
  | "productivity"
  | "groups"
  | "memory"
  | "security"
  | "voice"
  | "calling"
  | "usage"
  | "search";
const TABS: Array<{
  id: Tab;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { id: "assistant", title: "AI Chat", icon: "chatbubble-ellipses-outline" },
  { id: "public", title: "Public Bot", icon: "globe-outline" },
  { id: "writing", title: "Writing", icon: "create-outline" },
  { id: "translation", title: "Translate", icon: "language-outline" },
  { id: "sentiment", title: "Sentiment", icon: "pulse-outline" },
  { id: "summary", title: "Summaries", icon: "document-text-outline" },
  { id: "productivity", title: "Tasks", icon: "checkbox-outline" },
  { id: "groups", title: "Groups", icon: "people-outline" },
  { id: "memory", title: "Memory", icon: "shield-checkmark-outline" },
  { id: "security", title: "Security", icon: "shield-outline" },
  { id: "voice", title: "Voice", icon: "mic-outline" },
  { id: "calling", title: "Call AI", icon: "call-outline" },
  { id: "usage", title: "Usage", icon: "stats-chart-outline" },
  { id: "search", title: "Search", icon: "search-outline" },
];
const TONES = [
  "formal",
  "casual",
  "friendly",
  "professional",
  "persuasive",
  "humorous",
  "concise",
  "shorter",
  "expand",
];
const LANGUAGES = [
  ["en", "English"],
  ["hi", "Hindi"],
  ["es", "Spanish"],
  ["fr", "French"],
  ["de", "German"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["ru", "Russian"],
  ["zh", "Chinese"],
  ["ja", "Japanese"],
  ["ar", "Arabic"],
];
const unwrapArray = <T,>(value: T[] | T | null | undefined): T[] =>
  Array.isArray(value) ? value : value ? [value] : [];
const labelOf = (tab: Tab) =>
  TABS.find((item) => item.id === tab)?.title || "AI Studio";
const jsonText = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value, null, 2);
const isAiTask = (value: unknown): value is AiTask =>
  Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as AiTask)._id === "string" &&
      typeof (value as AiTask).title === "string",
  );
const isAiReminder = (value: unknown): value is AiReminder =>
  Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as AiReminder)._id === "string" &&
      typeof (value as AiReminder).title === "string" &&
      typeof (value as AiReminder).remindAt === "string",
  );
const formatAiDate = (value: string | null | undefined) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
};

export default function AiStudioScreen() {
  const p = usePalette();
  const s = useMemo(() => styles(p), [p]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    tab?: string;
    chatId?: string;
    isGroup?: string;
  }>();
  const initialTab = params.chatId
    ? "productivity"
    : TABS.some((item) => item.id === params.tab)
      ? (params.tab as Tab)
      : "assistant";
  const [tab, setTab] = useState<Tab>(initialTab);
  const req = useAiRequests();
  const [source, setSource] = useState("");
  const [searchCorpus, setSearchCorpus] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [tone, setTone] = useState("professional");
  const [mode, setMode] = useState("correct");
  const [contextTitle, setContextTitle] = useState("Conversation");
  const [targetLanguage, setTargetLanguage] = useState("hi");
  const [sourceLanguage, setSourceLanguage] = useState("en");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [format, setFormat] = useState("chat");
  const [announcementPoints, setAnnouncementPoints] = useState("");
  const [length, setLength] = useState("medium");
  const [assistantMessages, setAssistantMessages] = useState<AiChatMessage[]>(
    [],
  );
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [historyError, setHistoryError] = useState("");
  const contentScrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const productivityLoadRef = useRef<Promise<void> | null>(null);
  const [productivityRefreshing, setProductivityRefreshing] = useState(false);
  const [publicMessages, setPublicMessages] = useState<AiChatMessage[]>([]);
  const [publicInput, setPublicInput] = useState("");
  const [tasks, setTasks] = useState<AiTask[]>([]);
  const [taskCandidates, setTaskCandidates] = useState<
    Array<Record<string, any>>
  >([]);
  const [reminderCandidates, setReminderCandidates] = useState<
    Array<Record<string, any>>
  >([]);
  const [reminders, setReminders] = useState<AiReminder[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [taskEditId, setTaskEditId] = useState("");
  const [taskEditTitle, setTaskEditTitle] = useState("");
  const [newReminderTitle, setNewReminderTitle] = useState("");
  const [newReminderAt, setNewReminderAt] = useState("");
  const [reminderEditId, setReminderEditId] = useState("");
  const [reminderEditTitle, setReminderEditTitle] = useState("");
  const [reminderEditAt, setReminderEditAt] = useState("");
  const [pushPublicKey, setPushPublicKey] = useState<string | null>(null);
  const [reminderView, setReminderView] = useState<
    "all" | "upcoming" | "overdue" | "completed"
  >("all");
  const [memory, setMemory] = useState<AiMemoryData | null>(null);
  const [preferences, setPreferences] = useState<any>({});
  const [memoryKey, setMemoryKey] = useState("");
  const [memoryValue, setMemoryValue] = useState("");
  const [purgeOptions, setPurgeOptions] = useState({
    history: true,
    memory: true,
    embeddings: false,
    tasksReminders: false,
  });
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);
  const [purgeConfirmation, setPurgeConfirmation] = useState("");
  const [voiceUrl, setVoiceUrl] = useState("");
  const [voiceFileName, setVoiceFileName] = useState("recording.webm");
  const [voiceMimeType, setVoiceMimeType] = useState("audio/webm");
  const [voiceText, setVoiceText] = useState("");
  const [voice, setVoice] = useState<"transcribe" | "speech" | "summarize">(
    "transcribe",
  );
  const [securityTool, setSecurityTool] = useState<
    "spam" | "phishing" | "privacy" | "moderate"
  >("spam");
  const [groupTool, setGroupTool] = useState<
    "assistant" | "announcement" | "topics" | "summary"
  >("assistant");
  const [topics, setTopics] = useState<unknown[]>([]);
  const [callingTool, setCallingTool] = useState<
    "caption" | "summary" | "minutes" | "noise"
  >("summary");

  const loadHistory = useCallback(async () => {
    setHistoryError("");
    try {
      const rows = await req.run("history", (signal) =>
        aiApi.history(undefined, signal),
      );
      setConversations(
        unwrapArray(rows as AiConversation[] | AiConversation | null),
      );
    } catch (e: any) {
      setHistoryError(
        req.errors.history || e?.message || "Could not load conversations.",
      );
    }
  }, [req.run, req.errors.history]);
  useEffect(() => {
    if (tab === "assistant") void loadHistory();
  }, [tab, loadHistory]);
  useEffect(() => {
    if (tab !== "assistant") return;
    const id = setTimeout(
      () => contentScrollRef.current?.scrollToEnd({ animated: true }),
      60,
    );
    return () => clearTimeout(id);
  }, [assistantMessages, tab]);
  useEffect(() => {
    if (typeof params.chatId !== "string") return;
    const context = takeAiConversationContext(params.chatId);
    if (context) {
      setSource(context.text);
      setContextTitle(context.title || "Conversation");
    }
  }, [params.chatId]);

  const runAi = async (
    key: string,
    operation: (signal: AbortSignal) => Promise<unknown>,
  ) => {
    if (!source.trim() && !["usage", "memory", "groups"].includes(tab)) {
      Alert.alert("AI Studio", "Add some text first.");
      return;
    }
    try {
      setResult(await req.run(key, operation));
    } catch {
      /* keyed error is displayed below the action */
    }
  };
  const generate = async () => {
    const text = source.trim();
    if (!text) {
      Alert.alert("AI Studio", "Add some text or context first.");
      return;
    }
    if (tab === "writing") {
      if (mode === "correct")
        await runAi("writing", (signal) => aiApi.correct(text, signal));
      else if (mode === "rewrite")
        await runAi("writing", (signal) => aiApi.rewrite(text, tone, signal));
      else if (mode === "hinglish")
        await runAi("writing", (signal) => aiApi.hinglish(text, signal));
      else if (mode === "compose")
        await runAi("writing", (signal) =>
          aiApi.compose({ intent: text, tone, length, format }, signal),
        );
      else
        await runAi("writing", (signal) =>
          aiApi.email(
            {
              recipient: recipient || "Team",
              subject: subject || "Update",
              points: text.split("\n").filter(Boolean),
              tone,
            },
            signal,
          ),
        );
    } else if (tab === "translation") {
      if (mode === "detect")
        await runAi("translation", (signal) =>
          aiApi.detectLanguage(text, signal),
        );
      else if (mode === "hinglish")
        await runAi("translation", (signal) => aiApi.hinglish(text, signal));
      else
        await runAi("translation", (signal) =>
          aiApi.translate(text, targetLanguage, signal),
        );
    } else if (tab === "sentiment") {
      await runAi("sentiment", (signal) => aiApi.sentiment(text, signal));
    } else if (tab === "summary") {
      if (mode === "message")
        await runAi("summary", (signal) => aiApi.summarize(text, signal));
      else if (mode === "thread")
        await runAi("summary", (signal) =>
          aiApi.conversationDigest(text, signal),
        );
      else if (mode === "conversation")
        await runAi("summary", (signal) =>
          aiApi.summarizeConversation(
            text.split("\n").map((content) => ({ content })),
            "Conversation",
            signal,
          ),
        );
      else
        await runAi("summary", (signal) => aiApi.summarizeVoice(text, signal));
    } else if (tab === "security") {
      await runAi("security", (signal) =>
        securityTool === "spam"
          ? aiApi.securitySpam(text, signal)
          : securityTool === "phishing"
            ? aiApi.securityPhishing(text, signal)
            : securityTool === "privacy"
              ? aiApi.securityPrivacy(text, signal)
              : aiApi.securityModerate(text, undefined, signal),
      );
    } else if (tab === "groups") {
      if (groupTool === "assistant")
        await runAi("groups", (signal) =>
          aiApi.communityAssistant(text, undefined, signal),
        );
      else if (groupTool === "announcement")
        await runAi("groups", (signal) =>
          aiApi.groupAnnouncement(text, announcementPoints, signal),
        );
      else if (groupTool === "summary")
        await runAi("groups", (signal) =>
          aiApi.groupSummarize(
            text.split("\n").map((content) => ({ content })),
            contextTitle,
            signal,
          ),
        );
      else
        await runAi("groups", async (signal) => {
          const data = await aiApi.groupTopics(text, signal);
          setTopics(data);
          return data;
        });
    } else if (tab === "voice") {
      if (voice === "speech")
        await runAi("voice", (signal) =>
          aiApi.speech(text, undefined, undefined, signal),
        );
      else if (voice === "summarize")
        await runAi("voice", (signal) => aiApi.summarizeVoice(text, signal));
      else {
        if (!voiceUrl.trim()) {
          Alert.alert(
            "Transcribe audio",
            "Choose or enter a local audio file URI.",
          );
          return;
        }
        await runAi("voice", (signal) =>
          aiApi.transcribe(
            {
              uri: voiceUrl.trim(),
              name: voiceFileName.trim() || "recording.webm",
              type: voiceMimeType.trim() || "audio/webm",
            },
            signal,
          ),
        );
      }
    } else if (tab === "calling") {
      if (callingTool === "caption")
        await runAi("calling", (signal) =>
          aiApi.callCaption({ transcript: text }, signal),
        );
      else if (callingTool === "minutes")
        await runAi("calling", (signal) =>
          aiApi.meetingMinutes({ transcript: text }, signal),
        );
      else
        await runAi("calling", (signal) =>
          aiApi.summarizeCall({ transcript: text }, signal),
        );
    } else if (tab === "search") {
      setResult({
        message:
          "AI Search in the web app uses a local decrypted-message index, not a server AI route. Search only the conversation text you provide here.",
        matches: searchCorpus
          .split("\n")
          .filter((line) =>
            line
              .toLocaleLowerCase()
              .includes(source.trim().toLocaleLowerCase()),
          ),
      });
    }
  };

  const sendAssistant = async (text?: string) => {
    const content = (text ?? source).trim();
    if (!content || req.loading.chat) return;
    const pending: AiChatMessage = {
      role: "user",
      content,
      timestamp: new Date().toISOString(),
    };
    const before = [...assistantMessages, pending];
    setAssistantMessages(before);
    setSource("");
    try {
      const response = await req.run("chat", (signal) =>
        aiApi.chat(content, conversationId, signal),
      );
      if (!response) throw new Error("No assistant response was returned.");
      setConversationId(response.conversationId);
      setAssistantMessages([
        ...before,
        {
          role: "assistant",
          content: response.reply,
          timestamp: new Date().toISOString(),
        },
      ]);
      void loadHistory();
      void req.run("usage", (signal) => aiApi.usage(signal)).catch(() => {});
    } catch {
      setAssistantMessages(
        before.map((item, index) =>
          index === before.length - 1 ? { ...item, timestamp: "failed" } : item,
        ),
      );
    }
  };
  const sendPublicChatbot = async () => {
    const content = publicInput.trim();
    if (!content || req.loading.public || content.length > 400) return;
    const next = [...publicMessages, { role: "user" as const, content }].slice(
      -10,
    );
    setPublicMessages(next);
    setPublicInput("");
    try {
      const response = await req.run("public", (signal) =>
        aiApi.chatbot(next, signal),
      );
      if (response?.reply)
        setPublicMessages((rows) =>
          [
            ...rows,
            { role: "assistant" as const, content: response.reply },
          ].slice(-10),
        );
    } catch {
      /* limiter and feature-flag errors are shown below */
    }
  };
  const retryPublicChatbot = async () => {
    const last = publicMessages[publicMessages.length - 1];
    if (!last || last.role !== "user" || req.loading.public) return;
    try {
      const response = await req.run("public", (signal) =>
        aiApi.chatbot(publicMessages.slice(-10), signal),
      );
      if (response?.reply)
        setPublicMessages((rows) =>
          [
            ...rows,
            { role: "assistant" as const, content: response.reply },
          ].slice(-10),
        );
    } catch {
      /* error remains visible */
    }
  };
  const retryAssistant = (message: AiChatMessage) => {
    const withoutFailed = assistantMessages.slice(0, -1);
    setAssistantMessages(withoutFailed);
    setSource(message.content);
    setTimeout(() => void sendAssistant(message.content), 0);
  };
  const newConversation = () => {
    setConversationId(null);
    setAssistantMessages([]);
    setSource("");
  };
  const conversationKey = (conversation: AiConversation) =>
    String(conversation?._id || conversation?.id || "");
  const openConversation = (conversation: AiConversation) => {
    const id = conversationKey(conversation);
    if (!id) return;
    setConversationId(id);
    setAssistantMessages(
      Array.isArray(conversation.messages)
        ? conversation.messages.filter(
            (item) =>
              item &&
              (item.role === "user" || item.role === "assistant") &&
              typeof item.content === "string",
          )
        : [],
    );
  };
  const deleteConversation = (id: string) => {
    if (!id) return;
    Alert.alert(
      "Delete AI conversation?",
      "This permanently deletes this conversation from your AI history.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void req
              .run("historyDelete", () => aiApi.deleteHistory(id))
              .then(() => {
                setConversations((items) =>
                  items.filter((item) => conversationKey(item) !== id),
                );
                if (conversationId === id) newConversation();
              })
              .catch(() => {});
          },
        },
      ],
    );
  };

  const loadProductivity = useCallback(async () => {
    if (productivityLoadRef.current) return productivityLoadRef.current;
    setProductivityRefreshing(true);
    const request = (async () => {
      const results = await Promise.allSettled([
        req.run("tasks", (signal) => aiApi.tasks(signal)),
        req.run("reminders", (signal) =>
          aiApi.reminders(
            reminderView === "upcoming"
              ? { upcoming: true }
              : reminderView === "overdue"
                ? { overdue: true }
                : reminderView === "completed"
                  ? { status: "completed" }
                  : {},
            signal,
          ),
        ),
        req.run("pushKey", (signal) => aiApi.reminderPushPublicKey(signal)),
      ]);
      if (results[0].status === "fulfilled" && Array.isArray(results[0].value)) {
        setTasks(results[0].value.filter(isAiTask));
      }
      if (results[1].status === "fulfilled" && Array.isArray(results[1].value)) {
        setReminders(results[1].value.filter(isAiReminder));
      }
      if (results[2].status === "fulfilled") {
        setPushPublicKey(results[2].value?.publicKey ?? null);
      }
    })();
    productivityLoadRef.current = request;
    try {
      await request;
    } finally {
      if (productivityLoadRef.current === request) productivityLoadRef.current = null;
      setProductivityRefreshing(false);
    }
  }, [req.run, reminderView]);
  useEffect(() => {
    if (tab === "productivity") void loadProductivity();
  }, [tab, loadProductivity]);
  const extractTasks = async () => {
    if (source.trim().length < 15)
      return Alert.alert("Extract tasks", "Enter at least 15 characters.");
    try {
      const response = await req.run("extractTasks", (signal) =>
        aiApi.extractTasks(
          {
            text: source.trim(),
            timezone:
              Intl.DateTimeFormat().resolvedOptions().timeZone ||
              "Asia/Calcutta",
            currentDateTime: new Date().toISOString(),
          },
          signal,
        ),
      );
      setTaskCandidates(response?.tasks || []);
      void req.run("usage", (signal) => aiApi.usage(signal)).catch(() => {});
    } catch {
      /* visible error */
    }
  };
  const saveTask = async (task: Record<string, any>) => {
    try {
      const saved = await req.run(`saveTask-${task.title}`, () =>
        aiApi.createTask({
          title: task.title,
          assignee: task.assignee,
          dueAt: task.dueAt,
          dueTextOriginal: task.dueText,
          priority: task.priority,
          sourceChatId:
            typeof params.chatId === "string" ? params.chatId : undefined,
        }),
      );
      if (saved) {
        setTaskCandidates((rows) => rows.filter((row) => row !== task));
        setTasks((rows) =>
          rows.some((row) => row._id === saved._id) ? rows : [saved, ...rows],
        );
      }
    } catch {
      /* visible error */
    }
  };
  const createManualTask = async () => {
    const title = newTaskTitle.trim();
    if (!title) return;
    try {
      const saved = await req.run("createTask", () =>
        aiApi.createTask({ title }),
      );
      if (saved) {
        setTasks((rows) => [
          saved,
          ...rows.filter((row) => row._id !== saved._id),
        ]);
        setNewTaskTitle("");
      }
    } catch {
      /* visible error */
    }
  };
  const saveTaskEdit = async () => {
    const task = tasks.find((row) => row._id === taskEditId);
    if (!task || !taskEditTitle.trim()) return;
    try {
      const saved = await req.run(`taskEdit-${task._id}`, () =>
        aiApi.updateTask(task._id, { title: taskEditTitle.trim() }),
      );
      if (saved) {
        setTasks((rows) =>
          rows.map((row) => (row._id === task._id ? saved : row)),
        );
        setTaskEditId("");
      }
    } catch {
      /* visible error */
    }
  };
  const suggestReminders = async () => {
    const clean = source.trim();
    if (clean.length < 10) {
      return Alert.alert(
        "Suggest reminders",
        "Enter at least 10 characters of message or note text first.",
      );
    }
    try {
      const response = await req.run("suggestReminders", (signal) =>
        aiApi.suggestReminders(
          {
            text: clean,
            ...(typeof params.chatId === "string" ? { chatId: params.chatId } : {}),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Calcutta",
            currentDateTime: new Date().toISOString(),
          },
          signal,
        ),
      );
      if (response) {
        if (Array.isArray(response.reminders) && response.reminders.length) {
          setReminderCandidates(response.reminders);
        }
        setResult(response);
      }
    } catch {
      /* visible error */
    }
  };

  const detectReminders = async () => {
    if (source.trim().length < 10)
      return Alert.alert("Find reminders", "Enter at least 10 characters.");
    try {
      const response = await req.run("detectReminders", (signal) =>
        aiApi.detectReminders(
          {
            text: source.trim(),
            timezone:
              Intl.DateTimeFormat().resolvedOptions().timeZone ||
              "Asia/Calcutta",
            currentDateTime: new Date().toISOString(),
            ...(typeof params.chatId === "string"
              ? { sourceChatId: params.chatId }
              : {}),
          },
          signal,
        ),
      );
      setReminderCandidates(response?.reminders || []);
    } catch {
      /* visible error */
    }
  };
  const saveReminder = async (reminder: Record<string, any>) => {
    try {
      const saved = await req.run(`saveReminder-${reminder.remindAt}`, () =>
        aiApi.createReminder({
          title: reminder.title,
          remindAt: reminder.remindAt,
          timezone:
            Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Calcutta",
          originalPhrase: reminder.originalPhrase,
          dateAssumed: reminder.dateAssumed,
          timeAssumed: reminder.timeAssumed,
          recurrence: reminder.recurrence,
          ...(typeof params.chatId === "string"
            ? {
                sourceChatId: params.chatId,
                sourceChatType: params.isGroup === "true" ? "group" : "direct",
              }
            : {}),
        }),
      );
      if (saved) {
        setReminderCandidates((rows) => rows.filter((row) => row !== reminder));
        setReminders((rows) =>
          rows.some((row) => row._id === saved._id) ? rows : [saved, ...rows],
        );
      }
    } catch {
      /* visible error */
    }
  };
  const createManualReminder = async () => {
    const title = newReminderTitle.trim();
    const when = new Date(newReminderAt);
    if (!title || Number.isNaN(when.getTime()) || when.getTime() <= Date.now())
      return Alert.alert(
        "Create reminder",
        "Enter a title and a future ISO date and time.",
      );
    try {
      const saved = await req.run("createReminder", () =>
        aiApi.createReminder({
          title,
          remindAt: when.toISOString(),
          timezone:
            Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Calcutta",
        }),
      );
      if (saved) {
        setReminders((rows) => [
          saved,
          ...rows.filter((row) => row._id !== saved._id),
        ]);
        setNewReminderTitle("");
      }
    } catch {
      /* visible error */
    }
  };
  const saveReminderEdit = async () => {
    const when = new Date(reminderEditAt);
    if (
      !reminderEditId ||
      !reminderEditTitle.trim() ||
      Number.isNaN(when.getTime())
    )
      return Alert.alert(
        "Edit reminder",
        "Enter a valid title and ISO date and time.",
      );
    try {
      const updated = await req.run(`reminderEdit-${reminderEditId}`, () =>
        aiApi.updateReminder(reminderEditId, {
          title: reminderEditTitle.trim(),
          remindAt: when.toISOString(),
        }),
      );
      if (updated) {
        setReminders((rows) =>
          rows.map((item) => (item._id === updated._id ? updated : item)),
        );
        setReminderEditId("");
      }
    } catch {
      /* visible error */
    }
  };
  const deleteReminder = (reminder: any) =>
    Alert.alert("Delete reminder?", reminder.title, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void req
            .run(`reminderDelete-${reminder._id}`, () =>
              aiApi.deleteReminder(reminder._id),
            )
            .then(() =>
              setReminders((rows) =>
                rows.filter((item) => item._id !== reminder._id),
              ),
            )
            .catch(() => {}),
      },
    ]);
  const updateTask = async (
    task: AiTask,
    status: NonNullable<AiTask["status"]>,
  ) => {
    try {
      const saved = await req.run(`task-${task._id}`, () =>
        aiApi.updateTask(task._id, { status }),
      );
      if (saved)
        setTasks((rows) =>
          rows.map((row) => (row._id === task._id ? saved : row)),
        );
    } catch {
      /* visible error */
    }
  };
  const removeTask = (task: AiTask) =>
    Alert.alert("Delete task?", task.title, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void req
            .run(`deleteTask-${task._id}`, () => aiApi.deleteTask(task._id))
            .then(() =>
              setTasks((rows) => rows.filter((row) => row._id !== task._id)),
            )
            .catch(() => {});
        },
      },
    ]);

  const loadMemory = async () => {
    const results = await Promise.allSettled([
      req.run("memory", (signal) => aiApi.memory(signal)),
      req.run("preferencesLoad", (signal) => aiApi.personalization(signal)),
    ]);
    if (results[0].status === "fulfilled" && results[0].value)
      setMemory(results[0].value);
    if (results[1].status === "fulfilled" && results[1].value)
      setPreferences(results[1].value);
  };
  useEffect(() => {
    if (tab === "memory") void loadMemory();
  }, [tab]);
  const clearAiHistory = () =>
    Alert.alert(
      "Clear AI conversation history?",
      "This uses the backend history-clear endpoint. Saved memory items and personalization preferences are kept.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear history",
          style: "destructive",
          onPress: () => {
            void req
              .run("clearHistory", () => aiApi.clearConversationMemory())
              .then(async (response) => {
                if (response?.cleared) {
                  setConversations([]);
                  setAssistantMessages([]);
                  setConversationId(null);
                  await loadHistory();
                }
              })
              .catch(() => {});
          },
        },
      ],
    );
  const setMemoryEnabled = async (value: boolean) => {
    try {
      await req.run("memorySetting", () => aiApi.memorySettings(value));
      await loadMemory();
    } catch {
      /* visible error */
    }
  };
  const addMemory = async () => {
    if (!memoryKey.trim() || !memoryValue.trim()) return;
    try {
      await req.run("memoryItem", () =>
        aiApi.createMemoryItem(memoryKey.trim(), memoryValue.trim()),
      );
      setMemoryKey("");
      setMemoryValue("");
      await loadMemory();
    } catch {
      /* visible error */
    }
  };
  const deleteMemory = (id: string, key: string) =>
    Alert.alert(
      "Delete saved memory?",
      `Remove “${key}” from AI memory? This does not delete chat history.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            void req
              .run(`memoryDelete-${id}`, () => aiApi.deleteMemoryItem(id))
              .then(loadMemory)
              .catch(() => {}),
        },
      ],
    );
  const exportMemory = async () => {
    try {
      const data = await req.run("memoryExport", (signal) =>
        aiApi.exportMemory(signal),
      );
      if (data)
        await Share.share({
          title: "Chatty AI data export",
          message: JSON.stringify(data, null, 2),
        });
    } catch {
      /* visible error */
    }
  };
  const purge = () => {
    setPurgeConfirmation("");
    setPurgeConfirmOpen(true);
  };
  const confirmPurge = async () => {
    if (purgeConfirmation !== "DELETE") return;
    setPurgeConfirmOpen(false);
    try {
      const data = await req.run("purge", () =>
        aiApi.purge({ confirmation: "DELETE", ...purgeOptions }),
      );
      if (data) {
        Alert.alert("AI data deleted", jsonText(data));
        await loadMemory();
      }
    } catch {
      /* visible error */
    }
  };
  const loadUsage = async () => {
    try {
      setResult(await req.run("usage", (signal) => aiApi.usage(signal)));
    } catch {
      /* visible error */
    }
  };
  useEffect(() => {
    if (tab === "usage") void loadUsage();
  }, [tab]);

  const copyResult = async () => {
    const text =
      typeof result === "string"
        ? result
        : result
          ? JSON.stringify(result, null, 2)
          : "";
    if (text) await Clipboard.setStringAsync(text);
  };
  const renderError = (key: string, retry?: () => void) =>
    req.errors[key] ? (
      <View style={s.error}>
        <SairaText style={s.errorText}>{req.errors[key]}</SairaText>
        <Pressable
          onPress={() =>
            void (retry
              ? retry()
              : key === "history"
                ? loadHistory()
                : key === "usage"
                  ? loadUsage()
                  : generate())
          }
        >
          <SairaText style={s.link}>Retry</SairaText>
        </Pressable>
      </View>
    ) : null;
  const renderInput = (
    placeholder: string,
    maxLength = 2000,
    value = source,
    setter = setSource,
  ) => (
    <>
      <SairaTextInput
        value={value}
        onChangeText={setter}
        placeholder={placeholder}
        placeholderTextColor={p.muted}
        multiline
        style={s.input}
        maxLength={maxLength}
        textAlignVertical="top"
      />
      <SairaText style={s.counter}>
        {value.length} / {maxLength}
      </SairaText>
    </>
  );
  const renderAction = (title: string, action: () => void, busyKey: string) => (
    <Pressable
      disabled={Boolean(req.loading[busyKey])}
      onPress={action}
      style={[s.primaryButton, req.loading[busyKey] && { opacity: 0.65 }]}
    >
      {req.loading[busyKey] ? (
        <ActivityIndicator color={p.onPrimary} />
      ) : (
        <>
          <Ionicons name="sparkles" size={17} color={p.onPrimary} />
          <SairaText style={s.primaryText}>{title}</SairaText>
        </>
      )}
    </Pressable>
  );
  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/chats");
    }
  };

  const applyResultToComposer = () => {
    if (typeof params.chatId !== "string") return;
    const value =
      typeof result === "string"
        ? result
        : ((result as Record<string, unknown> | null)?.corrected ??
          (result as Record<string, unknown> | null)?.rewritten ??
          (result as Record<string, unknown> | null)?.translated ??
          (result as Record<string, unknown> | null)?.composed ??
          (result as Record<string, unknown> | null)?.email ??
          (result as Record<string, unknown> | null)?.summary ??
          (result as Record<string, unknown> | null)?.announcement);
    if (typeof value !== "string" || !value.trim())
      return Alert.alert(
        "Apply result",
        "This result does not contain a message draft.",
      );
    storeAiDraft(params.chatId, value);
    goBack();
  };
  const renderResult = () =>
    result === null ? null : (
      <View style={s.resultCard}>
        <View style={s.rowBetween}>
          <SairaText style={s.cardTitle}>Result</SairaText>
          <Pressable onPress={() => void copyResult()}>
            <Ionicons name="copy-outline" size={18} color={p.primary} />
          </Pressable>
        </View>
        <SairaText selectable style={s.resultText}>
          {jsonText(result)}
        </SairaText>
        <SairaTextInput
          value={
            typeof result === "string"
              ? result
              : JSON.stringify(result, null, 2)
          }
          onChangeText={(value) => setResult(value)}
          multiline
          style={[s.input, { minHeight: 92 }]}
          placeholder="Edit result"
          placeholderTextColor={p.muted}
        />
        {typeof params.chatId === "string" && (
          <Pressable onPress={applyResultToComposer} style={s.secondaryButton}>
            <SairaText style={s.link}>Use in chat composer</SairaText>
          </Pressable>
        )}
      </View>
    );

  const renderAssistant = () => (
    <View style={s.flex}>
      <View style={s.rowBetween}>
        <SairaText style={s.cardTitle}>Your AI conversations</SairaText>
        <Pressable onPress={newConversation} style={s.smallButton}>
          <Ionicons name="add" size={16} color={p.primary} />
          <SairaText style={s.link}>New</SairaText>
        </Pressable>
      </View>
      {historyError ? (
        <View style={s.error}>
          <SairaText style={s.errorText}>{historyError}</SairaText>
          <Pressable onPress={() => void loadHistory()}>
            <SairaText style={s.link}>Retry</SairaText>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          horizontal
          style={{ maxHeight: 55 }}
          contentContainerStyle={s.chips}
        >
          {conversations.map((item, index) => {
            const id = conversationKey(item);
            return id ? (
              <View
                key={id || index}
                style={[
                  s.chip,
                  conversationId === id && s.chipActive,
                  s.rowBetween,
                ]}
              >
                <Pressable onPress={() => openConversation(item)}>
                  <SairaText numberOfLines={1} style={s.chipText}>
                    {item.title || "Conversation"}
                  </SairaText>
                </Pressable>
                <Pressable
                  onPress={() => deleteConversation(id)}
                  accessibilityRole="button"
                  accessibilityLabel="Delete AI conversation"
                >
                  <Ionicons
                    name="close-circle-outline"
                    size={16}
                    color={p.danger}
                  />
                </Pressable>
              </View>
            ) : null;
          })}
        </ScrollView>
      )}
      <View style={s.chatList}>
        {assistantMessages.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="sparkles" size={26} color={p.primary} />
            <SairaText style={s.body}>
              Ask for help drafting, planning, brainstorming, or organizing.
            </SairaText>
          </View>
        ) : assistantMessages.map((item, index) => (
          <View
            key={`${conversationId || "new"}-${index}`}
            style={[s.message, item.role === "user" ? s.userMessage : s.assistantMessage]}
          >
            <SairaText style={s.messageText}>{item.content}</SairaText>
            {item.timestamp === "failed" && (
              <Pressable onPress={() => retryAssistant(item)}>
                <SairaText style={s.link}>Failed · Retry</SairaText>
              </Pressable>
            )}
            {item.timestamp && item.timestamp !== "failed" ? (
              <SairaText style={s.muted}>
                {new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </SairaText>
            ) : null}
          </View>
        ))}
      </View>
      {renderError("chat")}
      <View style={s.composer}>
        {renderInput("Message the AI assistant…", 2000)}
        <Pressable
          disabled={Boolean(req.loading.chat)}
          onPress={() => void sendAssistant()}
          style={s.sendButton}
        >
          {req.loading.chat ? (
            <ActivityIndicator color={p.onPrimary} />
          ) : (
            <Ionicons name="send" size={17} color={p.onPrimary} />
          )}
        </Pressable>
      </View>
    </View>
  );

  const renderPublicChatbot = () => (
    <View style={s.flex}>
      <SairaText style={s.body}>
        Public chatbot requests use the backend’s public rate limiter and AI
        feature flag. Messages are limited to 400 characters and the latest 10
        turns.
      </SairaText>
      <ScrollView contentContainerStyle={s.chatList}>
        {publicMessages.map((message, index) => (
          <View
            key={`${index}-${message.role}`}
            style={[
              s.message,
              message.role === "user" ? s.userMessage : s.assistantMessage,
            ]}
          >
            <SairaText style={s.messageText}>{message.content}</SairaText>
          </View>
        ))}
      </ScrollView>
      {renderError("public", retryPublicChatbot)}
      <SairaTextInput
        value={publicInput}
        onChangeText={setPublicInput}
        maxLength={400}
        multiline
        style={s.input}
        placeholder="Ask the public chatbot…"
        placeholderTextColor={p.muted}
      />
      <Pressable
        disabled={Boolean(req.loading.public) || !publicInput.trim()}
        onPress={() => void sendPublicChatbot()}
        style={s.primaryButton}
      >
        {req.loading.public ? (
          <ActivityIndicator color={p.onPrimary} />
        ) : (
          <SairaText style={s.primaryText}>Send to public chatbot</SairaText>
        )}
      </Pressable>
    </View>
  );

  const renderWriting = () => (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.chips}
      >
        {["correct", "rewrite", "hinglish", "compose", "email"].map((item) => (
          <Chip
            key={item}
            title={
              item === "correct"
                ? "Grammar"
                : item === "hinglish"
                  ? "Hinglish"
                  : item
            }
            active={mode === item}
            onPress={() => {
              setMode(item);
              setResult(null);
            }}
            s={s}
          />
        ))}
      </ScrollView>
      {mode === "rewrite" || mode === "compose" || mode === "email" ? (
        <>
          <SairaText style={s.label}>Tone</SairaText>
          <ScrollView horizontal contentContainerStyle={s.chips}>
            {TONES.map((item) => (
              <Chip
                key={item}
                title={item}
                active={tone === item}
                onPress={() => setTone(item)}
                s={s}
              />
            ))}
          </ScrollView>
        </>
      ) : null}
      {mode === "email" && (
        <>
          <Field
            label="Recipient"
            value={recipient}
            onChange={setRecipient}
            s={s}
          />
          <Field label="Subject" value={subject} onChange={setSubject} s={s} />
        </>
      )}
      {mode === "compose" && (
        <View style={s.rowBetween}>
          <SelectField
            label="Length"
            value={length}
            values={["short", "medium", "long"]}
            onChange={setLength}
            s={s}
          />
          <SelectField
            label="Format"
            value={format}
            values={["chat", "bullet points", "formal"]}
            onChange={setFormat}
            s={s}
          />
        </View>
      )}
      {renderInput(
        mode === "compose"
          ? "Describe what you want to say…"
          : mode === "email"
            ? "Add key points, one per line…"
            : mode === "hinglish"
              ? "Type Hinglish to translate…"
              : "Type or paste text…",
      )}
      {renderError("writing")}
      {renderAction("Generate", () => void generate(), "writing")}
      {renderResult()}
    </>
  );

  const renderTranslation = () => (
    <>
      <ScrollView horizontal contentContainerStyle={s.chips}>
        {["translate", "detect", "hinglish"].map((item) => (
          <Chip
            key={item}
            title={
              item === "detect"
                ? "Detect language"
                : item === "hinglish"
                  ? "Hinglish → English"
                  : "Translate"
            }
            active={mode === item}
            onPress={() => {
              setMode(item);
              setResult(null);
            }}
            s={s}
          />
        ))}
      </ScrollView>
      {mode === "translate" && (
        <View style={{ gap: 8 }}>
          <SelectField
            label="Source language"
            value={sourceLanguage}
            values={LANGUAGES.map(([code]) => code)}
            labels={LANGUAGES.map(([, name]) => name)}
            onChange={setSourceLanguage}
            s={s}
          />
          <Pressable
            onPress={() => {
              const prevSource = sourceLanguage;
              setSourceLanguage(targetLanguage);
              setTargetLanguage(prevSource);
            }}
            style={s.secondaryButton}
            accessibilityRole="button"
          >
            <SairaText style={s.link}>
              Swap ({sourceLanguage.toUpperCase()} ⇄ {targetLanguage.toUpperCase()})
            </SairaText>
          </Pressable>
          <SelectField
            label="Translate to"
            value={targetLanguage}
            values={LANGUAGES.map(([code]) => code)}
            labels={LANGUAGES.map(([, name]) => name)}
            onChange={setTargetLanguage}
            s={s}
          />
        </View>
      )}
      {renderInput("Enter text to translate…")}
      {renderError("translation")}
      {renderAction(
        mode === "detect" ? "Detect language" : "Translate",
        () => void generate(),
        "translation",
      )}
      {renderResult()}
    </>
  );
  const renderSentiment = () => (
    <>
      <SairaText style={s.body}>
        Results come directly from the backend sentiment endpoint.
      </SairaText>
      {renderInput("Enter text to analyze…")}
      {renderError("sentiment")}
      {renderAction("Analyze sentiment", () => void generate(), "sentiment")}
      {renderResult()}
    </>
  );

  const renderSummary = () => (
    <>
      <ScrollView horizontal contentContainerStyle={s.chips}>
        {[
          ["message", "Text"],
          ["conversation", "Conversation"],
          ["thread", "Thread digest"],
          ["daily", "Daily brief"],
          ["digest", "Productivity digest"],
        ].map(([id, title]) => (
          <Chip
            key={id}
            title={title}
            active={mode === id}
            onPress={() => {
              setMode(id);
              setResult(null);
              if (id === "daily" || id === "digest")
                void req
                  .run("summary", (signal) =>
                    id === "daily"
                      ? aiApi.dailyBrief(signal)
                      : aiApi.dailyDigest(signal),
                  )
                  .then(setResult)
                  .catch(() => {});
            }}
            s={s}
          />
        ))}
      </ScrollView>
      {mode !== "daily" && mode !== "digest" && (
        <>
          {renderInput(
            mode === "message"
              ? "Paste a message to summarize…"
              : "Paste conversation lines, one per message…",
          )}
          {renderError("summary")}
          {renderAction("Create summary", () => void generate(), "summary")}
        </>
      )}
      {renderResult()}
    </>
  );

  const renderProductivity = () => (
    <>
      <View style={s.rowBetween}>
        <SairaText style={s.cardTitle}>Tasks and reminders</SairaText>
        <Pressable
          onPress={() => void loadProductivity()}
          disabled={productivityRefreshing}
          accessibilityRole="button"
          accessibilityLabel="Refresh tasks and reminders"
          style={s.refreshButton}
        >
          {productivityRefreshing ? <ActivityIndicator size="small" color={p.primary} /> : <Ionicons name="refresh" size={18} color={p.primary} />}
        </Pressable>
      </View>
      {renderInput("Paste conversation text to find tasks or reminders…")}
      <View style={s.rowBetween}>
        {renderAction(
          "Extract tasks",
          () => void extractTasks(),
          "extractTasks",
        )}
        {renderAction(
          "Find reminders",
          () => void detectReminders(),
          "detectReminders",
        )}
      </View>
      <Pressable
        onPress={() => void suggestReminders()}
        disabled={Boolean(req.loading.suggestReminders)}
        style={[
          s.secondaryButton,
          req.loading.suggestReminders && { opacity: 0.65 },
        ]}
      >
        <SairaText style={s.link}>
          {req.loading.suggestReminders
            ? "Suggesting reminders..."
            : "Suggest AI reminders"}
        </SairaText>
      </Pressable>
      <Pressable
        onPress={() =>
          void runAi("calendar", (signal) =>
            aiApi.extractCalendar(
              {
                text: source,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                currentDateTime: new Date().toISOString(),
              },
              signal,
            ),
          )
        }
        style={s.secondaryButton}
      >
        <SairaText style={s.link}>Preview calendar event</SairaText>
      </Pressable>
      <SairaText style={s.muted}>
        Calendar extraction only returns a preview. This app has no calendar
        event creation API installed, so nothing is added automatically.
      </SairaText>
      {renderError("extractTasks")}
      {renderError("detectReminders")}
      {renderError("suggestReminders")}
      {renderError("calendar")}
      {renderError("tasks")}
      {renderError("reminders")}
      {renderError("pushKey")}
      {!!taskCandidates.length && (
        <View style={s.card}>
          <SairaText style={s.cardTitle}>Review extracted tasks</SairaText>
          {taskCandidates.map((task, i) => (
            <View key={`${task.title}-${i}`} style={s.rowBetween}>
              <SairaText style={[s.body, { flex: 1 }]}>
                {task.title}
                {task.dueText ? ` · ${task.dueText}` : ""}
              </SairaText>
              <Pressable onPress={() => void saveTask(task)}>
                <SairaText style={s.link}>Save</SairaText>
              </Pressable>
            </View>
          ))}
        </View>
      )}
      {!!reminderCandidates.length && (
        <View style={s.card}>
          <SairaText style={s.cardTitle}>Review reminder suggestions</SairaText>
          {reminderCandidates.map((reminder, i) => (
            <View key={`${reminder.remindAt}-${i}`} style={s.rowBetween}>
              <SairaText style={[s.body, { flex: 1 }]}>
                {reminder.title} ·{" "}
                {new Date(reminder.remindAt).toLocaleString()}
                {reminder.dateAssumed || reminder.timeAssumed
                  ? " · time/date assumed"
                  : ""}
              </SairaText>
              <Pressable onPress={() => void saveReminder(reminder)}>
                <SairaText style={s.link}>Schedule</SairaText>
              </Pressable>
            </View>
          ))}
        </View>
      )}
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Create task</SairaText>
        <Field
          label="Task title"
          value={newTaskTitle}
          onChange={setNewTaskTitle}
          s={s}
        />
        <Pressable
          onPress={() => void createManualTask()}
          style={s.secondaryButton}
        >
          <SairaText style={s.link}>Save task</SairaText>
        </Pressable>
      </View>
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Saved tasks</SairaText>
        {req.loading.tasks && tasks.length === 0 ? <ActivityIndicator color={p.primary} /> : tasks.length ? (
          tasks.map((task) => (
            <View key={task._id} style={s.taskCard}>
              <View style={s.taskMainRow}>
              <Pressable
                onPress={() =>
                  void updateTask(
                    task,
                    ["done", "completed"].includes(task.status || "")
                      ? "open"
                      : "done",
                  )
                }
                style={{ flex: 1 }}
              >
                <SairaText style={s.taskTitle} numberOfLines={2}>
                  {["done", "completed"].includes(task.status || "")
                    ? "✓ "
                    : "○ "}
                  {task.title}
                </SairaText>
                <SairaText style={s.muted} numberOfLines={1}>
                  {(["done", "completed"].includes(task.status || "") ? "Completed" : task.status || "Open") + (task.priority ? ` · ${task.priority} priority` : "") + (formatAiDate(task.dueAt || task.dueDate) ? ` · Due ${formatAiDate(task.dueAt || task.dueDate)}` : "")}
                </SairaText>
              </Pressable>
              <Pressable
                onPress={() => {
                  setTaskEditId(task._id);
                  setTaskEditTitle(task.title);
                }}
              >
                <Ionicons name="create-outline" size={18} color={p.primary} />
              </Pressable>
              <Pressable onPress={() => removeTask(task)}>
                <Ionicons name="trash-outline" size={17} color={p.danger} />
              </Pressable>
              </View>
              {task.description && task.description.length <= 180 && !/[\n\r]/.test(task.description) ? <SairaText style={s.body} numberOfLines={2}>{task.description}</SairaText> : null}
              {taskEditId === task._id && (
                <View>
                  <Field
                    label="Edit task title"
                    value={taskEditTitle}
                    onChange={setTaskEditTitle}
                    s={s}
                  />
                  <Pressable onPress={() => void saveTaskEdit()}>
                    <SairaText style={s.link}>Save edit</SairaText>
                  </Pressable>
                </View>
              )}
            </View>
          ))
        ) : req.errors.tasks ? (
          <SairaText style={s.errorText}>{req.errors.tasks}</SairaText>
        ) : (
          <SairaText style={s.muted}>
            No tasks returned by the server.
          </SairaText>
        )}
      </View>
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Create reminder</SairaText>
        <Field
          label="Title"
          value={newReminderTitle}
          onChange={setNewReminderTitle}
          s={s}
        />
        <Field
          label="Future date and time (ISO 8601)"
          value={newReminderAt}
          onChange={setNewReminderAt}
          s={s}
        />
        <Pressable
          onPress={() => void createManualReminder()}
          style={s.secondaryButton}
        >
          <SairaText style={s.link}>Schedule reminder</SairaText>
        </Pressable>
      </View>
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Reminders</SairaText>
        <ScrollView horizontal contentContainerStyle={s.chips}>
          {(
            [
              ["all", "All"],
              ["upcoming", "Upcoming"],
              ["overdue", "Overdue"],
              ["completed", "Completed"],
            ] as const
          ).map(([id, title]) => (
            <Chip
              key={id}
              title={title}
              active={reminderView === id}
              onPress={() => setReminderView(id)}
              s={s}
            />
          ))}
        </ScrollView>
        {req.loading.reminders && reminders.length === 0 ? <ActivityIndicator color={p.primary} /> : reminders.length ? (
          reminders.map((reminder) => (
            <View key={reminder._id} style={s.taskCard}>
              <View style={s.taskMainRow}>
              <View style={{ flex: 1 }}>
                <SairaText style={s.taskTitle} numberOfLines={2}>
                  {reminder.title}
                </SairaText>
                <SairaText style={s.muted} numberOfLines={1}>
                  {formatAiDate(reminder.remindAt) || "No scheduled time"} · {reminder.status || "scheduled"}
                </SairaText>
              </View>
              {!["completed", "dismissed"].includes(reminder.status) && (
                <Pressable
                  onPress={() =>
                    void req
                      .run(`snooze-${reminder._id}`, () =>
                        aiApi.reminderAction(reminder._id, "snooze", {
                          preset: "10m",
                        }),
                      )
                      .then(loadProductivity)
                      .catch(() => {})
                  }
                >
                  <SairaText style={s.link}>Snooze</SairaText>
                </Pressable>
              )}
              {!["completed", "dismissed"].includes(reminder.status) && (
                <Pressable
                  onPress={() =>
                    void req
                      .run(`completeReminder-${reminder._id}`, () =>
                        aiApi.reminderAction(reminder._id, "complete"),
                      )
                      .then(loadProductivity)
                      .catch(() => {})
                  }
                >
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={19}
                    color={p.primary}
                  />
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  setReminderEditId(reminder._id);
                  setReminderEditTitle(reminder.title);
                  setReminderEditAt(reminder.remindAt || "");
                }}
              >
                <Ionicons name="create-outline" size={18} color={p.primary} />
              </Pressable>
              <Pressable onPress={() => deleteReminder(reminder)}>
                <Ionicons name="trash-outline" size={17} color={p.danger} />
              </Pressable>
              </View>
              {reminderEditId === reminder._id && (
                <View style={{ flex: 1 }}>
                  <Field
                    label="Reminder title"
                    value={reminderEditTitle}
                    onChange={setReminderEditTitle}
                    s={s}
                  />
                  <Field
                    label="Date and time (ISO 8601)"
                    value={reminderEditAt}
                    onChange={setReminderEditAt}
                    s={s}
                  />
                  <Pressable onPress={() => void saveReminderEdit()}>
                    <SairaText style={s.link}>Save reminder</SairaText>
                  </Pressable>
                </View>
              )}
            </View>
          ))
        ) : req.errors.reminders ? (
          <SairaText style={s.errorText}>{req.errors.reminders}</SairaText>
        ) : (
          <SairaText style={s.muted}>
            {reminderView === "all"
              ? "No reminders scheduled."
              : `No ${reminderView} reminders.`}
          </SairaText>
        )}
      </View>
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Push notifications</SairaText>
        <SairaText style={s.body}>
          Backend VAPID public key: {pushPublicKey || "not configured"}
        </SairaText>
        <SairaText style={s.muted}>
          This is a Web Push key. The project has no Expo push registration
          endpoint, so it is not used to register this device.
        </SairaText>
      </View>
      {renderResult()}
    </>
  );

  const renderGroups = () => (
    <>
      <ScrollView horizontal contentContainerStyle={s.chips}>
        {[
          ["assistant", "Community Q&A"],
          ["announcement", "Announcement"],
          ["summary", "Group summary"],
          ["topics", "Topics"],
        ].map(([id, title]) => (
          <Chip
            key={id}
            title={title}
            active={groupTool === id}
            onPress={() => {
              setGroupTool(id as typeof groupTool);
              setResult(null);
              if (id === "topics") setTopics([]);
            }}
            s={s}
          />
        ))}
      </ScrollView>
      {groupTool !== "topics" && (
        <>
          {renderInput(
            groupTool === "assistant"
              ? "Ask a community question…"
              : groupTool === "announcement"
                ? "Announcement topic…"
                : "Paste group messages, one per line…",
          )}
          {groupTool === "announcement" && (
            <Field
              label="Key points (one per line)"
              value={announcementPoints}
              onChange={setAnnouncementPoints}
              s={s}
            />
          )}
          {renderError("groups")}
          {renderAction("Generate", () => void generate(), "groups")}
        </>
      )}
      {groupTool === "topics" && (
        <>
          {renderInput("Paste recent group messages or context…")}
          {renderError("groups")}
          {renderAction("Suggest topics", () => void generate(), "groups")}
          <View style={s.card}>
            {topics.length ? topics.map((topic, i) => (
              <SairaText key={i} style={s.body}>{jsonText(topic)}</SairaText>
            )) : <SairaText style={s.muted}>No group topics yet. Add context and request suggestions.</SairaText>}
          </View>
        </>
      )}
      {renderResult()}
    </>
  );

  const renderMemory = () => (
    <>
      {renderError("memory")}
      <View style={s.card}>
        <SairaText style={s.cardTitle}>AI memory & privacy</SairaText>
        <SairaText style={s.body}>
          Saved memory and chatbot history are separate. Changes apply after the
          server confirms them.
        </SairaText>
        <View style={s.rowBetween}>
          <SairaText style={s.body}>
            Memory {memory?.memoryEnabled ? "on" : "off"}
          </SairaText>
          <Pressable
            onPress={() => void setMemoryEnabled(!memory?.memoryEnabled)}
            style={s.secondaryButton}
          >
            <SairaText style={s.link}>
              {memory?.memoryEnabled ? "Turn off" : "Turn on"}
            </SairaText>
          </Pressable>
        </View>
        {memory?.counts && (
          <SairaText style={s.muted}>
            Conversations {memory.counts.conversations || 0} · Memory items{" "}
            {memory.counts.memoryItems || 0}
          </SairaText>
        )}
        <Pressable onPress={clearAiHistory} style={s.secondaryButton}>
          <SairaText style={s.link}>Clear AI conversation history</SairaText>
        </Pressable>
        <SairaText style={s.muted}>
          This history-only action preserves saved memory items. The separate
          permanent purge below lets you choose data categories.
        </SairaText>
      </View>
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Personalization</SairaText>
        <Field
          label="Preferred style"
          value={preferences.preferredStyle || "friendly"}
          onChange={(value: string) =>
            setPreferences((x: any) => ({ ...x, preferredStyle: value }))
          }
          s={s}
        />
        <Field
          label="Default language"
          value={preferences.defaultLanguage || "en"}
          onChange={(value: string) =>
            setPreferences((x: any) => ({ ...x, defaultLanguage: value }))
          }
          s={s}
        />
        <Field
          label="Custom persona"
          value={preferences.customPersona || ""}
          onChange={(value: string) =>
            setPreferences((x: any) => ({ ...x, customPersona: value }))
          }
          s={s}
        />
        <Pressable
          onPress={() =>
            setPreferences((x: any) => ({
              ...x,
              optOutPersonalization: !x.optOutPersonalization,
            }))
          }
          style={s.rowBetween}
        >
          <SairaText style={s.body}>Opt out of personalization</SairaText>
          <Ionicons
            name={
              preferences.optOutPersonalization ? "checkbox" : "square-outline"
            }
            size={20}
            color={p.primary}
          />
        </Pressable>
        <Pressable
          onPress={() =>
            void req
              .run("preferences", () =>
                aiApi.updatePersonalization({
                  preferredStyle: preferences.preferredStyle,
                  defaultLanguage: preferences.defaultLanguage,
                  customPersona: preferences.customPersona,
                  optOutPersonalization: Boolean(
                    preferences.optOutPersonalization,
                  ),
                }),
              )
              .then(() =>
                Alert.alert("Saved", "Personalization settings were saved."),
              )
              .catch(() => {})
          }
          style={s.secondaryButton}
        >
          <SairaText style={s.link}>Save preferences</SairaText>
        </Pressable>
        <Pressable
          onPress={() =>
            void req
              .run("insights", (signal) => aiApi.insights(signal))
              .then(setResult)
              .catch(() => {})
          }
          style={s.secondaryButton}
        >
          <SairaText style={s.link}>Load personalization insights</SairaText>
        </Pressable>
        {renderError("preferences")}
        {renderError("insights")}
      </View>
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Saved memory items</SairaText>
        {memory?.memories?.map((item) => (
          <View key={item._id} style={s.rowBetween}>
            <View style={{ flex: 1 }}>
              <SairaText style={s.body}>{item.key}</SairaText>
              <SairaText style={s.muted}>{item.value}</SairaText>
            </View>
            <Pressable onPress={() => deleteMemory(item._id, item.key)}>
              <Ionicons name="trash-outline" size={18} color={p.danger} />
            </Pressable>
          </View>
        ))}
        <Field
          label="Memory key (100 characters max)"
          value={memoryKey}
          onChange={setMemoryKey}
          s={s}
        />
        <Field
          label="Memory value (500 characters max)"
          value={memoryValue}
          onChange={setMemoryValue}
          s={s}
        />
        <Pressable onPress={() => void addMemory()} style={s.secondaryButton}>
          <SairaText style={s.link}>Save memory item</SairaText>
        </Pressable>
        <Pressable
          onPress={() => void exportMemory()}
          style={s.secondaryButton}
        >
          <SairaText style={s.link}>Export AI data</SairaText>
        </Pressable>
      </View>
      <View style={s.card}>
        <SairaText style={s.cardTitle}>Data purge controls</SairaText>
        {Object.entries(purgeOptions).map(([key, enabled]) =>
          key === "embeddings" ? (
            <View key={key} style={s.rowBetween}>
              <SairaText style={s.body}>Search embeddings</SairaText>
              <SairaText style={s.muted}>
                No server-side embeddings are stored
              </SairaText>
            </View>
          ) : (
            <Pressable
              key={key}
              onPress={() =>
                setPurgeOptions((x) => ({ ...x, [key]: !enabled }))
              }
              style={s.rowBetween}
            >
              <SairaText style={s.body}>
                {key === "history"
                  ? "AI conversation history"
                  : key === "memory"
                    ? "Saved AI memory"
                    : "AI tasks and reminders"}
              </SairaText>
              <Ionicons
                name={enabled ? "checkbox" : "square-outline"}
                size={20}
                color={p.primary}
              />
            </Pressable>
          ),
        )}
        <Pressable onPress={purge} style={s.dangerButton}>
          <SairaText style={{ color: p.danger, fontFamily: fonts.bold }}>
            Permanently delete selected data
          </SairaText>
        </Pressable>
      </View>
      {renderResult()}
    </>
  );

  const renderSecurity = () => (
    <>
      <SairaText style={s.muted}>
        These checks inspect only the text you submit here. Chatty cannot send
        or scan message content protected by end-to-end encryption.
      </SairaText>
      <ScrollView horizontal contentContainerStyle={s.chips}>
        {[
          ["spam", "Spam"],
          ["phishing", "Phishing"],
          ["privacy", "Privacy"],
          ["moderate", "Moderation"],
        ].map(([id, title]) => (
          <Chip
            key={id}
            title={title}
            active={securityTool === id}
            onPress={() => {
              setSecurityTool(id as typeof securityTool);
              setResult(null);
            }}
            s={s}
          />
        ))}
      </ScrollView>
      {renderInput("Paste a message or text to check…")}
      {renderError("security")}
      {renderAction("Run security check", () => void generate(), "security")}
      {renderResult()}
    </>
  );

  const renderVoice = () => (
    <>
      <ScrollView horizontal contentContainerStyle={s.chips}>
        {[
          ["transcribe", "Transcribe audio URL"],
          ["speech", "Text to speech"],
          ["summarize", "Summarize transcript"],
        ].map(([id, title]) => (
          <Chip
            key={id}
            title={title}
            active={voice === id}
            onPress={() => {
              setVoice(id as typeof voice);
              setResult(null);
            }}
            s={s}
          />
        ))}
      </ScrollView>
      {voice === "transcribe" && (
        <>
          <Field
            label="Local audio file URI"
            value={voiceUrl}
            onChange={setVoiceUrl}
            s={s}
          />
          <Field
            label="Audio file name"
            value={voiceFileName}
            onChange={setVoiceFileName}
            s={s}
          />
          <Field
            label="Audio MIME type"
            value={voiceMimeType}
            onChange={setVoiceMimeType}
            s={s}
          />
          <SairaText style={s.body}>
            Audio is sent as a multipart file upload. Accepted formats are AAC,
            M4A, MP3, OGG, OPUS, WAV, and WebM; maximum size is 20 MB. Remote
            URLs are not fetched by the server.
          </SairaText>
        </>
      )}
      {voice === "speech"
        ? renderInput("Text to speak…")
        : voice === "summarize"
          ? renderInput("Paste voice transcript…")
          : null}
      {renderError("voice")}
      {renderAction(
        voice === "speech"
          ? "Generate speech"
          : voice === "summarize"
            ? "Summarize"
            : "Transcribe",
        () => void generate(),
        "voice",
      )}
      {renderResult()}
      {typeof (result as any)?.audioBase64 === "string" && (
        <AudioPreview uri={`data:${(result as any).mimeType || "audio/wav"};base64,${(result as any).audioBase64}`} p={p} />
      )}
    </>
  );

  const renderCalling = () => (
    <>
      <SairaText style={s.muted}>
        Calling tools process transcript text you provide. They are not
        connected to the live WebRTC audio stream.
      </SairaText>
      <ScrollView horizontal contentContainerStyle={s.chips}>
        {[
          ["caption", "Caption chunk"],
          ["summary", "Call summary"],
          ["minutes", "Meeting minutes"],
          ["noise", "Noise profile"],
        ].map(([id, title]) => (
          <Chip
            key={id}
            title={title}
            active={callingTool === id}
            onPress={() => {
              setCallingTool(id as typeof callingTool);
              setResult(null);
              if (id === "noise")
                void req
                  .run("noiseProfile", (signal) => aiApi.noiseProfile(signal))
                  .then(setResult)
                  .catch(() => {});
            }}
            s={s}
          />
        ))}
      </ScrollView>
      <View style={s.error}>
        <SairaText style={s.errorText}>
          Backend audit: caption, call summary, and meeting-minutes routes
          currently return static placeholder data. They are not connected to
          this app’s WebRTC audio stream. Noise profile returns fixed
          constraints. Results below are labeled as backend output, not verified
          live AI.
        </SairaText>
      </View>
      {callingTool !== "noise" && (
        <>
          {renderInput(
            callingTool === "caption"
              ? "Paste a transcript segment…"
              : "Paste call transcript…",
          )}
          {renderError("calling")}
          {renderAction(
            callingTool === "caption"
              ? "Send caption chunk"
              : callingTool === "minutes"
                ? "Request meeting minutes"
                : "Summarize call",
            () => void generate(),
            "calling",
          )}
        </>
      )}
      {renderError("noiseProfile")}
      {renderResult()}
    </>
  );

  const renderUsage = () => (
    <>
      {renderError("usage")}
      {req.loading.usage ? (
        <ActivityIndicator color={p.primary} />
      ) : result ? (
        <View style={s.card}>
          <SairaText style={s.cardTitle}>AI usage from server</SairaText>
          <SairaText selectable style={s.resultText}>
            {jsonText(result)}
          </SairaText>
          <SairaText style={s.muted}>
            Quota fields are shown as returned by the backend; no plan or limit
            values are inferred.
          </SairaText>
        </View>
      ) : (
        <Empty text="No AI usage data returned." s={s} />
      )}
      <Pressable onPress={() => void loadUsage()} style={s.secondaryButton}>
        <SairaText style={s.link}>Refresh usage</SairaText>
      </Pressable>
    </>
  );
  const renderSearch = () => (
    <>
      <SairaText style={s.body}>
        The web search tool indexes decrypted chat content locally in the
        browser. No equivalent server AI-search route exists. Paste text from a
        conversation and a phrase to search within it on-device.
      </SairaText>
      {renderInput("Search phrase…", 250)}
      <Field
        label="Conversation text (one message per line)"
        value={searchCorpus}
        onChange={setSearchCorpus}
        s={s}
      />
      <Pressable onPress={() => void generate()} style={s.secondaryButton}>
        <SairaText style={s.link}>Search local text</SairaText>
      </Pressable>
      {renderResult()}
    </>
  );

  const renderer: Record<Tab, () => React.ReactNode> = {
    assistant: renderAssistant,
    public: renderPublicChatbot,
    writing: renderWriting,
    translation: renderTranslation,
    sentiment: renderSentiment,
    summary: renderSummary,
    productivity: renderProductivity,
    groups: renderGroups,
    memory: renderMemory,
    security: renderSecurity,
    voice: renderVoice,
    calling: renderCalling,
    usage: renderUsage,
    search: renderSearch,
  };
  return (
    <Screen>
      <ScreenTop
        title="Chatty AI Studio"
        subtitle="Assistant, writing, productivity & privacy tools"
        scrolled={false}
        actions={
          <Pressable
            onPress={goBack}
            accessibilityRole="button"
            accessibilityLabel="Close AI Studio"
            style={s.close}
          >
            <Ionicons name="close" size={19} color={p.text} />
          </Pressable>
        }
      />
      <ScrollView
        horizontal
        style={s.tabRailScroll}
        showsHorizontalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={s.tabRail}
      >
        {TABS.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === item.id }}
            onPress={() => {
              setTab(item.id);
              setResult(null);
            }}
            style={[s.tab, tab === item.id && s.tabOn]}
          >
            <Ionicons
              name={item.icon}
              size={15}
              color={tab === item.id ? p.onPrimary : p.primary}
            />
            <SairaText
              style={[s.tabText, tab === item.id && { color: p.onPrimary }]}
            >
              {item.title}
            </SairaText>
          </Pressable>
        ))}
      </ScrollView>
      <KeyboardAvoidingView
        style={s.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 88 : 0}
      >
        <ScrollView
          key={tab}
          ref={contentScrollRef}
          style={s.flex}
          contentContainerStyle={[s.content, { paddingBottom: Math.max(36, insets.bottom + 24) }]}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
        >
          {renderer[tab]()}
        </ScrollView>
      </KeyboardAvoidingView>
      <Modal
        visible={purgeConfirmOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPurgeConfirmOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: alpha(p.text, 0.55),
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View style={s.card}>
            <SairaText style={s.cardTitle}>
              Confirm permanent deletion
            </SairaText>
            <SairaText style={s.body}>
              Type DELETE to confirm the selected AI data purge. Usage totals
              are retained by the backend.
            </SairaText>
            <SairaTextInput
              value={purgeConfirmation}
              onChangeText={setPurgeConfirmation}
              autoCapitalize="characters"
              style={s.fieldInput}
              placeholder="DELETE"
              placeholderTextColor={p.muted}
            />
            <View style={s.rowBetween}>
              <Pressable
                onPress={() => setPurgeConfirmOpen(false)}
                style={s.secondaryButton}
              >
                <SairaText style={s.link}>Cancel</SairaText>
              </Pressable>
              <Pressable
                disabled={purgeConfirmation !== "DELETE"}
                onPress={() => void confirmPurge()}
                style={[
                  s.dangerButton,
                  purgeConfirmation !== "DELETE" && { opacity: 0.45 },
                ]}
              >
                <SairaText style={{ color: p.danger, fontFamily: fonts.bold }}>
                  Delete selected
                </SairaText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function Chip({
  title,
  active,
  onPress,
  s,
}: {
  title: string;
  active: boolean;
  onPress: () => void;
  s: any;
}) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.chipActive]}>
      <SairaText style={[s.chipText, active && s.chipTextActive]}>
        {title}
      </SairaText>
    </Pressable>
  );
}
function AudioPreview({ uri, p }: { uri: string; p: any }) {
  const validUri = (() => {
    try {
      const parsed = new URL(uri);
      return parsed.protocol === "https:" || parsed.protocol === "http:" || (parsed.protocol === "data:" && parsed.pathname.startsWith("audio/"));
    } catch {
      return false;
    }
  })();
  const player = useVideoPlayer(validUri ? uri : null, (instance) => {
    instance.loop = false;
    instance.audioMixingMode = "auto";
  });
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const playingSub = player.addListener("playingChange", (event) =>
      setPlaying(event.isPlaying),
    );
    const statusSub = player.addListener("statusChange", (event) => {
      if (event.status === "error")
        setError(event.error?.message || "Audio could not be played.");
    });
    const endSub = player.addListener("playToEnd", () => {
      player.pause();
      player.seekBy(-player.currentTime);
    });
    return () => {
      playingSub.remove();
      statusSub.remove();
      endSub.remove();
      player.pause();
    };
  }, [player]);
  return (
    <View
      style={{
        padding: 12,
        borderRadius: RADIUS.global,
        backgroundColor: p.surface,
        gap: 8,
      }}
    >
      <SairaText style={{ color: p.text, fontFamily: fonts.bold }}>
        Audio playback
      </SairaText>
      {!validUri && (
        <SairaText style={{ color: p.danger }}>
          The server returned an invalid audio source.
        </SairaText>
      )}
      {error ? (
        <SairaText style={{ color: p.danger }}>{error}</SairaText>
      ) : null}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Pressable
          disabled={!validUri}
          onPress={() => {
            setError("");
            if (playing) player.pause();
            else player.play();
          }}
          accessibilityRole="button"
          style={{ padding: 10 }}
        >
          <Ionicons
            name={playing ? "pause" : "play"}
            size={20}
            color={validUri ? p.primary : p.muted}
          />
        </Pressable>
        <Pressable
          disabled={!validUri}
          onPress={() => {
            player.pause();
            player.seekBy(-player.currentTime);
          }}
          accessibilityRole="button"
          style={{ padding: 10 }}
        >
          <Ionicons
            name="stop"
            size={20}
            color={validUri ? p.primary : p.muted}
          />
        </Pressable>
      </View>
    </View>
  );
}
function Field({
  label,
  value,
  onChange,
  s,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  s: any;
}) {
  const p = usePalette();
  return (
    <View style={s.field}>
      <SairaText style={s.label}>{label}</SairaText>
      <SairaTextInput
        value={value}
        onChangeText={onChange}
        style={s.fieldInput}
        placeholderTextColor={p.muted}
      />
    </View>
  );
}
function SelectField({
  label,
  value,
  values,
  labels,
  onChange,
  s,
}: {
  label: string;
  value: string;
  values: string[];
  labels?: string[];
  onChange: (value: string) => void;
  s: any;
}) {
  return (
    <View style={{ flex: 1 }}>
      <SairaText style={s.label}>{label}</SairaText>
      <ScrollView horizontal contentContainerStyle={s.chips}>
        {values.map((item, index) => (
          <Chip
            key={item}
            title={labels?.[index] || item}
            active={value === item}
            onPress={() => onChange(item)}
            s={s}
          />
        ))}
      </ScrollView>
    </View>
  );
}
function Empty({ text, s }: { text: string; s: any }) {
  const p = usePalette();
  return (
    <View style={s.empty}>
      <Ionicons name="sparkles-outline" size={25} color={p.muted} />
      <SairaText style={s.muted}>{text}</SairaText>
    </View>
  );
}
function styles(p: any) {
  return StyleSheet.create({
    flex: { flex: 1 },
    close: { padding: 8, borderRadius: RADIUS.global, backgroundColor: p.surface },
    tabRailScroll: { flexGrow: 0 },
    tabRail: { gap: 8, paddingHorizontal: space.screen, paddingBottom: 10 },
    tab: {
      width: 88,
      height: 62,
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      padding: 7,
      borderRadius: RADIUS.global,
      backgroundColor: p.surface,
    },
    tabOn: { backgroundColor: p.primary },
    tabText: { color: p.text2, fontSize: 10, fontFamily: fonts.semiBold, textAlign: "center" },
    content: { paddingHorizontal: space.screen, paddingBottom: 36, gap: 12 },
    chips: { gap: 7, alignItems: "center" },
    chip: {
      borderRadius: RADIUS.global,
      paddingVertical: 8,
      paddingHorizontal: 11,
      backgroundColor: p.surface,
    },
    chipActive: { backgroundColor: alpha(p.primary, 0.14) },
    chipText: { color: p.text2, fontSize: 11 },
    chipTextActive: { color: p.primary },
    input: {
      minHeight: 105,
      maxHeight: 210,
      borderRadius: RADIUS.global,
      padding: 12,
      color: p.text,
      backgroundColor: p.surface,
      textAlignVertical: "top",
    },
    counter: { alignSelf: "flex-end", color: p.muted, fontSize: 10 },
    primaryButton: {
      minHeight: 43,
      flex: 1,
      flexDirection: "row",
      gap: 7,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 13,
      borderRadius: RADIUS.global,
      backgroundColor: p.primary,
    },
    primaryText: { color: p.onPrimary, fontFamily: fonts.bold, fontSize: 12 },
    secondaryButton: {
      minHeight: 40,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.line,
    },
    dangerButton: {
      minHeight: 42,
      alignItems: "center",
      justifyContent: "center",
      padding: 10,
      borderWidth: 1,
      borderColor: p.danger,
      borderRadius: RADIUS.global,
    },
    link: { color: p.primary, fontSize: 12, fontFamily: fonts.semiBold },
    label: { color: p.text2, fontSize: 11, marginBottom: 5 },
    field: { gap: 3 },
    fieldInput: {
      borderRadius: RADIUS.global,
      padding: 10,
      color: p.text,
      backgroundColor: p.surface,
      minHeight: 40,
    },
    card: {
      padding: 13,
      borderRadius: RADIUS.global,
      gap: 9,
      backgroundColor: p.card,
      borderColor: p.line,
      borderWidth: 1,
    },
    cardTitle: { color: p.text, fontSize: 14, fontFamily: fonts.bold },
    body: { color: p.text2, fontSize: 12, lineHeight: 18 },
    muted: { color: p.muted, fontSize: 11, lineHeight: 16 },
    resultCard: {
      padding: 13,
      borderRadius: RADIUS.global,
      gap: 10,
      backgroundColor: p.card,
      borderColor: p.line,
      borderWidth: 1,
    },
    resultText: { color: p.text, fontSize: 12, lineHeight: 18 },
    rowBetween: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 9,
    },
    error: {
      borderRadius: RADIUS.global,
      borderWidth: 1,
      borderColor: p.danger,
      backgroundColor: p.dangerBg,
      padding: 10,
      gap: 6,
    },
    errorText: { color: p.danger, fontSize: 11, flex: 1 },
    chatList: { gap: 9, paddingVertical: 10 },
    message: { maxWidth: "90%", padding: 10, borderRadius: RADIUS.global, gap: 5 },
    userMessage: { alignSelf: "flex-end", backgroundColor: alpha(p.primary, 0.16) },
    assistantMessage: { alignSelf: "flex-start", backgroundColor: p.surface },
    messageText: { color: p.text, fontSize: 12, lineHeight: 18 },
    empty: {
      minHeight: 140,
      alignItems: "center",
      justifyContent: "center",
      gap: 9,
      padding: 20,
    },
    composer: { gap: 7, paddingTop: 8 },
    sendButton: {
      alignSelf: "flex-end",
      width: 40,
      height: 40,
      borderRadius: RADIUS.global,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: p.primary,
    },
    smallButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      padding: 6,
    },
    refreshButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.full },
    taskCard: { padding: 10, borderRadius: RADIUS.global, gap: 7, backgroundColor: p.surface, borderWidth: 1, borderColor: p.line },
    taskMainRow: { flexDirection: "row", alignItems: "center", gap: 9 },
    taskTitle: { color: p.text, fontSize: 13, lineHeight: 18, fontFamily: fonts.semiBold },
  });
}
