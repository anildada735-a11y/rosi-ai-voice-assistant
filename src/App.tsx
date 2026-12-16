import React, { useEffect, useRef, useState } from "react";
import { GoogleGenAI } from "@google/genai";
import { Preferences } from "@capacitor/preferences";
import { Device } from "@capacitor/device";
import { Browser } from "@capacitor/browser";
import { Toast } from "@capacitor/toast";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { Share } from "@capacitor/share";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";

type Mode = "Girlfriend" | "Friend" | "Normal" | "Emotional";

interface ChatMessage {
  sender: "user" | "rosi";
  text: string;
  mode: Mode;
}

const MODE_CONFIG: Record<
  Mode,
  { prompt: string; pitch: number; rate: number; quickPrompts: string[] }
> = {
  Girlfriend: {
    prompt:
      "Tum Rosi ho — pyaari, caring aur thodi naughty girlfriend. Hinglish ya Hindi mein warm, affectionate aur natural jawab do.",
    pitch: 1.2,
    rate: 1.0,
    quickPrompts: [
      "Aaj ka din kaisa raha mera?",
      "Ek pyaari si shayari ya baat sunao",
      "Mujhe miss kiya kya?"
    ]
  },
  Friend: {
    prompt:
      "Tum Rosi ho — ek cool, loyal aur bindaas dost. Casual Hindi/Hinglish mein friendly aur helpful baat karo.",
    pitch: 1.05,
    rate: 1.08,
    quickPrompts: [
      "Koi mazedaar idea ya challenge do",
      "Aaj mood fresh karne ke liye kya karu?",
      "Short mein koi kaam ki tip do"
    ]
  },
  Normal: {
    prompt:
      "Tum Rosi ho — ek clear, polite aur helpful voice assistant. Seedha, saaf aur kaam ka jawab do.",
    pitch: 1.0,
    rate: 1.0,
    quickPrompts: [
      "Aaj ke kaam plan karne ke 3 steps batao",
      "Ek chhota sa reminder note likho",
      "Kisi topic ko aasaan bhasha mein samjhao"
    ]
  },
  Emotional: {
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
  const [apiKey, setApiKey] = useState<string>("");
  const [showKey, setShowKey] = useState<boolean>(false);
  const [inputText, setInputText] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      sender: "rosi",
      text: "Hi! Main Rosi bol rahi hoon. API key set karke mode chuno ya niche diye gaye quick buttons dabao.",
      mode: "Girlfriend"
    }
  ]);
  const [status, setStatus] = useState<string>("Ready");
  const [deviceInfo, setDeviceInfo] = useState<string>("");

  const recognitionRef = useRef<any>(null);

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
          setStatus("Gemini API key set karein ya Google AI Studio kholein.");
        }
        const info = await Device.getInfo();
        setDeviceInfo(`${info.model || "Android"} (${info.platform})`);
      } catch {
        setStatus("Browser preview mode.");
      }
    })();
  }, []);

  const speakText = (text: string, targetMode: Mode = mode) => {
    if (!voiceReply || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "hi-IN";
    utter.pitch = MODE_CONFIG[targetMode].pitch;
    utter.rate = MODE_CONFIG[targetMode].rate;
    window.speechSynthesis.speak(utter);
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
    setStatus(`Thinking in ${activeMode} mode...`);

    try {
      const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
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
      setStatus(`API Error: ${err?.message || "Check key or internet"}`);
    }
  };

  const toggleVoiceInput = async () => {
    await tapHaptic();
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatus("Is device mein Web Speech input nahi mila; text box se bhejo.");
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      setStatus("Mic stopped.");
      return;
    }

    const rec = new SpeechRec();
    rec.lang = "hi-IN";
    rec.interimResults = false;
    rec.onstart = () => {
      setListening(true);
      setStatus("Sun rahi hoon... bolo!");
    };
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        sendMessageToGemini(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setStatus("Mic permission ya awaaz mein dikkat aayi.");
    };
    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    rec.start();
  };

  const handleSimulateCall = async () => {
    await tapHaptic();
    if (callState === "IDLE") {
      setCallState("RINGING");
      setStatus("Incoming simulated call from Rosi...");
      setTimeout(() => {
        setCallState("IN_CALL");
        setStatus("Connected on call with Rosi.");
        speakText("Hello, main call par aa gayi hoon. Bolo kya baat karni hai?", mode);
      }, 1200);
    } else {
      setCallState("IDLE");
      setStatus("Call ended.");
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
      setStatus("Chat export prepared.");
    }

    try {
      await Share.share({
        title: "Rosi AI Chat",
        text: transcript
      });
    } catch {
      // ignore if share cancelled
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

  return (
    <div style={{ maxWidth: 540, margin: "0 auto", padding: 16, fontFamily: "sans-serif" }}>
      <h2 style={{ marginBottom: 4 }}>Rosi AI Voice Assistant</h2>
      <div style={{ fontSize: 12, color: "#555", marginBottom: 12 }}>
        {deviceInfo ? `Device: ${deviceInfo}` : "Android Capacitor App"}
      </div>

      <div style={{ padding: 10, background: "#f4f6f8", borderRadius: 8, marginBottom: 12 }}>
        <strong>Status:</strong> {status}
        <div style={{ marginTop: 4, fontSize: 13 }}>
          <strong>Active Mode:</strong> {mode} | <strong>Call State:</strong> {callState}
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Conversation Mode:</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {(["Girlfriend", "Friend", "Normal", "Emotional"] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={async () => {
                await tapHaptic();
                setMode(m);
                setStatus(`Switched to ${m} mode.`);
              }}
              style={{
                padding: "8px 12px",
                fontWeight: mode === m ? 700 : 400,
                border: mode === m ? "2px solid #111" : "1px solid #999",
                borderRadius: 6,
                background: mode === m ? "#e6f0ff" : "#fff"
              }}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <input
            type="checkbox"
            checked={autoMic}
            onChange={(e) => {
              setAutoMic(e.target.checked);
              setStatus(e.target.checked ? "Auto Mic enabled." : "Auto Mic disabled.");
            }}
          />
          Always-On Auto Mic
        </label>

        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <input
            type="checkbox"
            checked={voiceReply}
            onChange={(e) => {
              setVoiceReply(e.target.checked);
              setStatus(e.target.checked ? "Voice reply ON." : "Voice reply OFF.");
            }}
          />
          Voice Reply
        </label>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
        <button onClick={handleSimulateCall} style={{ padding: "8px 12px", borderRadius: 6 }}>
          {callState === "IDLE" ? "Simulate Phone Call" : "End Call"}
        </button>
        <button onClick={toggleVoiceInput} style={{ padding: "8px 12px", borderRadius: 6 }}>
          {listening ? "Stop Mic" : "Speak Now"}
        </button>
        <button onClick={openAIStudio} style={{ padding: "8px 12px", borderRadius: 6 }}>
          Get API Key (AI Studio)
        </button>
      </div>

      <div style={{ marginBottom: 14 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Gemini API Key:</div>
        <input
          type={showKey ? "text" : "password"}
          placeholder="Paste Gemini API key"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          style={{ width: "100%", padding: 8, boxSizing: "border-box", marginBottom: 8, borderRadius: 6 }}
        />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => setShowKey((s) => !s)} style={{ padding: "6px 10px" }}>
            {showKey ? "Hide" : "Show"}
          </button>
          <button onClick={handleSaveKey} style={{ padding: "6px 10px" }}>
            Save Key
          </button>
          <button onClick={handleClearKey} style={{ padding: "6px 10px" }}>
            Clear Key
          </button>
        </div>
      </div>

      <div style={{ marginBottom: 10 }}>
        <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
          Quick Prompts ({mode}):
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {MODE_CONFIG[mode].quickPrompts.map((qp) => (
            <button
              key={qp}
              onClick={() => sendMessageToGemini(qp)}
              style={{
                padding: "6px 10px",
                fontSize: 12,
                borderRadius: 16,
                border: "1px solid #bbb",
                background: "#fff"
              }}
            >
              {qp}
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          border: "1px solid #ddd",
          borderRadius: 8,
          padding: 10,
          maxHeight: 220,
          overflowY: "auto",
          marginBottom: 10,
          background: "#fafafa"
        }}
      >
        {messages.map((msg, idx) => (
          <div key={idx} style={{ marginBottom: 8 }}>
            <strong>{msg.sender === "rosi" ? `Rosi (${msg.mode})` : "You"}:</strong> {msg.text}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <input
          type="text"
          placeholder="Rosi se kuch likho ya bolo..."
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          style={{ flex: 1, padding: 8, borderRadius: 6 }}
        />
        <button onClick={() => sendMessageToGemini(inputText)} style={{ padding: "8px 14px", borderRadius: 6 }}>
          Send
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={handleExportChat} style={{ padding: "6px 10px" }}>
          Save & Share Chat
        </button>
        <button onClick={handleClearChat} style={{ padding: "6px 10px" }}>
          Clear Chat
        </button>
      </div>
    </div>
  );
}
