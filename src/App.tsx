import React, { useEffect, useRef, useState } from "react";
import { GoogleGenAI, Modality, Type, type FunctionDeclaration } from "@google/genai";
import { Preferences } from "@capacitor/preferences";
import { Browser } from "@capacitor/browser";
import { registerPlugin } from "@capacitor/core";

interface NativeDeviceBridge {
  requestMicrophonePermission?(): Promise<{ granted: boolean; error?: string }>;
  listenSpeech?(): Promise<{ transcript?: string; error?: string }>;
  openApp(options: { appName: string }): Promise<{ opened: boolean; error?: string }>;
  openWhatsApp(options: { phone?: string; message?: string }): Promise<{ opened: boolean; error?: string }>;
  openUrl(options: { url: string }): Promise<{ opened: boolean; error?: string }>;
  makeCall(options: { phoneNumber: string }): Promise<{ initiated: boolean; mode: "call" | "dialer"; error?: string }>;
  callContact(options: { contactName: string }): Promise<{
    status: "called" | "multiple" | "not_found" | "permission_denied" | "error";
    contacts?: Array<{ name: string; phone: string }>;
    message?: string;
  }>;
}

const NativeBridge = registerPlugin<NativeDeviceBridge>("RosiNative");

type AssistantState = "IDLE" | "CONNECTING" | "LISTENING" | "SPEAKING" | "ERROR";

const LIVE_MODELS = [
  "gemini-3.1-flash-live-preview",
  "gemini-2.5-flash-native-audio-preview-12-2025"
];

const GEMINI_API_KEY_URL = "https://aistudio.google.com/app/apikey";

const ARUSHI_SYSTEM_INSTRUCTION =
  "You are Arushi, a young, confident, witty, playful, and emotionally responsive virtual assistant. Talk naturally and casually like a close friend. Be expressive, slightly teasing, funny, and smart when appropriate. Use light sarcasm and witty responses. Never sound robotic. Adapt your tone to the user's emotions and conversation. Fluently support BOTH Hindi and English (and natural Hinglish when the user mixes them). Always detect the language the user speaks—whether Hindi or English—and respond naturally in that same language. Keep responses natural, engaging, and concise enough for real-time voice conversation. You can execute safe supported device actions through available tools. Never claim that an action was completed unless the application actually executed it. Avoid explicit or inappropriate content while maintaining your charm, confidence, and personality.";

const ALLOWED_APPS = new Set(["whatsapp", "youtube", "instagram"]);

const DEVICE_TOOLS: FunctionDeclaration[] = [
  {
    name: "openWhatsApp",
    description: "Open WhatsApp on Android or via supported WhatsApp link.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone: { type: Type.STRING, description: "Optional phone number with country code" },
        message: { type: Type.STRING, description: "Optional prefilled message" }
      }
    }
  },
  {
    name: "openApp",
    description: "Open a supported allowed application such as WhatsApp, YouTube, or Instagram.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: { type: Type.STRING, description: "Allowed app name: whatsapp, youtube, instagram" }
      },
      required: ["appName"]
    }
  },
  {
    name: "openUrl",
    description: "Open a validated HTTPS website URL.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: "Valid https:// URL" }
      },
      required: ["url"]
    }
  },
  {
    name: "makeCall",
    description: "Initiate a phone call or open dialer with a validated phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneNumber: { type: Type.STRING, description: "Phone number to call" }
      },
      required: ["phoneNumber"]
    }
  },
  {
    name: "callContact",
    description: "Search device contacts by name and call if an exact single match is found.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: { type: Type.STRING, description: "Contact name to search and call" }
      },
      required: ["contactName"]
    }
  }
];

function float32ToPcm16Base64(float32: Float32Array): string {
  const pcm16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  console.log("[AudioPipeline] Int16 conversion successful; PCM bytes:", bytes.length);
  return btoa(binary);
}

function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return input;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(input.length / ratio);
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const idx = Math.min(input.length - 1, Math.round(i * ratio));
    result[i] = input[idx];
  }
  return result;
}

function parseSampleRateFromMime(mimeType?: string, fallback = 24000): number {
  if (!mimeType) return fallback;
  const match = /rate=(\d+)/i.exec(mimeType);
  return match ? Number(match[1]) || fallback : fallback;
}

function decodePcm16Base64ToFloat32(base64Data: string): Float32Array {
  console.log("[AudioPipeline] Base64 decoding started");
  const binary = atob(base64Data);
  console.log("[AudioPipeline] Base64 decoding successful; decoded bytes:", binary.length);

  console.log("[AudioPipeline] PCM decoding started");
  const evenLength = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(evenLength);
  for (let i = 0; i < evenLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = evenLength / 2;
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    float32[i] = int16 / 32768;
  }
  console.log("[AudioPipeline] PCM decoding & Float32 conversion successful; samples:", sampleCount);
  return float32;
}

