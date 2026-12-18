import * as React from "react";
import { createRoot } from "react-dom/client";
import { BrandWordmark } from "./BrandMark";
import { getCaptureSettings } from "./capture-settings";
import { readCapture, stageCapture } from "./capture-store";
import { downloadFile } from "./utils";
import { followTheme } from "./theme";
import "./style.css";

type Phase = "idle" | "choosing" | "recording" | "paused" | "stopping";
type Surface = "browser" | "window" | "monitor";
type Capture = {
  id: string;
  blob: Blob;
  title: string;
  name: string;
  kind: "screenshot" | "video";
  action?: "clipboard" | "folder";
};
const maxRecordingBytes = 250 * 1024 * 1024;

async function screenFrame(stream: MediaStream) {
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = stream;
  try {
    await video.play();
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not capture this surface.");
    context.drawImage(video, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not capture this surface."));
      }, "image/png"),
    );
  } finally {
    video.srcObject = null;
  }
}

function DisplayCapture() {
  const stagedId = new URLSearchParams(location.search).get("capture");
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [surface, setSurface] = React.useState<Surface>("browser");
  const [audio, setAudio] = React.useState(false);
  const [capture, setCapture] = React.useState<Capture>();
  const [notice, setNotice] = React.useState(stagedId ? "Loading screenshot…" : "");
  const [opening, setOpening] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState("");
  const preview = React.useRef<HTMLVideoElement>(null);
  const stream = React.useRef<MediaStream>(null);
  const recorder = React.useRef<MediaRecorder>(null);
  const timeout = React.useRef<number | undefined>(undefined);

  React.useEffect(() => {
    void getCaptureSettings().then((settings) => setAudio(settings.recordAudio));
    if (!stagedId) return;
    void readCapture(stagedId)
      .then((staged) => {
        if (!staged) throw new Error("This screenshot expired. Capture it again.");
        setCapture({ ...staged, kind: "screenshot", name: "screenshot.png" });
        setNotice("");
      })
      .catch((cause: Error) => setNotice(cause.message));
  }, [stagedId]);

  React.useEffect(() => {
    if (!capture) return;
    const url = URL.createObjectURL(capture.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [capture]);

  function releaseStream() {
    clearTimeout(timeout.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (preview.current) preview.current.srcObject = null;
  }

  React.useEffect(() => releaseStream, []);

  async function openInCanvas(file: Capture) {
    setOpening(true);
    try {
      const id = await stageCapture({ blob: file.blob, title: file.title });
      const url = chrome.runtime.getURL(`canvas.html?${new URLSearchParams({ capture: id })}`);
      await chrome.tabs.create({ url });
      setNotice("Opened screenshot in TabsPlus Canvas.");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not open in Canvas.");
    } finally {
      setOpening(false);
    }
  }

  function stopRecording() {
    if (!recorder.current || recorder.current.state === "inactive") return;
    setPhase("stopping");
    recorder.current.stop();
    releaseStream();
  }

  async function startCapture(record: boolean) {
    setNotice("");
    setPhase("choosing");
    try {
      const source = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: surface, frameRate: { ideal: 30, max: 30 } },
        audio: record && audio,
      });
      stream.current = source;
      const settings = await getCaptureSettings();
      if (!record) {
        const blob = await screenFrame(source);
        releaseStream();
        const file: Capture = {
          id: crypto.randomUUID(),
          kind: "screenshot",
          blob,
          title: "Screen capture",
          name: "screen-capture.png",
        };
        setCapture(file);
        setPhase("idle");
        if (settings.screenshotAction === "canvas") {
          await openInCanvas(file);
        } else {
          setCapture({ ...file, action: settings.screenshotAction });
        }
        return;
      }

      const active = new MediaRecorder(source);
      const chunks: Blob[] = [];
      let bytes = 0;
      let failed = false;
      active.ondataavailable = ({ data }) => {
        if (!data.size) return;
        chunks.push(data);
        bytes += data.size;
        if (bytes >= maxRecordingBytes) stopRecording();
      };
      active.onerror = () => {
        failed = true;
        stopRecording();
      };
      active.onstop = () => {
        releaseStream();
        recorder.current = null;
        setPhase("idle");
        const blob = new Blob(chunks, { type: active.mimeType || "video/webm" });
        if (failed || !blob.size) {
          setNotice(failed ? "Chrome could not record this surface." : "There was no recording to save.");
          return;
        }
        const name = blob.type.includes("mp4") ? "screen-recording.mp4" : "screen-recording.webm";
        setCapture({ id: crypto.randomUUID(), kind: "video", blob, title: "Screen recording", name });
        setNotice(bytes >= maxRecordingBytes ? "Recording stopped at the local size limit." : "Recording ready.");
      };
      recorder.current = active;
      if (preview.current) preview.current.srcObject = source;
      source.getVideoTracks()[0]?.addEventListener("ended", stopRecording, { once: true });
      active.start(1000);
      timeout.current = window.setTimeout(stopRecording, settings.recordMaxMinutes * 60_000);
      setCapture(undefined);
      setPhase("recording");
    } catch (cause) {
      releaseStream();
      recorder.current = null;
      setPhase("idle");
      setNotice(
        cause instanceof DOMException && cause.name === "NotAllowedError"
          ? "Screen sharing was cancelled."
          : cause instanceof Error
            ? cause.message
            : "Screen capture failed.",
      );
    }
  }

  async function copyScreenshot(file: Capture) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": file.blob })]);
      setNotice("Screenshot copied to clipboard.");
    } catch {
      setNotice("Chrome could not copy the screenshot. You can save it to a folder.");
    }
  }

  const activeRecording = phase === "recording" || phase === "paused";
  const busy = phase !== "idle" || opening;
  return (
    <main className="panel-root" style={{ maxWidth: 760, margin: "0 auto" }}>
      <header className="panel-header">
        <BrandWordmark size={24} />
        <div className="panel-header-actions">
          <a className="p-btn ghost" href="canvas.html" style={{ textDecoration: "none" }}>
            Canvas
          </a>
          <a className="p-btn ghost" href="newtab.html" style={{ textDecoration: "none" }}>
            New Tab
          </a>
        </div>
      </header>
      <section className="card">
        <h1 className="card-title">{stagedId ? "Screenshot" : "Screen & tab capture"}</h1>
        {!stagedId && (
          <>
            <label className="inline-row">
              Surface preference
              <select
                className="p-select"
                value={surface}
                disabled={busy}
                onChange={(e) => setSurface(e.target.value as Surface)}
              >
                <option value="browser">Chrome tab</option>
                <option value="window">Application window</option>
                <option value="monitor">Entire screen</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={audio}
                disabled={busy}
                onChange={(e) => setAudio(e.target.checked)}
              />{" "}
              Include shared audio when available
            </label>
            {activeRecording ? (
              <div className="inline-row">
                <button
                  className="p-btn"
                  onClick={() => {
                    if (phase === "recording") {
                      recorder.current?.pause();
                      setPhase("paused");
                    } else {
                      recorder.current?.resume();
                      setPhase("recording");
                    }
                  }}
                >
                  {phase === "paused" ? "Resume recording" : "Pause recording"}
                </button>
                <button className="p-btn" onClick={stopRecording}>
                  Stop screen recording
                </button>
              </div>
            ) : (
              <div className="inline-row">
                <button className="p-btn primary" disabled={busy} onClick={() => void startCapture(false)}>
                  Take screenshot
                </button>
                <button className="p-btn" disabled={busy} onClick={() => void startCapture(true)}>
                  Start screen recording
                </button>
              </div>
            )}
            <video
              className="capture-preview"
              ref={preview}
              autoPlay
              playsInline
              muted
              hidden={!activeRecording}
              aria-label="Capture preview"
            />
          </>
        )}
        <p role="status">
          {phase === "choosing"
            ? "Waiting for a shared surface…"
            : phase === "recording"
              ? "Screen recording is in progress. Keep this tab open."
              : phase === "paused"
                ? "Recording paused."
                : notice}
        </p>
        {capture && previewUrl && (
          <>
            {capture.kind === "screenshot" ? (
              <img className="capture-preview" src={previewUrl} alt="Captured screenshot" />
            ) : (
              <video className="capture-preview" src={previewUrl} controls aria-label="Recorded video" />
            )}
            <div className="capture-actions">
              {capture.kind === "screenshot" && (
                <button
                  className={`p-btn${capture.action ? "" : " primary"}`}
                  disabled={busy}
                  onClick={() => void openInCanvas(capture)}
                >
                  Edit in Canvas
                </button>
              )}
              {capture.kind === "screenshot" && (
                <button
                  className={`p-btn${capture.action === "clipboard" ? " primary" : ""}`}
                  disabled={busy}
                  onClick={() => void copyScreenshot(capture)}
                >
                  Copy to clipboard
                </button>
              )}
              <button
                className={`p-btn${capture.action === "folder" || capture.kind === "video" ? " primary" : ""}`}
                disabled={busy}
                onClick={() => downloadFile(capture.blob, capture.name)}
              >
                Save to folder
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

followTheme();
createRoot(document.getElementById("root")!).render(<DisplayCapture />);
