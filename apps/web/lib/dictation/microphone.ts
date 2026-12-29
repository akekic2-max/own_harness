/** Das Tempo, in dem die Spracherkennung den Ton erwartet. */
const SAMPLE_RATE = 16_000;
/** Darunter enthält eine Aufnahme noch keinen Ton. */
const HEADER_ONLY_BYTES = 500;

export type Recording = {
  /** Beendet die Aufnahme und liefert den Ton. */
  stop: () => Promise<Float32Array>;
  /** Beendet die Aufnahme und verwirft sie. */
  cancel: () => void;
};

/** Startet eine Aufnahme. Der Browser fragt beim ersten Mal, ob er das Mikrofon nutzen darf. */
export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  recorder.ondataavailable = (event) => parts.push(event.data);
  const ended = new Promise((resolve) => (recorder.onstop = resolve));
  recorder.start();

  // Erst wenn das Mikrofon frei ist, erlischt auch seine Anzeige im Browser.
  function cancel() {
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  }

  async function stop() {
    cancel();
    await ended;
    return toSamples(new Blob(parts));
  }

  return { stop, cancel };
}

// Der Browser entpackt die Aufnahme und rechnet sie dabei auf das richtige Tempo um.
async function toSamples(audio: Blob): Promise<Float32Array> {
  const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  try {
    const decoded = await decoder.decodeAudioData(await audio.arrayBuffer());
    return decoded.getChannelData(0);
  } catch (error) {
    // Nach einem Doppelklick steht nur der Kopf der Datei da, noch ohne Ton.
    if (audio.size < HEADER_ONLY_BYTES) return new Float32Array();
    throw error;
  }
}
