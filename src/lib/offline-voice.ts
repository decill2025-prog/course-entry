// KittenTTS (nano 0.8, voice "Bella") running on-device via WebAssembly. Browser-only: call from handlers/effects.
// Model, code and wasm are fetched once while online and kept by the service worker + Cache API for offline use.
type Kitten = { generate: (t: string, o: { voice: string }) => Promise<{ toAudioBuffer: (c: AudioContext) => AudioBuffer }> };
let ttsP: Promise<Kitten> | null = null;
let ctx: AudioContext | null = null;
let src: AudioBufferSourceNode | null = null;

const URL_ = "https://esm.sh/kitten-tts-js@0.1.2";

export function loadKitten(): Promise<Kitten> {
  if (!ttsP) {
    ttsP = import(/* @vite-ignore */ URL_)
      .then((m: { KittenTTS: { from_pretrained: (id: string) => Promise<Kitten> } }) => m.KittenTTS.from_pretrained("KittenML/kitten-tts-nano-0.8"))
      .catch((e) => { ttsP = null; throw e; });
  }
  return ttsP;
}

export const kittenReady = () => localStorage.getItem("nexus.kitten") === "1";

/** Download the offline voice in the background (only on Wi-Fi-ish / installed app). */
export async function warmKitten() {
  try { const t = await loadKitten(); await t.generate("Ready.", { voice: "Bella" }); localStorage.setItem("nexus.kitten", "1"); return true; }
  catch (e) { console.warn("offline voice not ready", e); return false; }
}

export function stopKitten() { try { src?.stop(); } catch { /* ignore */ } src = null; }

export async function speakOffline(text: string, onEnd?: () => void, shared?: AudioContext | null, onProgress?: (wordIndex: number) => void): Promise<boolean> {
  try {
    const t = await loadKitten();
    stopKitten();
    // Reuse the AudioContext the app unlocked inside the user's tap when one is passed, so mobile autoplay allows it.
    if (shared) ctx = shared; else ctx ??= new AudioContext();
    if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
    const sentences = text.match(/[^.!?]+[.!?]*/g) ?? [text];
    const totalWords = Math.max(1, text.trim().split(/\s+/).length);
    let completedWords = 0;
    let stopped = false;
    for (const s of sentences) {
      const a = await t.generate(s.trim(), { voice: "Bella" });
      if (stopped) break;
      const phraseWords = Math.max(1, s.trim().split(/\s+/).length);
      await new Promise<void>((res) => {
        const audioContext = ctx;
        if (!audioContext) { res(); return; }
        const node = audioContext.createBufferSource();
        const audioBuffer = a.toAudioBuffer(audioContext);
        node.buffer = audioBuffer;
        node.connect(audioContext.destination);
        const activeNode = node;
        let frame = 0;
        const track = () => {
          if (src !== activeNode) return;
          const progress = audioBuffer.duration > 0 ? Math.min(1, (audioContext.currentTime - startedAt) / audioBuffer.duration) : 0;
          onProgress?.(Math.min(totalWords - 1, completedWords + Math.floor(progress * phraseWords)));
          if (progress < 1) frame = requestAnimationFrame(track);
        };
        const startedAt = audioContext.currentTime;
        node.onended = () => {
          cancelAnimationFrame(frame);
          if (src !== activeNode) stopped = true;
          completedWords += phraseWords;
          res();
        };
        src = node;
        node.start();
        frame = requestAnimationFrame(track);
      });
      if (stopped) return true;
    }
    onProgress?.(-1);
    onEnd?.();
    return true;
  } catch (e) { console.warn(e); return false; }
}
