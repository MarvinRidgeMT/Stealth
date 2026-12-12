"use client";

/**
 * Microphone capture for the pa-ta-ka task. Raw samples are kept in memory only, analysed on this
 * device with motor-core's analyzeVoice, then dropped. No recorder, no file, no upload.
 */
export class MicError extends Error {
  constructor(readonly title: string, readonly help: string) {
    super(title);
  }
}

export type MicCapture = {
  sampleRate: number;
  /** Recent loudness 0..1, for a live level meter. */
  level: () => number;
  /** Stops the microphone and returns all samples captured since start. */
  stop: () => Promise<Float32Array>;
};

function micError(err: unknown): MicError {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return new MicError(
      "Microphone access is turned off for this page.",
      "Select the microphone icon in your browser's address bar, choose Allow, then try again.",
    );
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return new MicError("No microphone was found.", "Connect a microphone or headset, then try again.");
  if (name === "NotReadableError" || name === "AbortError")
    return new MicError("Another app is using the microphone.", "Close calls or recording apps, then try again.");
  return new MicError("The microphone didn't start.", "Reload the page and try again.");
}

function concat(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export async function startMic(): Promise<MicCapture> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new MicError("This browser can't use the microphone.", "Try a recent version of Chrome, Edge, Safari or Firefox.");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: false,
      // Raw-ish signal: processing that gates quiet syllables would hide the onsets we count.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
  } catch (err) {
    throw micError(err);
  }

  const Ctor: typeof AudioContext =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctor();
  await ctx.resume().catch(() => {});
  const source = ctx.createMediaStreamSource(stream);
  const chunks: Float32Array[] = [];
  let rms = 0;
  const onChunk = (c: Float32Array) => {
    chunks.push(c);
    let s = 0;
    for (let i = 0; i < c.length; i++) s += c[i] * c[i];
    rms = rms * 0.6 + Math.sqrt(s / Math.max(c.length, 1)) * 0.4;
  };

  let node: AudioNode;
  let cleanupNode: () => void;
  try {
    if (!ctx.audioWorklet) throw new Error("no AudioWorklet");
    await ctx.audioWorklet.addModule("/pcm-capture-worklet.js");
    const w = new AudioWorkletNode(ctx, "pcm-capture", { numberOfInputs: 1, numberOfOutputs: 0 });
    w.port.onmessage = (e: MessageEvent<Float32Array>) => onChunk(e.data);
    source.connect(w);
    node = w;
    cleanupNode = () => {
      w.port.onmessage = null;
      w.disconnect();
    };
  } catch {
    // Fallback for browsers without AudioWorklet. ScriptProcessor is deprecated but widely supported.
    const sp = ctx.createScriptProcessor(4096, 1, 1);
    const sink = ctx.createGain();
    sink.gain.value = 0; // keep the graph running without playing the microphone back
    sp.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
    source.connect(sp);
    sp.connect(sink);
    sink.connect(ctx.destination);
    node = sp;
    cleanupNode = () => {
      sp.onaudioprocess = null;
      sp.disconnect();
      sink.disconnect();
    };
  }
  void node;

  return {
    sampleRate: ctx.sampleRate,
    level: () => Math.min(1, rms * 6),
    stop: async () => {
      cleanupNode();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => {});
      const pcm = concat(chunks);
      chunks.length = 0;
      return pcm;
    },
  };
}
