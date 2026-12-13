import { useEffect, useMemo, useRef, useState } from "react";
import type { TreeData } from "../model";
import { SHARE_SIZE, renderShareCard, shareFileName } from "../lib/shareRender";
import type { ShareFormat } from "../lib/shareRender";
import { shareModel, shareUrl } from "../lib/shareHighlights";
import { Modal } from "./Modal";

type Status = { kind: "ok" | "error"; text: string } | null;

/** The share card: a live preview of the generated image, in two formats, with download, copy and share actions. */
export function ShareModal({ data, onClose }: { data: TreeData; onClose: () => void }) {
  const model = useMemo(() => shareModel(data), [data]);
  const [format, setFormat] = useState<ShareFormat>("landscape");
  const [hideName, setHideName] = useState(false);
  const [hideHindsight, setHideHindsight] = useState(false);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const urlRef = useRef<string | null>(null);

  // Redraw whenever an option changes; the preview is a blob: URL, revoked when replaced.
  useEffect(() => {
    let live = true;
    setBlob(null);
    setFailed(false);
    renderShareCard(data, model, { format, hideName, hideHindsight })
      .then((b) => {
        if (!live) return;
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        const u = URL.createObjectURL(b);
        urlRef.current = u;
        setBlob(b);
        setUrl(u);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [data, model, format, hideName, hideHindsight]);
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const fileName = shareFileName(data, format, hideName);
  const file = useMemo(() => (blob ? new File([blob], fileName, { type: "image/png" }) : null), [blob, fileName]);
  const canCopyImage = typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
  const canShareFile = !!file && typeof navigator.share === "function" && !!navigator.canShare?.({ files: [file] });
  const say = (kind: "ok" | "error", text: string) => setStatus({ kind, text });

  const download = () => {
    if (!blob || !url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    say("ok", "Downloaded.");
  };
  const copyImage = async () => {
    if (!blob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      say("ok", "Image copied.");
    } catch {
      say("error", "Your browser wouldn't copy the image. Try Download.");
    }
  };
  const share = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: "FPLTree", text: "What if I hadn't? My FPL season as a tree", url: shareUrl(window.location.href) });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) say("error", "Couldn't open the share sheet.");
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(window.location.href));
      say("ok", "Link copied.");
    } catch {
      say("error", "Couldn't copy the link.");
    }
  };

  const { w, h } = SHARE_SIZE[format];
  return (
    <Modal title="Share your season" titleId="share-title" onClose={onClose} wide>
      <div className="share">
        <div className="share__opts">
          <div className="seg" role="group" aria-label="Image format">
            <button type="button" className={`seg__btn${format === "landscape" ? " is-on" : ""}`} aria-pressed={format === "landscape"} onClick={() => setFormat("landscape")}>
              Landscape <small>1200&times;630</small>
            </button>
            <button type="button" className={`seg__btn${format === "portrait" ? " is-on" : ""}`} aria-pressed={format === "portrait"} onClick={() => setFormat("portrait")}>
              Portrait <small>1080&times;1350</small>
            </button>
          </div>
          <label className="check">
            <input type="checkbox" checked={hideName} onChange={(e) => setHideName(e.target.checked)} />
            <span>Hide team name</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={hideHindsight} onChange={(e) => setHideHindsight(e.target.checked)} />
            <span>Hide hindsight points</span>
          </label>
        </div>

        <div className={`share__preview share__preview--${format}`} style={{ aspectRatio: `${w} / ${h}` }}>
          {url && blob ? <img src={url} alt={`Share card: ${model.total} points through GW${model.latestGw}`} width={w} height={h} /> : <span className="muted">{failed ? "Couldn't draw the image in this browser." : "Drawing\u2026"}</span>}
        </div>

        <div className="share__actions">
          <button type="button" className="btn btn--primary" onClick={download} disabled={!blob}>
            Download PNG
          </button>
          <button type="button" className="btn" onClick={copyImage} disabled={!blob || !canCopyImage} title={canCopyImage ? undefined : "Your browser can't copy images"}>
            Copy image
          </button>
          {canShareFile && (
            <button type="button" className="btn" onClick={share}>
              Share&hellip;
            </button>
          )}
          <button type="button" className="btn" onClick={copyLink}>
            Copy link
          </button>
        </div>
        <p className={`share__status${status?.kind === "error" ? " is-error" : ""}`} role="status" aria-live="polite">
          {status?.text ?? "The card always sums up your whole season through the latest GW. Best captain and Best 11 show how many more points your real squad would have scored with hindsight picks."}
        </p>
      </div>
    </Modal>
  );
}
