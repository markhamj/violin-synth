const { useState, useRef, useEffect, useCallback } = React;

const SR = 44100, DUR = 4, DEF_FUND = 659.25, B = 4.4e-5;

// Measured amplitudes from E23.wav (normalized to H1 = 1.0)
const R_AMPS = [1.0, 3.198, 0.599, 0.139, 0.069, 0.036, 0.062, 0.114, 0.168];
// Decay time constants: H1–H5 measured, H6–H9 from power law τ(n) = 0.379·n^-0.76
const R_TAUS = [0.38, 0.23, 0.13, 0.17, 0.10, 0.097, 0.086, 0.077, 0.071];
const NUM_H = R_AMPS.length;
// Default brightness multiplier (scales all harmonic amplitudes)
const DEF_BRIGHT = 1.0;
// Pluck position parameter (0.10 = near bridge)
const PLUCK_POS = 0.10;
// Continuous pluck phase model: each harmonic offset by n·π·pluckPos
const R_PH = Array.from({ length: NUM_H }, (_, i) => {
  const n = i + 1;
  return n * Math.PI * PLUCK_POS;
});

function norm(buf) {
  let p = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > p) p = a;
  }
  if (p > 0) {
    const s = .85 / p;
    for (let i = 0; i < buf.length; i++) buf[i] *= s;
  }
  return buf;
}

function mkSynth(fund, nH, pFn) {
  const len = SR * DUR, buf = new Float32Array(len);
  for (let n = 1; n <= nH; n++) {
    const { f, a, tau, ph } = pFn(n);
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      buf[i] += a * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * t + ph);
    }
  }
  return norm(buf);
}
const sNaive = (f) =>
  mkSynth(f, 12, (n) => ({ f: n * f, a: 1 / n, tau: .35, ph: 0 }));
const sResearch = (f, brightness = DEF_BRIGHT) => {
  const len = SR * DUR, buf = new Float32Array(len);
  const rampSamples = Math.floor(SR * 0.002); // 2ms linear attack
  for (let n = 1; n <= NUM_H; n++) {
    const freq = n * f * Math.sqrt(1 + B * n * n),
      amp = R_AMPS[n - 1] * brightness,
      tau = R_TAUS[n - 1],
      ph = R_PH[n - 1];
    // Stop generating after 6×τ (signal is negligible)
    const stopSample = Math.min(len, Math.floor(tau * 6 * SR));
    for (let i = 0; i < stopSample; i++) {
      const t = i / SR;
      // 2ms linear ramp then exponential decay
      const env = (i < rampSamples ? i / rampSamples : 1) * Math.exp(-t / tau);
      buf[i] += amp * env * Math.sin(2 * Math.PI * freq * t + ph);
    }
  }
  return norm(buf);
};

function drawWave(cvs, data, color, prog) {
  if (!cvs || !data) return;
  const c = cvs.getContext("2d"),
    w = cvs.width,
    h = cvs.height,
    dpr = window.devicePixelRatio || 1;
  c.clearRect(0, 0, w, h);
  c.fillStyle = "#0a0c10";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "rgba(255,255,255,0.04)";
  c.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    c.beginPath();
    c.moveTo(0, (h / 4) * i);
    c.lineTo(w, (h / 4) * i);
    c.stroke();
  }
  const spp = Math.floor(data.length / (w / dpr)), mid = h / 2;
  const gm = (px) => {
    const s = px * spp;
    let m = 0;
    for (let j = s; j < s + spp && j < data.length; j++) {
      if (Math.abs(data[j]) > Math.abs(m)) m = data[j];
    }
    return m;
  };
  c.beginPath();
  c.moveTo(0, mid);
  for (let px = 0; px < w / dpr; px++) {
    c.lineTo(px * dpr, mid - gm(px) * mid * .9);
  }
  c.lineTo(w, mid);
  c.closePath();
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, color + "18");
  g.addColorStop(.5, color + "30");
  g.addColorStop(1, color + "18");
  c.fillStyle = g;
  c.fill();
  c.beginPath();
  for (let px = 0; px < w / dpr; px++) {
    const x = px * dpr, y = mid - gm(px) * mid * .9;
    px === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
  }
  c.strokeStyle = color;
  c.lineWidth = 1.5 * dpr;
  c.stroke();
  if (prog > 0 && prog < 1) {
    c.beginPath();
    c.moveTo(prog * w, 0);
    c.lineTo(prog * w, h);
    c.strokeStyle = "#fff";
    c.lineWidth = 1.5 * dpr;
    c.stroke();
  }
}

