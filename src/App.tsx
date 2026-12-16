import React, { useEffect, useRef, useState } from "react";
import { GoogleGenAI } from "@google/genai";
import { Preferences } from "@capacitor/preferences";
import { Device } from "@capacitor/device";

type Mode = "Girlfriend" | "Friend" | "Normal" | "Emotional";

interface ChatMessage {
  sender: "user" | "rosi";
  text: string;
}

const MODE_PROMPTS: Record<Mode, string> = {
  Girlfriend:
    "Tum Rosi ho — pyaari, caring aur thodi naughty girlfriend. Hinglish ya Hindi mein warm, affectionate aur natural jawab do.",
  Friend:
    "Tum Rosi ho — ek cool, loyal aur bindaas dost. Casual Hindi/Hinglish mein friendly aur helpful baat karo.",
  Normal:
    "Tum Rosi ho — ek clear, polite aur helpful voice assistant. Seedha aur saaf jawab do.",
  Emotional:
    "Tum Rosi ho — samajhdar aur empathetic saathi. User ki bhavnao ko samajhkar shant aur dil se jawab do."
};

export default function App() {
  const [mode, setMode] = useState<Mode>("Girlfriend");
  const [callState, setCallState] = useState<"IDLE" | "RINGING" | "IN_CALL">("IDLE");
  const [autoMic, setAutoMic] = useState<boolean>(true);
  const [listening, setListening] = useState<boolean>(false);
  const [apiKey, setApiKey] = useState<string>("");
  const [showKey, setShowKey] = useState<boolean>(false);
  const [inputText, setInputText] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    { sender: "rosi", text: "Hi! Main Rosi bol rahi hoon. Mode chuno aur kuch pucho!" }
  ]);
  const [status, setStatus] = useState<string>("Ready");
  const [deviceInfo, setDeviceInfo] = useState<string>("");

  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    (async () => {
      try {
        const saved = await Preferences.get({ key: "GEMINI_API_KEY" });
        if (saved.value) {
          setApiKey(saved.value);
          setStatus("Saved Gemini API key loaded.");
        }
        const info = await Device.getInfo();
        setDeviceInfo(`${info.model || "Android"} (${info.platform})`);
      } catch {
        setStatus("Browser preview mode.");
      }
    })();
  }, []);

  const speakText = (text: string) => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "hi-IN";
      window.speechSynthesis.speak(utter);
    }
  };

  const handleSaveKey = async () => {
    if (!apiKey.trim()) {
      setStatus("Pehle Gemini API key paste karo.");
      return;
    }
    await Preferences.set({ key: "GEMINI_API_KEY", value: apiKey.trim() });
    setStatus("API key saved securely.");
  };

  const handleClearKey = async () => {
    await Preferences.remove({ key: "GEMINI_API_KEY" });
    setApiKey("");
    setStatus("API key cleared.");
  };

  const sendMessageToGemini = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean) return;
    if (!apiKey.trim()) {
      setStatus("Pehle Gemini API key dalkar Save Key dabao.");
      return;
    }

    setMessages((prev) => [...prev, { sender: "user", text: clean }]);
    setInputText("");
    setStatus(`Thinking in ${mode} mode...`);

    try {
      const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: clean,
        config: {
          systemInstruction: MODE_PROMPTS[mode]
        }
      });

      const reply = response.text || "Samajh nahi aaya, dobara bolo?";
      setMessages((prev) => [...prev, { sender: "rosi", text: reply }]);
      setStatus(`Replied in ${mode} mode.`);
      speakText(reply);
    } catch (err: any) {
      setStatus(`API Error: ${err?.message || "Check key or internet"}`);
    }
  };

  const toggleVoiceInput = () => {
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

  const handleSimulateCall = () => {
    if (callState === "IDLE") {
      setCallState("RINGING");
      setStatus("Incoming simulated call from Rosi...");
      setTimeout(() => {
        setCallState("IN_CALL");
        setStatus("Connected on call with Rosi.");
        speakText("Hello, main call par aa gayi hoon. Bolo kya baat karni hai?");
      }, 1200);
    } else {
      setCallState("IDLE");
      setStatus("Call ended.");
    }
  };

  return (
    <div style={{ maxWidth: 520, margin: "0 auto", padding: 16, fontFamily: "sans-serif" }}>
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
              onClick={() => {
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

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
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

        <button onClick={handleSimulateCall} style={{ padding: "8px 12px", borderRadius: 6 }}>
          {callState === "IDLE" ? "Simulate Phone Call" : "End Call"}
        </button>

        <button onClick={toggleVoiceInput} style={{ padding: "8px 12px", borderRadius: 6 }}>
          {listening ? "Stop Mic" : "Speak Now"}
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
        <div style={{ display: "flex", gap: 8 }}>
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
            <strong>{msg.sender === "rosi" ? `Rosi (${mode})` : "You"}:</strong> {msg.text}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8 }}>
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
    </div>
  );
}