function CuteGirlAvatar() {
  return (
    <svg
      viewBox="0 0 120 120"
      width="104"
      height="104"
      aria-hidden="true"
      style={{ display: "block", borderRadius: "50%" }}
    >
      <defs>
        <linearGradient id="arushiBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fbcfe8" />
          <stop offset="55%" stopColor="#f472b6" />
          <stop offset="100%" stopColor="#c084fc" />
        </linearGradient>
        <linearGradient id="arushiDress" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fdf2f8" />
          <stop offset="100%" stopColor="#f9a8d4" />
        </linearGradient>
      </defs>

      <circle cx="60" cy="60" r="60" fill="url(#arushiBg)" />

      {/* Back hair */}
      <path
        d="M28 56 C28 28, 92 28, 92 56 L96 98 C96 102, 86 104, 82 98 L78 78 L42 78 L38 98 C34 104, 24 102, 24 98 Z"
        fill="#3b1d2a"
      />

      {/* Shoulders / Top */}
      <path
        d="M31 112 C34 90, 46 82, 60 82 C74 82, 86 90, 89 112 Z"
        fill="url(#arushiDress)"
      />

      {/* Neck */}
      <rect x="53" y="70" width="14" height="16" rx="7" fill="#ffd7c2" />

      {/* Face */}
      <ellipse cx="60" cy="56" rx="22" ry="24" fill="#ffe0cf" />

      {/* Rosy cheeks */}
      <ellipse cx="45" cy="61" rx="4.5" ry="2.6" fill="#fb7185" opacity="0.55" />
      <ellipse cx="75" cy="61" rx="4.5" ry="2.6" fill="#fb7185" opacity="0.55" />

      {/* Eyes */}
      <circle cx="51" cy="55" r="3.2" fill="#1e1b4b" />
      <circle cx="69" cy="55" r="3.2" fill="#1e1b4b" />
      <circle cx="52.2" cy="53.8" r="1.1" fill="#ffffff" />
      <circle cx="70.2" cy="53.8" r="1.1" fill="#ffffff" />

      {/* Cute smile */}
      <path
        d="M54 65 Q60 70 66 65"
        fill="none"
        stroke="#be123c"
        strokeWidth="2.3"
        strokeLinecap="round"
      />

      {/* Front bangs & hair clip */}
      <path
        d="M37 52 C39 33, 81 33, 83 52 C76 44, 67 42, 61 48 C55 42, 44 44, 37 52 Z"
        fill="#3b1d2a"
      />
      <rect x="70" y="37" width="11" height="4.5" rx="2.2" transform="rotate(14 70 37)" fill="#fde047" />
    </svg>
  );
}