function drawOverlay(cvs, naiveData, researchData) {
  if (!cvs || !naiveData || !researchData) return;
  const c = cvs.getContext("2d"),
    w = cvs.width,
    h = cvs.height,
    dpr = window.devicePixelRatio || 1;
  c.clearRect(0, 0, w, h);
  c.fillStyle = "#0a0c10";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "rgba(255,255,255,0.04)";
  c.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    c.beginPath();
    c.moveTo(0, (h / 4) * i);
    c.lineTo(w, (h / 4) * i);
    c.stroke();
  }
  const spp = Math.floor(naiveData.length / (w / dpr)), mid = h / 2;
  const gm = (data, px) => {
    const s = px * spp;
    let m = 0;
    for (let j = s; j < s + spp && j < data.length; j++) {
      if (Math.abs(data[j]) > Math.abs(m)) m = data[j];
    }
    return m;
  };
  // Draw naive waveform (gray, semi-transparent)
  c.beginPath();
  for (let px = 0; px < w / dpr; px++) {
    const x = px * dpr, y = mid - gm(naiveData, px) * mid * .9;
    px === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
  }
  c.strokeStyle = "rgba(90,106,122,0.5)";
  c.lineWidth = 1.5 * dpr;
  c.stroke();
  // Draw research waveform (green, full opacity)
  c.beginPath();
  for (let px = 0; px < w / dpr; px++) {
    const x = px * dpr, y = mid - gm(researchData, px) * mid * .9;
    px === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
  }
  c.strokeStyle = "#58c4a0";
  c.lineWidth = 1.5 * dpr;
  c.stroke();
  // Legend
  c.font = `${10 * dpr}px "IBM Plex Mono",monospace`;
  c.fillStyle = "rgba(90,106,122,0.7)";
  c.fillText("naive", 8 * dpr, 14 * dpr);
  c.fillStyle = "#58c4a0";
  c.fillText("research", 60 * dpr, 14 * dpr);
}

function drawEnv(cvs, mode, brightness = 1) {
  if (!cvs) return;
  const c = cvs.getContext("2d"),
    w = cvs.width,
    h = cvs.height,
    dpr = window.devicePixelRatio || 1;
  c.clearRect(0, 0, w, h);
  c.fillStyle = "#0a0c10";
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "rgba(255,255,255,0.04)";
  c.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    c.beginPath();
    c.moveTo(0, (h / 4) * i);
    c.lineTo(w, (h / 4) * i);
    c.stroke();
  }
  const cols = ["#f47068", "#e8a838", "#58c4a0", "#5aa8e8", "#b888e0"],
    pad = 24 * dpr,
    pW = w - pad * 2,
    pH = h - pad * 2;
  let yM = 1;
  for (let n = 0; n < 5; n++) {
    const a = mode === "research" ? R_AMPS[n] : 1 / (n + 1);
    if (a > yM) yM = a;
  }
  yM *= 1.1;
  for (let n = 0; n < 5; n++) {
    const tau = mode === "research" ? R_TAUS[n] : .35;
    const amp = mode === "research" ? R_AMPS[n] * brightness : 1 / (n + 1);
    c.beginPath();
    for (let px = 0; px < pW; px++) {
      const t = (px / pW) * DUR,
        v = amp * Math.exp(-t / tau),
        x = pad + px,
        y = pad + pH * (1 - v / yM);
      px === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
    }
    c.strokeStyle = cols[n];
    c.lineWidth = 2 * dpr;
    c.stroke();
  }
  c.font = `${11 * dpr}px "IBM Plex Mono",monospace`;
  for (let n = 0; n < 5; n++) {
    c.fillStyle = cols[n];
    c.fillText(`H${n + 1}`, w - pad + 4 * dpr, pad + n * 16 * dpr);
  }
  c.fillStyle = "rgba(255,255,255,0.3)";
  c.font = `${10 * dpr}px "IBM Plex Mono",monospace`;
  c.fillText("0s", pad, h - 4 * dpr);
  c.fillText(`${DUR}s`, w - pad - 16 * dpr, h - 4 * dpr);
}

