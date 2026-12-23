"use client";

export interface MicRecorderHandle {
  stop: () => void;
}

/**
 * Starts a browser microphone recording session and resolves with a clean stop handle.
 */
export async function startMicRecording(options: {
  onComplete: (dataUrl: string, mimeType: string) => void;
  onError: (message: string) => void;
  maxDurationMs?: number;
}): Promise<MicRecorderHandle | null> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined"
  ) {
    options.onError("Your browser does not support microphone audio recording.");
    return null;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    let stopped = false;

    const autoStopTimer = options.maxDurationMs
      ? window.setTimeout(() => {
          if (!stopped && recorder.state === "recording") {
            recorder.stop();
          }
        }, options.maxDurationMs)
      : null;

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = () => {
      stopped = true;
      if (autoStopTimer) window.clearTimeout(autoStopTimer);
      stream.getTracks().forEach((t) => t.stop());
      const mimeType = recorder.mimeType || "audio/webm";
      const blob = new Blob(chunks, { type: mimeType });
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") {
          options.onComplete(reader.result, mimeType);
        }
      };
      reader.readAsDataURL(blob);
    };

    recorder.start();
    return {
      stop: () => {
        if (!stopped && recorder.state === "recording") {
          recorder.stop();
        }
      },
    };
  } catch (err) {
    options.onError(
      err instanceof Error ? err.message : "Microphone permission denied."
    );
    return null;
  }
}

/**
 * Reads an uploaded local audio sample (.wav/.mp3/.m4a/.webm) into a bounded Data URL.
 */
export function readAudioFileAsDataUrl(
  file: File,
  maxBytes = 4 * 1024 * 1024
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) {
      reject(
        new Error(
          "Audio sample is larger than 4 MB. Please use a clean 10-20s voice clip."
        )
      );
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read selected audio file."));
      }
    };
    reader.onerror = () => reject(new Error("Failed to read audio file."));
    reader.readAsDataURL(file);
  });
}
