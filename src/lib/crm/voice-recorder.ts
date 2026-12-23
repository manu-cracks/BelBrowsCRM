"use client";

export interface VoiceCaptureSession {
  stop: () => Promise<File | null>;
  cancel: () => void;
}

/** Codifica muestras PCM mono Float32 a Ogg/Opus (RFC 7845), formato nativo de notas de voz de WhatsApp. */
export async function encodePcmToOggOpus(
  chunks: Float32Array[],
  sampleRate: number,
  filename?: string
): Promise<File> {
  const totalSamples = chunks.reduce((sum, c) => sum + c.length, 0);
  if (totalSamples === 0) {
    throw new Error("No se capturó audio del micrófono.");
  }

  const { default: opus } = await import("@audio/encode-opus");
  const encoder = await opus({
    sampleRate,
    channels: 1,
    bitrate: 32,
    application: "voip",
  });

  const parts: Uint8Array[] = [];
  try {
    for (const chunk of chunks) {
      if (chunk.length === 0) continue;
      const encoded = encoder.encode([chunk]);
      if (encoded.length > 0) parts.push(encoded);
    }
    const tail = encoder.flush();
    if (tail.length > 0) parts.push(tail);
  } finally {
    encoder.free();
  }

  const totalBytes = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const name = filename || `nota-voz-${stamp}.ogg`;
  return new File([out], name, { type: "audio/ogg" });
}

/** Convierte audios .webm / .wav subidos desde PC/móvil a Ogg/Opus compatible con WhatsApp. */
export async function convertAudioToOggOpus(file: File): Promise<File> {
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const raw = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    const len = decoded.length;
    const mono = new Float32Array(len);
    const chCount = decoded.numberOfChannels;
    if (chCount === 1) {
      mono.set(decoded.getChannelData(0));
    } else {
      for (let ch = 0; ch < chCount; ch++) {
        const data = decoded.getChannelData(ch);
        for (let i = 0; i < len; i++) mono[i] += data[i] / chCount;
      }
    }
    const baseName = file.name.replace(/\.[^.]+$/, "") || "audio";
    return await encodePcmToOggOpus([mono], decoded.sampleRate, `${baseName}.ogg`);
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Graba desde el micrófono capturando PCM mono con Web Audio API y codificando a Ogg/Opus.
 * Evita los contenedores MP4 fragmentados de Chrome/Brave que Meta rechaza con código 131053.
 */
export async function startOggVoiceCapture(): Promise<VoiceCaptureSession> {
  if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Tu navegador no soporta grabación de micrófono.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });

  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === "suspended") {
    await audioCtx.resume();
  }

  const source = audioCtx.createMediaStreamSource(stream);
  // ScriptProcessorNode mantiene compatibilidad universal (Chrome, Brave, Edge, Firefox, Safari/iOS).
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let active = true;

  processor.onaudioprocess = (event) => {
    if (!active) return;
    const input = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  const cleanup = () => {
    active = false;
    try {
      processor.disconnect();
      source.disconnect();
      silentGain.disconnect();
    } catch {
      // nodos ya desconectados
    }
    stream.getTracks().forEach((t) => t.stop());
    audioCtx.close().catch(() => {});
  };

  return {
    cancel() {
      cleanup();
      chunks.length = 0;
    },
    async stop() {
      const sampleRate = audioCtx.sampleRate;
      cleanup();
      if (chunks.length === 0) return null;
      return await encodePcmToOggOpus(chunks, sampleRate);
    },
  };
}