function Panel({ label, sublabel, color, data, acRef, tag }) {
  const cvRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const srcRef = useRef(null), animRef = useRef(null), stRef = useRef(0);
  const [prog, setProg] = useState(0);
  const setup = useCallback(() => {
    const c = cvRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    c.width = r.width * d;
    c.height = r.height * d;
  }, []);
  useEffect(() => {
    setup();
    window.addEventListener("resize", setup);
    return () => window.removeEventListener("resize", setup);
  }, [setup]);
  useEffect(() => {
    if (cvRef.current && data) drawWave(cvRef.current, data, color, prog);
  }, [data, color, prog]);
  const stop = useCallback(() => {
    if (srcRef.current) {
      try {
        srcRef.current.stop();
      } catch (e) {}
      srcRef.current = null;
    }
    if (animRef.current) cancelAnimationFrame(animRef.current);
    setPlaying(false);
    setProg(0);
  }, []);
  const play = useCallback(async () => {
    if (!data) return;
    if (playing) {
      stop();
      return;
    }
    const ctx = acRef.current;
    if (!ctx) return;
    if (ctx.state === "suspended") await ctx.resume();
    const ab = ctx.createBuffer(1, data.length, SR);
    ab.getChannelData(0).set(data);
    const s = ctx.createBufferSource();
    s.buffer = ab;
    s.connect(ctx.destination);
    s.start();
    srcRef.current = s;
    stRef.current = ctx.currentTime;
    setPlaying(true);
    s.onended = () => {
      setPlaying(false);
      setProg(0);
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
    const tick = () => {
      const p = Math.min((ctx.currentTime - stRef.current) / DUR, 1);
      setProg(p);
      if (p < 1) animRef.current = requestAnimationFrame(tick);
    };
    animRef.current = requestAnimationFrame(tick);
  }, [data, playing, stop, acRef]);
  useEffect(() => () => stop(), [stop]);
  return (
    <div
      style={{
        background: "#0a0c10",
        borderRadius: 12,
        border: `1px solid ${color}22`,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "14px 16px 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                display: "inline-block",
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: color,
                boxShadow: `0 0 8px ${color}60`,
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontFamily: '"IBM Plex Mono",monospace',
                fontSize: 13,
                fontWeight: 600,
                color: "#e8e8ec",
                letterSpacing: "0.03em",
                textTransform: "uppercase",
              }}
            >
              {label}
            </span>
            {tag && (
              <span
                style={{
                  fontFamily: '"IBM Plex Mono",monospace',
                  fontSize: 10,
                  color,
                  background: color + "15",
                  padding: "2px 6px",
                  borderRadius: 4,
                  letterSpacing: "0.05em",
                  whiteSpace: "nowrap",
                }}
              >
                {tag}
              </span>
            )}
          </div>
          <div
            style={{
              fontFamily: '"IBM Plex Mono",monospace',
              fontSize: 10,
              color: "rgba(255,255,255,0.35)",
              marginTop: 2,
              paddingLeft: 16,
            }}
          >
            {sublabel}
          </div>
        </div>
        <button
          onClick={play}
          disabled={!data}
          style={{
            width: 40,
            height: 40,
            borderRadius: "50%",
            flexShrink: 0,
            border: `1.5px solid ${data ? color : "rgba(255,255,255,0.1)"}`,
            background: playing ? color + "20" : "transparent",
            cursor: data ? "pointer" : "default",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: data ? 1 : .3,
            transition: "all 0.2s",
          }}
        >
          {playing
            ? (
              <svg width="14" height="14" viewBox="0 0 14 14">
                <rect x="2" y="1" width="3.5" height="12" rx="1" fill={color} />
                <rect
                  x="8.5"
                  y="1"
                  width="3.5"
                  height="12"
                  rx="1"
                  fill={color}
                />
              </svg>
            )
            : (
              <svg width="14" height="14" viewBox="0 0 14 14">
                <polygon
                  points="3,1 13,7 3,13"
                  fill={data ? color : "rgba(255,255,255,0.2)"}
                />
              </svg>
            )}
        </button>
      </div>
      <div style={{ padding: "0 8px 8px" }}>
        <canvas
          ref={cvRef}
          style={{
            width: "100%",
            height: 100,
            borderRadius: 6,
            display: "block",
          }}
        />
      </div>
    </div>
  );
}

window.ViolinSynthLab = function ViolinSynthLab() {
  const acRef = useRef(null);
  const [fund, setFund] = useState(DEF_FUND);
  const [naive, setNaive] = useState(null);
  const [research, setResearch] = useState(null);
  const [real, setReal] = useState(null);
  const [envMode, setEnvMode] = useState("research");
  const envRef = useRef(null);
  const overlayRef = useRef(null);
  const [bright, setBright] = useState(DEF_BRIGHT);

  useEffect(() => {
    acRef.current = new (window.AudioContext || window.webkitAudioContext)({
      sampleRate: SR,
    });
    return () => {
      acRef.current?.close();
    };
  }, []);
  useEffect(() => {
    setNaive(sNaive(fund));
    setResearch(sResearch(fund, bright));
  }, [fund, bright]);

  // Load E23.wav reference recording
  useEffect(() => {
    (async () => {
      try {
        const resp = await fetch("/e23.wav");
        const bytes = new Uint8Array(await resp.arrayBuffer());
        const ctx = acRef.current;
        if (!ctx) return;
        const decoded = await ctx.decodeAudioData(bytes.buffer);
        const ch = decoded.getChannelData(0);
        const len = SR * DUR, buf = new Float32Array(len);
        for (let i = 0; i < Math.min(ch.length, len); i++) buf[i] = ch[i];
        setReal(norm(buf));
      } catch (e) {
        console.log("Embedded audio decode error", e);
      }
    })();
  }, []);

  const handleUpload = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ab = await file.arrayBuffer();
    const ctx = acRef.current;
    if (!ctx) return;
    try {
      const decoded = await ctx.decodeAudioData(ab);
      const ch = decoded.getChannelData(0);
      const len = SR * DUR, buf = new Float32Array(len);
      for (let i = 0; i < Math.min(ch.length, len); i++) buf[i] = ch[i];
      setReal(norm(buf));
    } catch (err) {
      console.error(err);
    }
  }, []);

  const setupOverlay = useCallback(() => {
    const c = overlayRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    c.width = r.width * d;
    c.height = r.height * d;
    drawOverlay(c, naive, research);
  }, [naive, research]);
  useEffect(() => {
    setupOverlay();
    window.addEventListener("resize", setupOverlay);
    return () => window.removeEventListener("resize", setupOverlay);
  }, [setupOverlay]);

  const setupEnv = useCallback(() => {
    const c = envRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    c.width = r.width * d;
    c.height = r.height * d;
    drawEnv(c, envMode, bright);
  }, [envMode, bright]);
  useEffect(() => {
    setupEnv();
    window.addEventListener("resize", setupEnv);
    return () => window.removeEventListener("resize", setupEnv);
  }, [setupEnv]);

  const notes = [{ l: "E5", f: 659.25 }];
  const modes = ["research", "naive"];
  const btnStyle = (active) => ({
    fontFamily: '"IBM Plex Mono",monospace',
    fontSize: 10,
    padding: "4px 10px",
    borderRadius: 4,
    cursor: "pointer",
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    border: active
      ? "1px solid rgba(255,255,255,0.25)"
      : "1px solid rgba(255,255,255,0.06)",
    background: active ? "rgba(255,255,255,0.05)" : "transparent",
    color: active ? "#e8e8ec" : "rgba(255,255,255,0.35)",
  });

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#06080c",
        color: "#e8e8ec",
        fontFamily: '"IBM Plex Mono",monospace',
        padding: "20px 16px",
      }}
    >
      <div style={{ marginBottom: 24 }}>
        <h1
          style={{
            fontSize: 18,
            fontWeight: 600,
            margin: 0,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
          }}
        >
          Violin Synthesis Lab
        </h1>
        <div
          style={{ fontSize: 11, color: "rgba(255,255,255,0.3)", marginTop: 4 }}
        >
          B = {B} | 12H research / 12H naive | E23.m4a reference
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: 6,
          marginBottom: 20,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <span
          style={{
            fontSize: 10,
            color: "rgba(255,255,255,0.35)",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            marginRight: 4,
          }}
        >
          Fundamental
        </span>
        {notes.map((n) => (
          <button
            key={n.l}
            type="button"
            onClick={() => setFund(n.f)}
            style={{
              fontFamily: '"IBM Plex Mono",monospace',
              fontSize: 12,
              padding: "6px 14px",
              borderRadius: 6,
              cursor: "pointer",
              transition: "all 0.15s",
              border: fund === n.f
                ? "1px solid rgba(255,255,255,0.3)"
                : "1px solid rgba(255,255,255,0.08)",
              background: fund === n.f
                ? "rgba(255,255,255,0.06)"
                : "transparent",
              color: fund === n.f ? "#e8e8ec" : "rgba(255,255,255,0.4)",
            }}
          >
            {n.l} <span style={{ fontSize: 10, opacity: .5 }}>{n.f}Hz</span>
          </button>
        ))}
      </div>

      <div
        style={{
          display: "flex",
          gap: 12,
          marginBottom: 20,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <span
          style={{
            fontSize: 10,
            color: "rgba(255,255,255,0.35)",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            marginRight: 4,
          }}
        >
          Brightness
        </span>
        <input
          type="range"
          min="0.3"
          max="2.0"
          step="0.05"
          value={bright}
          onChange={(e) => setBright(parseFloat(e.target.value))}
          style={{ width: 120, accentColor: "#58c4a0" }}
        />
        <span
          style={{
            fontFamily: '"IBM Plex Mono",monospace',
            fontSize: 11,
            color: "rgba(255,255,255,0.5)",
          }}
        >
          {bright.toFixed(2)}×
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          marginBottom: 24,
        }}
      >
        <Panel
          label="Naive Synth"
          sublabel="12H, equal decay, pure harmonics, 1/n"
          color="#5a6a7a"
          data={naive}
          acRef={acRef}
          tag="baseline"
        />
        <Panel
          label="Research Synth"
          sublabel="9H from E23.wav, β=4.4e-5, measured τ, 2ms attack, pluck phase"
          color="#58c4a0"
          data={research}
          acRef={acRef}
          tag="your model"
        />
        <div
          style={{
            background: "#0a0c10",
            borderRadius: 12,
            border: "1px solid rgba(232,168,56,0.13)",
            overflow: "hidden",
          }}
        >
          <Panel
            label="Real Recording"
            sublabel="E23.m4a — open E pluck"
            color="#e8a838"
            data={real}
            acRef={acRef}
            tag="reference"
          />
          <div style={{ padding: "0 16px 14px" }}>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                cursor: "pointer",
                fontSize: 11,
                color: "#e8a838",
                padding: "6px 12px",
                border: "1px dashed rgba(232,168,56,0.3)",
                borderRadius: 6,
              }}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M7 1v9M3 6l4-5 4 5"
                  stroke="#e8a838"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M2 11h10"
                  stroke="#e8a838"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              Upload audio
              <input
                type="file"
                accept="audio/*"
                onChange={handleUpload}
                style={{ display: "none" }}
              />
            </label>
          </div>
        </div>
      </div>

      <div
        style={{
          background: "#0a0c10",
          borderRadius: 12,
          border: "1px solid rgba(255,255,255,0.05)",
          padding: 16,
          marginBottom: 12,
        }}
      >
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            marginBottom: 12,
          }}
        >
          Waveform Comparison
        </div>
        <canvas
          ref={overlayRef}
          style={{
            width: "100%",
            height: 140,
            borderRadius: 6,
            display: "block",
          }}
        />
      </div>

      <div
        style={{
          background: "#0a0c10",
          borderRadius: 12,
          border: "1px solid rgba(255,255,255,0.05)",
          padding: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
            }}
          >
            Decay Envelopes (H1-H5)
          </span>
          <div style={{ display: "flex", gap: 4 }}>
            {modes.map((m) => (
              <button
                key={m}
                onClick={() => setEnvMode(m)}
                style={btnStyle(envMode === m)}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <canvas
          ref={envRef}
          style={{
            width: "100%",
            height: 140,
            borderRadius: 6,
            display: "block",
          }}
        />
      </div>
    </div>
  );
};
