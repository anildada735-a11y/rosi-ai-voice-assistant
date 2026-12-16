import React, { useEffect, useState } from 'react';

type Mode = 'Girlfriend' | 'Friend' | 'Normal' | 'Emotional';
type CallState = 'IDLE' | 'RINGING' | 'IN_CALL';

export default function App() {
  const [mode, setMode] = useState<Mode>(() => {
    const saved = localStorage.getItem('rosi_mode') as Mode | null;
    return saved || 'Normal';
  });
  const [autoMic, setAutoMic] = useState<boolean>(() => {
    const saved = localStorage.getItem('rosi_auto_mic');
    return saved === null ? true : saved === 'true';
  });
  const [callState, setCallState] = useState<CallState>('IDLE');
  const [apiKey, setApiKey] = useState<string>(() => {
    return localStorage.getItem('rosi_gemini_api_key') || '';
  });
  const [showKey, setShowKey] = useState<boolean>(false);
  const [status, setStatus] = useState<string>('Ready — Auto Mic ON');

  useEffect(() => {
    localStorage.setItem('rosi_mode', mode);
  }, [mode]);

  useEffect(() => {
    localStorage.setItem('rosi_auto_mic', String(autoMic));
  }, [autoMic]);

  const saveApiKey = () => {
    const cleanKey = apiKey.trim();
    setApiKey(cleanKey);
    if (cleanKey) {
      localStorage.setItem('rosi_gemini_api_key', cleanKey);
      setStatus(`API Key saved locally — Mode: ${mode}`);
    } else {
      setStatus('Please enter a valid Gemini API key.');
    }
  };

  const clearApiKey = () => {
    setApiKey('');
    localStorage.removeItem('rosi_gemini_api_key');
    setStatus('API Key cleared.');
  };

  const openAccessibilitySettings = () => {
    const bridge = (window as any)?.RosiNativeBridge;
    if (bridge?.openAccessibilitySettings) {
      bridge.openAccessibilitySettings();
      setStatus('Opening Android Accessibility Settings...');
    } else {
      setStatus('Accessibility Settings direct intent works inside Android APK native bridge.');
    }
  };

  const toggleCallSimulation = () => {
    if (callState === 'IDLE') {
      setCallState('IN_CALL');
      setStatus('Paused for Phone Call — Mic & Audio yielded to call');
    } else {
      setCallState('IDLE');
      setStatus(autoMic ? 'Call ended — Resumed Auto Mic' : 'Call ended — Mic off');
    }
  };

  return (
    <div style={{ fontFamily: 'sans-serif', padding: '20px', maxWidth: '540px', margin: '0 auto' }}>
      <h2>Rosi AI Voice Assistant</h2>
      <p><strong>Status:</strong> {status}</p>
      <p><strong>Active Mode:</strong> {mode} | <strong>Call State:</strong> {callState}</p>

      <div style={{ marginBottom: '14px' }}>
        <div><strong>Conversation Mode:</strong></div>
        {(['Girlfriend', 'Friend', 'Normal', 'Emotional'] as Mode[]).map((m) => (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setStatus(`Switched to ${m} Mode`);
            }}
            style={{
              marginRight: '6px',
              marginTop: '6px',
              padding: '7px 11px',
              fontWeight: mode === m ? 'bold' : 'normal',
            }}
          >
            {m}
          </button>
        ))}
      </div>

      <div style={{ marginBottom: '14px' }}>
        <label>
          <input
            type="checkbox"
            checked={autoMic && callState === 'IDLE'}
            disabled={callState !== 'IDLE'}
            onChange={(e) => {
              setAutoMic(e.target.checked);
              setStatus(e.target.checked ? 'Auto Mic ON' : 'Mic Paused');
            }}
          />{' '}
          Always-On Auto Mic
        </label>
        <button
          onClick={toggleCallSimulation}
          style={{ marginLeft: '12px', padding: '6px 10px' }}
        >
          {callState === 'IDLE' ? 'Simulate Phone Call' : 'End Phone Call'}
        </button>
      </div>

      <div style={{ marginBottom: '14px' }}>
        <div><strong>Gemini API Key:</strong></div>
        <input
          type={showKey ? 'text' : 'password'}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="Paste Gemini API key"
          style={{ width: '100%', padding: '8px', marginTop: '4px', boxSizing: 'border-box' }}
        />
        <div style={{ marginTop: '6px' }}>
          <button onClick={() => setShowKey((s) => !s)} style={{ marginRight: '6px', padding: '6px 10px' }}>
            {showKey ? 'Hide' : 'Show'}
          </button>
          <button onClick={saveApiKey} style={{ marginRight: '6px', padding: '6px 10px' }}>
            Save Key
          </button>
          <button onClick={clearApiKey} style={{ padding: '6px 10px' }}>
            Clear Key
          </button>
        </div>
      </div>

      <button onClick={openAccessibilitySettings} style={{ padding: '8px 14px' }}>
        Accessibility Settings
      </button>
    </div>
  );
}