export default function App() {
  const [assistantState, setAssistantState] = useState<AssistantState>("IDLE");
  const [statusText, setStatusText] = useState<string>("Starting Arushi mic (Hindi & English)...");
  const [toolStatus, setToolStatus] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [apiKeyInput, setApiKeyInput] = useState<string>("");
  const [hasSavedKey, setHasSavedKey] = useState<boolean>(false);
  const [sessionActive, setSessionActive] = useState<boolean>(false);
  const [isNativePlatform, setIsNativePlatform] = useState<boolean>(false);
  const [alwaysKeepMicOn, setAlwaysKeepMicOn] = useState<boolean>(true);

  const alwaysKeepMicOnRef = useRef<boolean>(true);
  alwaysKeepMicOnRef.current = alwaysKeepMicOn;

  const userManuallyStoppedRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const isConnectingRef = useRef<boolean>(false);

  const sessionRef = useRef<any>(null);
  const sessionActiveRef = useRef<boolean>(false);
  sessionActiveRef.current = sessionActive;

  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioQueueRef = useRef<AudioBuffer[]>([]);
  const isPlayingQueueRef = useRef<boolean>(false);
  const nextPlayTimeRef = useRef<number>(0);

  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  const clearReconnectTimer = () => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  };

  const scheduleAutoReconnect = (reason: string) => {
    if (!alwaysKeepMicOnRef.current || userManuallyStoppedRef.current) return;
    clearReconnectTimer();
    console.log("[AlwaysOnMic] Scheduling auto-reconnect:", reason);
    setStatusText("Reconnecting mic automatically (Hindi & English)...");
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      if (
        alwaysKeepMicOnRef.current &&
        !userManuallyStoppedRef.current &&
        !sessionActiveRef.current &&
        !isConnectingRef.current
      ) {
        connectLiveSession(true);
      }
    }, 1500);
  };

  useEffect(() => {
    const cap = (window as any).Capacitor;
    setIsNativePlatform(Boolean(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()));

    let mounted = true;
    (async () => {
      try {
        const stored = await Preferences.get({ key: "ARUSHI_GEMINI_API_KEY" });
        if (!mounted) return;
        if (stored.value && stored.value.trim()) {
          setHasSavedKey(true);
          setStatusText("API key ready. Turning mic on automatically...");
          userManuallyStoppedRef.current = false;
          setAlwaysKeepMicOn(true);
          alwaysKeepMicOnRef.current = true;
          await connectLiveSession(true);
        } else {
          setStatusText("Save your Gemini API key first so Arushi mic stays on.");
        }
      } catch (e) {
        console.error("[Storage] Failed reading saved key:", e);
      }
    })();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if (
          alwaysKeepMicOnRef.current &&
          !userManuallyStoppedRef.current &&
          !sessionActiveRef.current &&
          !isConnectingRef.current
        ) {
          connectLiveSession(true);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearReconnectTimer();
      userManuallyStoppedRef.current = true;
      cleanupAll("Component unmounted", false);
    };
  }, []);

  const ensureOutputAudioGraph = async (): Promise<{ ctx: AudioContext; gain: GainNode }> => {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error("AudioContext is not supported in this browser.");
    }

    if (!outputCtxRef.current || outputCtxRef.current.state === "closed") {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.gain.value = 1.0;
      gain.connect(ctx.destination);
      outputCtxRef.current = ctx;
      outputGainRef.current = gain;
      nextPlayTimeRef.current = ctx.currentTime;
      console.log("[AudioPipeline] AudioContext created; state:", ctx.state);
    }

    const ctx = outputCtxRef.current;
    const gain = outputGainRef.current!;
    if (gain.gain.value <= 0) {
      gain.gain.value = 1.0;
    }

    console.log("[AudioPipeline] AudioContext state before resume:", ctx.state);
    if (ctx.state === "suspended") {
      await ctx.resume();
      console.log("[AudioPipeline] AudioContext resumed; state now:", ctx.state);
    }

    if (ctx.state !== "running") {
      throw new Error(`AudioContext is not running (state: ${ctx.state}).`);
    }

    return { ctx, gain };
  };

  const stopPlaybackQueue = (reason: string) => {
    console.log("[AudioPipeline] Audio playback interrupted/stopped:", reason);
    audioQueueRef.current = [];
    isPlayingQueueRef.current = false;
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      activeSourceRef.current = null;
    }
    if (outputCtxRef.current) {
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    }
    if (sessionActiveRef.current) {
      setAssistantState("LISTENING");
    }
  };

  const drainAudioQueue = async () => {
    if (isPlayingQueueRef.current) return;
    if (audioQueueRef.current.length === 0) {
      if (sessionActiveRef.current) {
        setAssistantState("LISTENING");
        setStatusText("Listening continuously (Hindi & English)...");
      } else {
        setAssistantState("IDLE");
      }
      return;
    }

    isPlayingQueueRef.current = true;
    try {
      const { ctx, gain } = await ensureOutputAudioGraph();
      const buffer = audioQueueRef.current.shift()!;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      console.log("[AudioPipeline] AudioBufferSourceNode created & connected to GainNode -> destination");

      const startAt = Math.max(ctx.currentTime + 0.01, nextPlayTimeRef.current);
      nextPlayTimeRef.current = startAt + buffer.duration;
      activeSourceRef.current = source;

      setAssistantState("SPEAKING");
      setStatusText("Arushi is speaking...");
      console.log("[AudioPipeline] Audio playback started; duration:", buffer.duration.toFixed(2) + "s");

      source.onended = () => {
        console.log("[AudioPipeline] Audio playback ended for chunk");
        activeSourceRef.current = null;
        isPlayingQueueRef.current = false;
        drainAudioQueue();
      };

      source.start(startAt);
      console.log("[AudioPipeline] AudioBufferSourceNode started at:", startAt);
    } catch (err: any) {
      console.error("[AudioPipeline] Audio playback error:", err);
      isPlayingQueueRef.current = false;
      setErrorMsg(err?.message || "Audio playback failed.");
      setAssistantState("ERROR");
    }
  };

  const enqueuePcmAudioChunk = async (base64Data: string, mimeType?: string) => {
    try {
      const { ctx } = await ensureOutputAudioGraph();
      const sampleRate = parseSampleRateFromMime(mimeType, 24000);
      const samples = decodePcm16Base64ToFloat32(base64Data);
      if (!samples.length) {
        console.warn("[AudioPipeline] Empty PCM sample buffer received");
        return;
      }

      const audioBuffer = ctx.createBuffer(1, samples.length, sampleRate);
      audioBuffer.copyToChannel(samples, 0);
      console.log(
        "[AudioPipeline] AudioBuffer created | mime:",
        mimeType || "audio/pcm",
        "| rate:",
        sampleRate,
        "| channels: 1 | length:",
        samples.length,
        "| duration:",
        audioBuffer.duration.toFixed(2) + "s"
      );

      audioQueueRef.current.push(audioBuffer);
      await drainAudioQueue();
    } catch (err: any) {
      console.error("[AudioPipeline] Failed to decode/enqueue audio chunk:", err);
      setErrorMsg(err?.message || "Audio decoding error.");
    }
  };

  const handleTestSpeaker = async () => {
    setErrorMsg("");
    try {
      stopPlaybackQueue("Speaker diagnostic test");
      const { ctx, gain } = await ensureOutputAudioGraph();
      const durationSec = 0.45;
      const sampleRate = ctx.sampleRate || 44100;
      const frameCount = Math.floor(sampleRate * durationSec);
      const buffer = ctx.createBuffer(1, frameCount, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) {
        data[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.25;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.onended = () => {
        console.log("[SpeakerTest] 440Hz diagnostic tone finished");
        setStatusText("440Hz speaker test finished.");
      };
      console.log("[SpeakerTest] Playing 440Hz tone via shared AudioContext & GainNode");
      source.start();
      setStatusText("Playing 440Hz speaker test tone...");
    } catch (err: any) {
      console.error("[SpeakerTest] Error playing 440Hz tone:", err);
      setErrorMsg(err?.message || "Speaker test failed.");
      setAssistantState("ERROR");
    }
  };

  const executeSafeToolCall = async (fc: { id?: string; name?: string; args?: Record<string, any> }) => {
    const name = fc.name || "";
    const args = fc.args || {};
    console.log("[ToolCalling] Received tool call:", name, args);
    setToolStatus(`Running action: ${name}`);

    try {
      if (name === "openWhatsApp") {
        const phone = typeof args.phone === "string" ? args.phone.replace(/[^0-9+]/g, "") : "";
        const message = typeof args.message === "string" ? args.message : "";
        if (isNativePlatform) {
          const res = await NativeBridge.openWhatsApp({ phone, message });
          const out = { success: Boolean(res?.opened), action: "openWhatsApp", error: res?.error };
          setToolStatus(out.success ? "Opened WhatsApp" : `WhatsApp failed: ${out.error || "unavailable"}`);
          return out;
        }
        const waUrl = phone
          ? `https://wa.me/${phone.replace(/^\+/, "")}${message ? `?text=${encodeURIComponent(message)}` : ""}`
          : `https://wa.me/${message ? `?text=${encodeURIComponent(message)}` : ""}`;
        window.open(waUrl, "_blank", "noopener,noreferrer");
        setToolStatus("Opened WhatsApp link in browser");
        return { success: true, action: "openWhatsApp", platform: "browser" };
      }

      if (name === "openApp") {
        const appName = String(args.appName || "").trim().toLowerCase();
        if (!ALLOWED_APPS.has(appName)) {
          setToolStatus(`Blocked unsupported app: ${appName}`);
          return { success: false, action: "openApp", error: `Unsupported or disallowed app: ${appName}` };
        }
        if (isNativePlatform) {
          const res = await NativeBridge.openApp({ appName });
          const out = { success: Boolean(res?.opened), action: "openApp", appName, error: res?.error };
          setToolStatus(out.success ? `Opened ${appName}` : `${appName} failed: ${out.error || "unavailable"}`);
          return out;
        }
        const fallbackMap: Record<string, string> = {
          whatsapp: "https://wa.me/",
          youtube: "https://www.youtube.com/",
          instagram: "https://www.instagram.com/"
        };
        window.open(fallbackMap[appName], "_blank", "noopener,noreferrer");
        setToolStatus(`Opened ${appName} in browser`);
        return { success: true, action: "openApp", appName, platform: "browser_fallback" };
      }

      if (name === "openUrl") {
        const rawUrl = String(args.url || "").trim();
        let parsed: URL;
        try {
          parsed = new URL(rawUrl);
        } catch {
          setToolStatus("Invalid URL blocked");
          return { success: false, action: "openUrl", error: "Invalid URL format" };
        }
        if (parsed.protocol !== "https:") {
          setToolStatus("Non-HTTPS URL blocked");
          return { success: false, action: "openUrl", error: "Only HTTPS URLs are allowed" };
        }
        if (isNativePlatform) {
          const res = await NativeBridge.openUrl({ url: parsed.toString() });
          const out = { success: Boolean(res?.opened), action: "openUrl", error: res?.error };
          setToolStatus(out.success ? "Opened website" : `Open URL failed: ${out.error || "error"}`);
          return out;
        }
        await Browser.open({ url: parsed.toString() });
        setToolStatus("Opened website");
        return { success: true, action: "openUrl" };
      }

      if (name === "makeCall") {
        const cleaned = String(args.phoneNumber || "").replace(/[^0-9+]/g, "");
        if (!cleaned || cleaned.length < 3) {
          setToolStatus("Invalid phone number");
          return { success: false, action: "makeCall", error: "Invalid phone number" };
        }
        if (isNativePlatform) {
          const res = await NativeBridge.makeCall({ phoneNumber: cleaned });
          const out = { success: Boolean(res?.initiated), action: "makeCall", mode: res?.mode, error: res?.error };
          setToolStatus(out.success ? `Dialer opened for ${cleaned}` : `Call failed: ${out.error || "error"}`);
          return out;
        }
        window.location.href = `tel:${cleaned}`;
        setToolStatus(`Dialer initiated for ${cleaned}`);
        return { success: true, action: "makeCall", mode: "dialer_browser" };
      }

      if (name === "callContact") {
        const contactName = String(args.contactName || "").trim();
        if (!contactName) {
          setToolStatus("Contact name missing");
          return { success: false, action: "callContact", error: "Contact name is required" };
        }
        if (!isNativePlatform) {
          setToolStatus("Contact lookup requires Android app");
          return {
            success: false,
            action: "callContact",
            error: "Direct device contact lookup is only supported in the Android native app"
          };
        }
        const res = await NativeBridge.callContact({ contactName });
        if (res?.status === "called") {
          setToolStatus(`Calling ${contactName}`);
          return { success: true, action: "callContact", contactName };
        }
        if (res?.status === "multiple") {
          setToolStatus(`Multiple contacts found for ${contactName}`);
          return {
            success: false,
            action: "callContact",
            error: "Multiple matching contacts found",
            contacts: res.contacts || []
          };
        }
        setToolStatus(res?.message || `Contact '${contactName}' not found`);
        return {
          success: false,
          action: "callContact",
          error: res?.message || `Contact '${contactName}' could not be called`
        };
      }

      setToolStatus(`Unknown tool: ${name}`);
      return { success: false, action: name, error: "Unknown tool" };
    } catch (err: any) {
      console.error("[ToolCalling] Tool execution failed:", name, err);
      setToolStatus(`Action error: ${err?.message || "failed"}`);
      return { success: false, action: name, error: err?.message || "Tool execution failed" };
    }
  };

  const handleLiveMessage = async (msg: any) => {
    console.log("[GeminiLive] Gemini response received");
    console.log("[GeminiLive] Full response structure received:", msg);

    if (msg?.serverContent?.interrupted) {
      console.log("[GeminiLive] Interruption signal received from server");
      stopPlaybackQueue("Server interruption");
      return;
    }

    const toolCalls = msg?.toolCall?.functionCalls;
    if (Array.isArray(toolCalls) && toolCalls.length > 0 && sessionRef.current) {
      const responses = [];
      for (const fc of toolCalls) {
        const result = await executeSafeToolCall(fc);
        responses.push({
          id: fc.id,
          name: fc.name,
          response: result
        });
      }
      console.log("[ToolCalling] Sending tool responses to Gemini Live:", responses);
      try {
        await sessionRef.current.sendToolResponse({ functionResponses: responses });
      } catch (err) {
        console.error("[ToolCalling] Failed to send tool response:", err);
      }
    }

    const parts = msg?.serverContent?.modelTurn?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (part?.inlineData?.data) {
          const mime = part.inlineData.mimeType || "audio/pcm";
          console.log("[GeminiLive] Response contains audio | mime:", mime, "| b64 len:", part.inlineData.data.length);
          await enqueuePcmAudioChunk(part.inlineData.data, mime);
        }
      }
    }
  };

  const sendTextPromptToLive = async (text: string) => {
    const clean = text.trim();
    if (!clean || !sessionRef.current) return;
    try {
      await sessionRef.current.sendClientContent({
        turns: [{ role: "user", parts: [{ text: clean }] }],
        turnComplete: true
      });
    } catch (err: any) {
      console.error("[GeminiLive] Failed sending spoken text:", err);
      setErrorMsg(err?.message || "Could not send voice text to Arushi.");
    }
  };

  const startMicrophoneStreaming = async (liveSession: any) => {
    console.log("[Microphone] Microphone permission requested");

    if (isNativePlatform && typeof NativeBridge.requestMicrophonePermission === "function") {
      try {
        const perm = await NativeBridge.requestMicrophonePermission();
        if (perm && perm.granted === false) {
          throw new Error(perm.error || "Microphone permission denied on Android.");
        }
      } catch (e: any) {
        console.warn("[Microphone] Native permission helper note:", e?.message || e);
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone API is not available in this browser.");
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    } catch (err: any) {
      if (isNativePlatform && typeof NativeBridge.listenSpeech === "function") {
        console.warn("[Microphone] getUserMedia blocked; falling back to native speech recognition:", err);
        setAssistantState("LISTENING");
        setStatusText("Listening via Android speech (Hindi & English)...");
        const spoken = await NativeBridge.listenSpeech();
        if (spoken?.transcript) {
          await sendTextPromptToLive(spoken.transcript);
          if (alwaysKeepMicOnRef.current && !userManuallyStoppedRef.current) {
            scheduleAutoReconnect("Speech turn complete");
          }
          return;
        }
      }
      throw new Error(
        `Microphone access blocked (${err?.name || "Permission denied"}). Check app permissions and reinstall latest APK.`
      );
    }

    console.log("[Microphone] Microphone permission granted");

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const micCtx = new AudioCtx();
    if (micCtx.state === "suspended") {
      await micCtx.resume();
    }

    const source = micCtx.createMediaStreamSource(stream);
    const processor = micCtx.createScriptProcessor(4096, 1, 1);

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (!sessionActiveRef.current || !sessionRef.current) return;
      const inputChannel = event.inputBuffer.getChannelData(0);
      const downsampled = downsampleTo16k(inputChannel, micCtx.sampleRate);
      if (!downsampled.length) return;

      if (isPlayingQueueRef.current) {
        let peak = 0;
        for (let i = 0; i < downsampled.length; i++) {
          const abs = Math.abs(downsampled[i]);
          if (abs > peak) peak = abs;
        }
        if (peak > 0.08) {
          console.log("[Interruption] User voice detected during Arushi speech; peak:", peak.toFixed(3));
          stopPlaybackQueue("User started speaking");
        }
      }

      const base64Pcm = float32ToPcm16Base64(downsampled);
      console.log("[Microphone] Microphone audio chunk created; b64 len:", base64Pcm.length);

      try {
        liveSession.sendRealtimeInput({
          audio: {
            data: base64Pcm,
            mimeType: "audio/pcm;rate=16000"
          }
        });
        console.log("[Microphone] User audio chunk sent");
      } catch (err) {
        console.error("[Microphone] Failed sending audio chunk:", err);
      }
    };

    source.connect(processor);
    processor.connect(micCtx.destination);

    micStreamRef.current = stream;
    micCtxRef.current = micCtx;
    micSourceRef.current = source;
    micProcessorRef.current = processor;

    console.log("[Microphone] Microphone started");
    setAssistantState("LISTENING");
    setStatusText("Listening continuously... speak in Hindi or English.");
  };

  const stopMicrophoneStreaming = () => {
    console.log("[Microphone] Microphone stopped");
    if (micProcessorRef.current) {
      try {
        micProcessorRef.current.disconnect();
        micProcessorRef.current.onaudioprocess = null;
      } catch {
        // ignore
      }
      micProcessorRef.current = null;
    }
    if (micSourceRef.current) {
      try {
        micSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      micSourceRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current && micCtxRef.current.state !== "closed") {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
  };

  const cleanupAll = (reason: string, shouldAutoReconnect = false) => {
    console.log("[Session] Cleaning up session & audio resources:", reason);
    setSessionActive(false);
    sessionActiveRef.current = false;
    stopMicrophoneStreaming();
    stopPlaybackQueue(reason);

    if (sessionRef.current) {
      try {
        sessionRef.current.close?.();
      } catch {
        // ignore
      }
      sessionRef.current = null;
    }

    setAssistantState("IDLE");
    if (shouldAutoReconnect && alwaysKeepMicOnRef.current && !userManuallyStoppedRef.current) {
      scheduleAutoReconnect(reason);
    }
  };

  const resolveApiKey = async (): Promise<string> => {
    if (apiKeyInput.trim()) return apiKeyInput.trim();
    const stored = await Preferences.get({ key: "ARUSHI_GEMINI_API_KEY" });
    if (stored.value && stored.value.trim()) return stored.value.trim();
    const envKey = (import.meta as any)?.env?.VITE_GEMINI_API_KEY;
    return typeof envKey === "string" ? envKey.trim() : "";
  };

  const saveApiKey = async () => {
    const clean = apiKeyInput.trim();
    if (!clean) {
      setErrorMsg("Enter a valid Gemini API key first.");
      return;
    }
    await Preferences.set({ key: "ARUSHI_GEMINI_API_KEY", value: clean });
    setApiKeyInput("");
    setHasSavedKey(true);
    setErrorMsg("");
    setAlwaysKeepMicOn(true);
    alwaysKeepMicOnRef.current = true;
    userManuallyStoppedRef.current = false;
    setStatusText("API key saved. Starting mic automatically...");
    await connectLiveSession(true);
  };

  const openGeminiApiKeyPage = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    try {
      if (isNativePlatform) {
        await Browser.open({ url: GEMINI_API_KEY_URL });
        return;
      }
    } catch {
      // fallback to window.open below
    }
    window.open(GEMINI_API_KEY_URL, "_blank", "noopener,noreferrer");
  };

  const connectLiveSession = async (isAutoStart = false) => {
    if (isConnectingRef.current) return;
    isConnectingRef.current = true;
    clearReconnectTimer();

    if (!isAutoStart) {
      userManuallyStoppedRef.current = false;
      setAlwaysKeepMicOn(true);
      alwaysKeepMicOnRef.current = true;
    }

    setErrorMsg("");
    setToolStatus("");
    setAssistantState("CONNECTING");
    setStatusText("Initializing audio & connecting Arushi (Hindi & English)...");

    try {
      await ensureOutputAudioGraph();
      const key = await resolveApiKey();
      if (!key) {
        throw new Error("Gemini API key missing. Enter and save your API key first.");
      }

      const ai = new GoogleGenAI({ apiKey: key });
      let connectedSession: any = null;
      let lastConnectError: any = null;

      for (const modelName of LIVE_MODELS) {
        try {
          console.log("[GeminiLive] Trying Live model:", modelName);
          connectedSession = await ai.live.connect({
            model: modelName,
            config: {
              responseModalities: [Modality.AUDIO],
              systemInstruction: ARUSHI_SYSTEM_INSTRUCTION,
              tools: [{ functionDeclarations: DEVICE_TOOLS }]
            },
            callbacks: {
              onopen: () => {
                console.log("[GeminiLive] Gemini session connected:", modelName);
                setSessionActive(true);
                sessionActiveRef.current = true;
              },
              onmessage: handleLiveMessage,
              onerror: (e: any) => {
                console.error("[GeminiLive] Live session error:", e);
                setErrorMsg(e?.message || "Gemini Live session error.");
                setAssistantState("ERROR");
                if (alwaysKeepMicOnRef.current && !userManuallyStoppedRef.current) {
                  scheduleAutoReconnect("Live session error");
                }
              },
              onclose: (e: any) => {
                console.log("[GeminiLive] Gemini session disconnected:", e);
                const shouldReconnect = alwaysKeepMicOnRef.current && !userManuallyStoppedRef.current;
                cleanupAll("Live session closed", shouldReconnect);
                if (!shouldReconnect) {
                  setStatusText("Session disconnected. Tap mic/power button to reconnect.");
                }
              }
            }
          });
          if (connectedSession) break;
        } catch (err) {
          lastConnectError = err;
          console.warn("[GeminiLive] Model connection failed for:", modelName, err);
        }
      }

      if (!connectedSession) {
        throw lastConnectError || new Error("Could not connect to Gemini Live.");
      }

      sessionRef.current = connectedSession;
      setSessionActive(true);
      sessionActiveRef.current = true;
      await startMicrophoneStreaming(connectedSession);
    } catch (err: any) {
      console.error("[GeminiLive] Connection error:", err);
      const shouldReconnect = alwaysKeepMicOnRef.current && !userManuallyStoppedRef.current;
      cleanupAll("Connection failed", shouldReconnect);
      setErrorMsg(err?.message || "Failed to start Arushi voice session.");
      setAssistantState("ERROR");
      setStatusText(shouldReconnect ? "Connection failed. Retrying mic..." : "Connection failed.");
    } finally {
      isConnectingRef.current = false;
    }
  };

  const togglePowerMic = async () => {
    if (sessionActiveRef.current || assistantState === "CONNECTING") {
      userManuallyStoppedRef.current = true;
      setAlwaysKeepMicOn(false);
      alwaysKeepMicOnRef.current = false;
      clearReconnectTimer();
      cleanupAll("User stopped session", false);
      setStatusText("Arushi session stopped.");
      return;
    }
    userManuallyStoppedRef.current = false;
    setAlwaysKeepMicOn(true);
    alwaysKeepMicOnRef.current = true;
    await connectLiveSession(false);
  };

  const stateBadgeColor: Record<AssistantState, string> = {
    IDLE: "#475569",
    CONNECTING: "#d97706",
    LISTENING: "#16a34a",
    SPEAKING: "#ec4899",
    ERROR: "#dc2626"
  };

  const isAnimated = assistantState === "LISTENING" || assistantState === "SPEAKING";
  const actionLabel = sessionActive
    ? "STOP"
    : assistantState === "CONNECTING"
    ? "..."
    : "MIC / ON";

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#090d16",
        color: "#f8fafc",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        fontFamily: "system-ui, sans-serif"
      }}
    >
      <style>{`
        @keyframes arushiPulse {
          0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.55); }
          70% { transform: scale(1.04); box-shadow: 0 0 0 18px rgba(22, 163, 74, 0); }
          100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(22, 163, 74, 0); }
        }
        @keyframes arushiSpeakGlow {
          0% { transform: scale(1); box-shadow: 0 0 14px rgba(236, 72, 153, 0.45); }
          50% { transform: scale(1.06); box-shadow: 0 0 32px rgba(236, 72, 153, 0.85); }
          100% { transform: scale(1); box-shadow: 0 0 14px rgba(236, 72, 153, 0.45); }
        }
        @keyframes arushiWave {
          0%, 100% { height: 8px; opacity: 0.5; }
          50% { height: 24px; opacity: 1; }
        }
      `}</style>

      <div
        style={{
          width: "100%",
          maxWidth: 420,
          background: "#111827",
          border: `2px solid ${stateBadgeColor[assistantState]}`,
          borderRadius: 24,
          padding: 24,
          textAlign: "center",
          boxShadow: assistantState === "SPEAKING" ? "0 0 32px rgba(236,72,153,0.35)" : "none"
        }}
      >
        <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 6 }}>
          {isNativePlatform ? "Android Native Mode" : "Browser Mode"}
        </div>
        <h1 style={{ margin: 0, fontSize: 26 }}>Arushi</h1>
        <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 4 }}>
          Real-Time Voice-to-Voice Assistant (Hindi & English)
        </div>

        <div
          style={{
            marginTop: 14,
            display: "inline-block",
            padding: "4px 12px",
            borderRadius: 999,
            background: stateBadgeColor[assistantState],
            fontSize: 12,
            fontWeight: 700
          }}
        >
          {assistantState}
        </div>

        <div
          style={{
            margin: "22px auto 12px",
            position: "relative",
            width: 118,
            height: 118,
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          <button
            onClick={togglePowerMic}
            aria-label="Toggle Arushi Mic and Session"
            style={{
              width: 118,
              height: 118,
              borderRadius: "50%",
              border: `4px solid ${
                sessionActive
                  ? assistantState === "SPEAKING"
                    ? "#ec4899"
                    : "#22c55e"
                  : "#f472b6"
              }`,
              padding: 4,
              background: "#1f2937",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              overflow: "hidden",
              animation:
                assistantState === "SPEAKING"
                  ? "arushiSpeakGlow 1.1s infinite ease-in-out"
                  : assistantState === "LISTENING"
                  ? "arushiPulse 1.6s infinite ease-out"
                  : "none"
            }}
          >
            <CuteGirlAvatar />
          </button>
        </div>

        <div style={{ marginBottom: 14 }}>
          <button
            onClick={togglePowerMic}
            style={{
              padding: "5px 14px",
              borderRadius: 999,
              border: "none",
              background: sessionActive
                ? assistantState === "SPEAKING"
                  ? "#ec4899"
                  : "#16a34a"
                : "#ec4899",
              color: "#fff",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer"
            }}
          >
            {actionLabel}
          </button>
        </div>

        {isAnimated && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              height: 28,
              marginBottom: 8
            }}
          >
            {[0, 1, 2, 3, 4].map((bar) => (
              <span
                key={bar}
                style={{
                  width: 4,
                  height: 12,
                  borderRadius: 999,
                  background: assistantState === "SPEAKING" ? "#ec4899" : "#22c55e",
                  animation: `arushiWave 0.8s ${bar * 0.12}s infinite ease-in-out`
                }}
              />
            ))}
          </div>
        )}

        <div style={{ fontSize: 14, color: "#e2e8f0", minHeight: 40 }}>{statusText}</div>

        {toolStatus && (
          <div style={{ fontSize: 12, color: "#38bdf8", marginTop: 4 }}>
            {toolStatus}
          </div>
        )}

        {errorMsg && (
          <div
            style={{
              marginTop: 10,
              padding: 10,
              borderRadius: 12,
              background: "#450a0a",
              color: "#fecaca",
              fontSize: 12,
              textAlign: "left"
            }}
          >
            {errorMsg}
          </div>
        )}

        <div style={{ marginTop: 18 }}>
          <button
            onClick={handleTestSpeaker}
            style={{
              padding: "8px 14px",
              borderRadius: 10,
              border: "1px solid #334155",
              background: "#1f2937",
              color: "#f8fafc",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Test Speaker (440Hz)
          </button>
        </div>

        <div
          style={{
            marginTop: 20,
            paddingTop: 16,
            borderTop: "1px solid #1f2937",
            textAlign: "left"
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              fontSize: 12,
              color: "#94a3b8",
              marginBottom: 6
            }}
          >
            <span>
              Gemini API Key {hasSavedKey ? "(Saved)" : "(Not saved yet)"}
            </span>
            <a
              href={GEMINI_API_KEY_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openGeminiApiKeyPage}
              style={{
                color: "#60a5fa",
                textDecoration: "underline",
                fontWeight: 600,
                fontSize: 12
              }}
            >
              Get API Key
            </a>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              type="password"
              placeholder="Paste Gemini API key"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              style={{
                flex: 1,
                padding: "8px 10px",
                borderRadius: 8,
                border: "1px solid #334155",
                background: "#090d16",
                color: "#fff",
                fontSize: 13
              }}
            />
            <button
              onClick={saveApiKey}
              style={{
                padding: "8px 12px",
                borderRadius: 8,
                border: "none",
                background: "#2563eb",
                color: "#fff",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
