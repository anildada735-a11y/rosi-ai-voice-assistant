import React, { useEffect, useRef, useState } from "react";
import { GoogleGenAI } from "@google/genai";
import { Preferences } from "@capacitor/preferences";
import { Device } from "@capacitor/device";
import { Browser } from "@capacitor/browser";
import { Toast } from "@capacitor/toast";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { Share } from "@capacitor/share";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { registerPlugin } from "@capacitor/core";

interface RosiNativeBridge {
  openAccessibilitySettings(): Promise<{ opened: boolean }>;
  makeCall(options: { phone: string }): Promise<{ dialed: string }>;
  openWhatsApp(options: { phone?: string; message?: string }): Promise<{ opened: boolean }>;
  setAlarm(options: { hour: number; minute: number; label?: string }): Promise<{ hour: number; minute: number }>;
}

const RosiNative = registerPlugin<RosiNativeBridge>("RosiNative");

type Mode = "Girlfriend" | "Friend" | "Normal" | "Emotional";

interface ChatMessage {
  sender: "user" | "rosi";
  text: string;
  mode: Mode;
}

const MODE_CONFIG: Record<
  Mode,
  {
    badge: string;
    accent: string;
    prompt: string;
    pitch: number;
    rate: number;
    quickPrompts: string[];
  }
> = {
  Girlfriend: {
    badge: "Warm & Caring",
    accent: "#ec4899",
    prompt:
      "Tum Rosi ho — pyaari, caring aur expressive girlfriend. Hinglish ya Hindi mein warm, affectionate aur natural jawab do.",
    pitch: 1.2,
    rate: 1.0,
    quickPrompts: [
      "Aaj ka din kaisa raha mera?",
      "Ek pyaari si shayari sunao",
      "Mujhe miss kiya kya?"
    ]
  },
  Friend: {
    badge: "Chill & Fun",
    accent: "#0284c7",
    prompt:
      "Tum Rosi ho — ek loyal, cool aur bindaas dost. Casual Hindi/Hinglish mein friendly aur helpful baat karo.",
    pitch: 1.05,
    rate: 1.08,
    quickPrompts: [
      "Koi mazedaar idea ya challenge do",
      "Mood fresh karne ke liye kya karu?",
      "Short mein koi kaam ki tip do"
    ]
  },
  Normal: {
    badge: "Smart Assistant",
    accent: "#16a34a",
    prompt:
      "Tum Rosi ho — ek clear, polite aur helpful voice assistant. Seedha, saaf aur kaam ka jawab do.",
    pitch: 1.0,
    rate: 1.0,
    quickPrompts: [
      "Aaj ke kaam plan karne ke 3 steps batao",
      "Subah 6 baje ka alarm set karne ka command batao",
      "Kisi topic ko aasaan bhasha mein samjhao"
    ]
  },
  Emotional: {
    badge: "Calm & Empathetic",
    accent: "#7c3aed",
    prompt:
      "Tum Rosi ho — samajhdar aur empathetic saathi. User ki bhavnao ko samajhkar shant, dil se aur supportive jawab do.",
    pitch: 0.92,
    rate: 0.9,
    quickPrompts: [
      "Thoda stress lag raha hai, baat karni hai",
      "Mann halka karne ke liye kuch kaho",
      "Mujhe motivate karo"
    ]
  }
};

export default function App() {
  const [mode, setMode] = useState<Mode>("Girlfriend");
  const [callState, setCallState] = useState<"IDLE" | "RINGING" | "IN_CALL">("IDLE");
  const [autoMic, setAutoMic] = useState<boolean>(true);
  const [voiceReply, setVoiceReply] = useState<boolean>(true);
  const [listening, setListening] = useState<boolean>(false);
  const [speaking, setSpeaking] = useState<boolean>(false);
  const [apiKey, setApiKey] = useState<string>("");
  const [showKey, setShowKey] = useState<boolean>(false);
  const [inputText, setInputText] = useState<string>("");
  const [phoneNumber, setPhoneNumber] = useState<string>("");
  const [alarmTime, setAlarmTime] = useState<string>("06:00");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      sender: "rosi",
      text: "Hi! Main Rosi bol rahi hoon. API key save karke mode chuno, bolo ya quick button dabao.",
      mode: "Girlfriend"
    }
  ]);
  const [status, setStatus] = useState<string>("Ready");
  const [deviceInfo, setDeviceInfo] = useState<string>("");

  const recognitionRef = useRef<any>(null);
  const autoMicRef = useRef<boolean>(autoMic);
  autoMicRef.current = autoMic;

  const showToast = async (text: string) => {
    try {
      await Toast.show({ text, duration: "short" });
    } catch {
      // ignore on web
    }
  };

  const tapHaptic = async () => {
    try {
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      // ignore on web
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const saved = await Preferences.get({ key: "GEMINI_API_KEY" });
        if (saved.value) {
          setApiKey(saved.value);
          setStatus("Saved Gemini API key loaded.");
        } else {
          setStatus("Get API Key dabakar key banao aur Save Key karo.");
        }
        const info = await Device.getInfo();
        setDeviceInfo(`${info.model || "Android"} (${info.platform})`);
      } catch {
        setStatus("Ready.");
      }
    })();
  }, []);

  const speakText = (text: string, targetMode: Mode = mode) => {
    if (!voiceReply || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "hi-IN";
      utter.pitch = MODE_CONFIG[targetMode].pitch;
      utter.rate = MODE_CONFIG[targetMode].rate;
      utter.onstart = () => setSpeaking(true);
      utter.onend = () => {
        setSpeaking(false);
        if (autoMicRef.current && callState === "IN_CALL") {
          startRecognition();
        }
      };
      utter.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utter);
    } catch {
      setSpeaking(false);
    }
  };

  const openAIStudio = async () => {
    await tapHaptic();
    const url = "https://aistudio.google.com/apikey";
    try {
      await Browser.open({ url });
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleSaveKey = async () => {
    await tapHaptic();
    if (!apiKey.trim()) {
      setStatus("Pehle Gemini API key paste karo.");
      await showToast("Pehle API key paste karo");
      return;
    }
    await Preferences.set({ key: "GEMINI_API_KEY", value: apiKey.trim() });
    setStatus("API key saved securely.");
    await showToast("API key saved!");
  };

  const handleClearKey = async () => {
    await tapHaptic();
    await Preferences.remove({ key: "GEMINI_API_KEY" });
    setApiKey("");
    setStatus("API key cleared.");
    await showToast("API key cleared");
  };

  const runVoiceActionIfMatched = async (spokenText: string): Promise<boolean> => {
    const lower = spokenText.toLowerCase();
    if (lower.includes("accessibility")) {
      try {
        await RosiNative.openAccessibilitySettings();
        setStatus("Accessibility settings khol di gayi.");
        return true;
      } catch {
        setStatus("Accessibility settings open nahi ho saki.");
        return true;
      }
    }
    if (lower.includes("whatsapp")) {
      try {
        await RosiNative.openWhatsApp({ phone: phoneNumber, message: spokenText });
        setStatus("WhatsApp open kiya gaya.");
        return true;
      } catch {
        setStatus("WhatsApp open karne mein dikkat aayi.");
        return true;
      }
    }
    return false;
  };

  const sendMessageToGemini = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean) return;
    if (!apiKey.trim()) {
      setStatus("Pehle Gemini API key dalkar Save Key dabao.");
      await showToast("Pehle API key dalkar Save Key dabao");
      return;
    }

    await tapHaptic();
    const activeMode = mode;
    setMessages((prev) => [...prev, { sender: "user", text: clean, mode: activeMode }]);
    setInputText("");

    const handledLocally = await runVoiceActionIfMatched(clean);
    if (handledLocally) return;

    setStatus(`Rosi (${activeMode}) soch rahi hai...`);

    try {
      const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: clean,
        config: {
          systemInstruction: MODE_CONFIG[activeMode].prompt
        }
      });

      const reply = response.text || "Samajh nahi aaya, dobara bolo?";
      setMessages((prev) => [...prev, { sender: "rosi", text: reply, mode: activeMode }]);
      setStatus(`Replied in ${activeMode} mode.`);
      speakText(reply, activeMode);
    } catch (err: any) {
      setStatus(`API Error: ${err?.message || "Key ya network check karein"}`);
    }
  };

  const startRecognition = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatus("Is WebView mein SpeechRecognition nahi mila; niche likh kar bhejo.");
      return;
    }

    try {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    } catch {
      // ignore
    }

    const rec = new SpeechRec();
    rec.lang = "hi-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setListening(true);
      setStatus("Sun rahi hoon... ab bolo!");
    };

    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      setListening(false);
      if (transcript) {
        sendMessageToGemini(transcript);
      } else {
        setStatus("Awaaz saaf nahi aayi, dobara bolo.");
      }
    };

    rec.onerror = (e: any) => {
      setListening(false);
      setStatus(`Mic error (${e?.error || "permission/network"}): text se bhi bhej sakte ho.`);
    };

    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setListening(false);
      setStatus("Mic start nahi ho paaya.");
    }
  };

  const toggleVoiceInput = async () => {
    await tapHaptic();
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
      setStatus("Mic band kar diya.");
      return;
    }
    startRecognition();
  };

  const handleSimulateCall = async () => {
    await tapHaptic();
    if (callState === "IDLE") {
      setCallState("RINGING");
      setStatus("Rosi call connect ho rahi hai...");
      setTimeout(() => {
        setCallState("IN_CALL");
        setStatus("Call connected! Bolne ke liye Speak Now dabao.");
        speakText("Hello, main call par aa gayi hoon. Bolo kya baat karni hai?", mode);
        if (autoMicRef.current) {
          setTimeout(() => startRecognition(), 1400);
        }
      }, 1000);
    } else {
      setCallState("IDLE");
      setListening(false);
      window.speechSynthesis?.cancel();
      setStatus("Call khatam.");
    }
  };

  const handleNativeCall = async () => {
    await tapHaptic();
    if (!phoneNumber.trim()) {
      setStatus("Pehle phone number likho.");
      return;
    }
    try {
      await RosiNative.makeCall({ phone: phoneNumber.trim() });
      setStatus(`Dialer khula: ${phoneNumber.trim()}`);
    } catch (e: any) {
      setStatus(e?.message || "Dialer nahi khul paaya.");
    }
  };

  const handleNativeWhatsApp = async () => {
    await tapHaptic();
    try {
      await RosiNative.openWhatsApp({
        phone: phoneNumber.trim(),
        message: inputText.trim() || "Hi Rosi se message!"
      });
      setStatus("WhatsApp khola gaya.");
    } catch (e: any) {
      setStatus(e?.message || "WhatsApp nahi khul paaya.");
    }
  };

  const handleNativeAlarm = async () => {
    await tapHaptic();
    const parts = alarmTime.split(":");
    const hour = Number(parts[0] ?? 6);
    const minute = Number(parts[1] ?? 0);
    try {
      await RosiNative.setAlarm({ hour, minute, label: "Rosi Alarm" });
      setStatus(`Alarm set kiya gaya: ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
    } catch (e: any) {
      setStatus(e?.message || "Alarm set nahi ho paaya.");
    }
  };

  const handleAccessibility = async () => {
    await tapHaptic();
    try {
      await RosiNative.openAccessibilitySettings();
      setStatus("Accessibility Settings kholi gayi.");
    } catch (e: any) {
      setStatus(e?.message || "Accessibility Settings nahi khul saki.");
    }
  };

  const handleExportChat = async () => {
    await tapHaptic();
    const transcript = messages
      .map((m) => `${m.sender === "rosi" ? `Rosi (${m.mode})` : "You"}: ${m.text}`)
      .join("\n\n");

    try {
      await Filesystem.writeFile({
        path: "rosi-chat-log.txt",
        data: transcript,
        directory: Directory.Documents,
        encoding: Encoding.UTF8
      });
      setStatus("Chat saved to Documents/rosi-chat-log.txt");
      await showToast("Chat saved to Documents");
    } catch {
      setStatus("Chat export ready.");
    }

    try {
      await Share.share({
        title: "Rosi AI Chat",
        text: transcript
      });
    } catch {
      // ignore
    }
  };

  const handleClearChat = async () => {
    await tapHaptic();
    setMessages([
      {
        sender: "rosi",
        text: `Chat clear kar di. Ab ${mode} mode mein naya sawaal pucho!`,
        mode
      }
    ]);
    setStatus("Chat cleared.");
  };

  const activeAccent = MODE_CONFIG[mode].accent;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0f172a",
        color: "#f8fafc",
        padding: 14,
        fontFamily: "sans-serif"
      }}
    >
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <div
          style={{
            background: "#1e293b",
            border: `1px solid ${activeAccent}`,
            borderRadius: 14,
            padding: 14,
            marginBottom: 12
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Rosi AI Voice Assistant</h2>
            <span
              style={{
                background: activeAccent,
                color: "#fff",
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700
              }}
            >
              {MODE_CONFIG[mode].badge}
            </span>
          </div>
          <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4 }}>
            {deviceInfo ? `Device: ${deviceInfo}` : "Android Native Capacitor App"}
          </div>
          <div
            style={{
              marginTop: 10,
              padding: 10,
              background: "#0f172a",
              borderRadius: 10,
              fontSize: 13,
              lineHeight: 1.4
            }}
          >
            <strong>Status:</strong> {status}
            <div style={{ marginTop: 4, fontSize: 12, color: "#94a3b8" }}>
              Mode: {mode} | Call: {callState} | Mic: {listening ? "Listening" : "Idle"} | Voice:{" "}
              {speaking ? "Speaking" : voiceReply ? "ON" : "OFF"}
            </div>
          </div>
        </div>

        <div
          style={{
            background: "#1e293b",
            borderRadius: 14,
            padding: 12,
            marginBottom: 12
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Conversation Mode</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {(["Girlfriend", "Friend", "Normal", "Emotional"] as Mode[]).map((m) => {
              const selected = mode === m;
              return (
                <button
                  key={m}
                  onClick={async () => {
                    await tapHaptic();
                    setMode(m);
                    setStatus(`Switched to ${m} mode.`);
                  }}
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: selected ? `2px solid ${MODE_CONFIG[m].accent}` : "1px solid #334155",
                    background: selected ? "#0f172a" : "#1e293b",
                    color: "#f8fafc",
                    fontWeight: selected ? 700 : 500,
                    cursor: "pointer"
                  }}
                >
                  {m}
                </button>
              );
            })}
          </div>

          <div style={{ display: "flex", gap: 14, marginTop: 10, flexWrap: "wrap", fontSize: 13 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={autoMic}
                onChange={(e) => setAutoMic(e.target.checked)}
              />
              Auto Mic
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={voiceReply}
                onChange={(e) => setVoiceReply(e.target.checked)}
              />
              Voice Reply
            </label>
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <button
              onClick={toggleVoiceInput}
              style={{
                flex: 1,
                padding: "10px 12px",
                borderRadius: 10,
                border: "none",
                background: listening ? "#dc2626" : activeAccent,
                color: "#fff",
                fontWeight: 700
              }}
            >
              {listening ? "Stop Mic" : "Speak Now"}
            </button>
            <button
              onClick={handleSimulateCall}
              style={{
                padding: "10px 12px",
                borderRadius: 10,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#f8fafc",
                fontWeight: 600
              }}
            >
              {callState === "IDLE" ? "Call Rosi" : "End Call"}
            </button>
          </div>
        </div>

        <div
          style={{
            background: "#1e293b",
            borderRadius: 14,
            padding: 12,
            marginBottom: 12
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Phone Actions (Native)</div>
          <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
            <input
              type="tel"
              placeholder="Phone number (e.g. 9876543210)"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              style={{
                flex: 1,
                minWidth: 160,
                padding: 8,
                borderRadius: 8,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#fff"
              }}
            />
            <button
              onClick={handleNativeCall}
              style={{ padding: "8px 12px", borderRadius: 8, border: "none", background: "#2563eb", color: "#fff", fontWeight: 600 }}
            >
              Dial Call
            </button>
            <button
              onClick={handleNativeWhatsApp}
              style={{ padding: "8px 12px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontWeight: 600 }}
            >
              WhatsApp
            </button>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="time"
              value={alarmTime}
              onChange={(e) => setAlarmTime(e.target.value)}
              style={{
                padding: 8,
                borderRadius: 8,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#fff"
              }}
            />
            <button
              onClick={handleNativeAlarm}
              style={{ padding: "8px 12px", borderRadius: 8, border: "none", background: "#d97706", color: "#fff", fontWeight: 600 }}
            >
              Set Alarm
            </button>
            <button
              onClick={handleAccessibility}
              style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#f8fafc" }}
            >
              Accessibility
            </button>
          </div>
        </div>

        <div
          style={{
            background: "#1e293b",
            borderRadius: 14,
            padding: 12,
            marginBottom: 12
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>Gemini API Key</span>
            <button
              onClick={openAIStudio}
              style={{
                padding: "6px 10px",
                borderRadius: 8,
                border: "1px solid #64748b",
                background: "#0f172a",
                color: "#38bdf8",
                fontSize: 12,
                fontWeight: 600
              }}
            >
              Get API Key (AI Studio)
            </button>
          </div>

          <input
            type={showKey ? "text" : "password"}
            placeholder="Paste Gemini API key (AIza...)"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            style={{
              width: "100%",
              padding: 9,
              boxSizing: "border-box",
              borderRadius: 8,
              border: "1px solid #475569",
              background: "#0f172a",
              color: "#fff",
              marginBottom: 8
            }}
          />

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              onClick={() => setShowKey((s) => !s)}
              style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#fff" }}
            >
              {showKey ? "Hide" : "Show"}
            </button>
            <button
              onClick={handleSaveKey}
              style={{ padding: "7px 12px", borderRadius: 8, border: "none", background: "#2563eb", color: "#fff", fontWeight: 600 }}
            >
              Save Key
            </button>
            <button
              onClick={handleClearKey}
              style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#fca5a5" }}
            >
              Clear Key
            </button>
          </div>
        </div>

        <div
          style={{
            background: "#1e293b",
            borderRadius: 14,
            padding: 12,
            marginBottom: 12
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Quick Prompts ({mode})</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {MODE_CONFIG[mode].quickPrompts.map((qp) => (
              <button
                key={qp}
                onClick={() => sendMessageToGemini(qp)}
                style={{
                  padding: "7px 11px",
                  borderRadius: 999,
                  border: "1px solid #475569",
                  background: "#0f172a",
                  color: "#e2e8f0",
                  fontSize: 12
                }}
              >
                {qp}
              </button>
            ))}
          </div>

          <div
            style={{
              background: "#0f172a",
              borderRadius: 10,
              padding: 10,
              maxHeight: 220,
              overflowY: "auto",
              marginBottom: 10,
              border: "1px solid #334155"
            }}
          >
            {messages.map((msg, idx) => (
              <div
                key={idx}
                style={{
                  marginBottom: 8,
                  padding: 8,
                  borderRadius: 8,
                  background: msg.sender === "rosi" ? "#1e293b" : "#172554"
                }}
              >
                <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 2 }}>
                  {msg.sender === "rosi" ? `Rosi (${msg.mode})` : "You"}
                </div>
                <div style={{ fontSize: 14 }}>{msg.text}</div>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <input
              type="text"
              placeholder="Rosi se kuch likho..."
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              style={{
                flex: 1,
                padding: 9,
                borderRadius: 8,
                border: "1px solid #475569",
                background: "#0f172a",
                color: "#fff"
              }}
            />
            <button
              onClick={() => sendMessageToGemini(inputText)}
              style={{
                padding: "9px 14px",
                borderRadius: 8,
                border: "none",
                background: activeAccent,
                color: "#fff",
                fontWeight: 700
              }}
            >
              Send
            </button>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              onClick={handleExportChat}
              style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#fff" }}
            >
              Save & Share Chat
            </button>
            <button
              onClick={handleClearChat}
              style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid #475569", background: "#0f172a", color: "#fff" }}
            >
              Clear Chat
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
