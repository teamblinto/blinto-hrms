import type { FileRef } from '@repo/types';
import { useRef, useState } from 'react';

import { fileUrl } from '@/lib/api-client';

import { Button } from './button';
import { Dialog } from './dialog';
import { Icon } from './icons';

const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4];

/** Image preview with zoom (zoom.js). Drag, scroll or the arrow keys move a zoomed image. */
export function ZoomImage({ src, alt }: { src: string; alt: string }): React.JSX.Element {
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  // dir: 1 in, -1 out, 0 back to 100%. The point at x, y stays in place; without one, the middle.
  const by = (dir: -1 | 0 | 1, x?: number, y?: number) => {
    const v = view.current;
    const img = v?.firstElementChild as HTMLImageElement | null | undefined;
    const i = ZOOMS.indexOf(zoom);
    const to = dir ? (ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, i + dir))] ?? 1) : 1;
    if (!v || !img || to === zoom) return;
    // The preview keeps its size, so the buttons don't move.
    if (!v.style.height) v.style.height = `${String(v.offsetHeight)}px`;
    const box = v.getBoundingClientRect();
    const a = img.getBoundingClientRect();
    const px = x ?? box.left + box.width / 2;
    const py = y ?? box.top + box.height / 2;
    const fx = (px - a.left) / (a.width || 1);
    const fy = (py - a.top) / (a.height || 1);
    img.style.width = `${String(to * 100)}%`;
    const n = img.getBoundingClientRect();
    v.scrollLeft += n.left + fx * n.width - px;
    v.scrollTop += n.top + fy * n.height - py;
    setZoom(to);
  };
  // Drag with the mouse. Touch already scrolls.
  const drag = (e: React.PointerEvent) => {
    const v = view.current;
    if (!v || e.pointerType !== 'mouse' || e.button || e.target === v) return;
    const x = e.clientX + v.scrollLeft;
    const y = e.clientY + v.scrollTop;
    const move = (m: PointerEvent) => {
      v.scrollLeft = x - m.clientX;
      v.scrollTop = y - m.clientY;
    };
    const end = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  };

  return (
    <div className="zoomer" data-z={zoom}>
      <div
        ref={view}
        className="zview"
        // Focusable so the arrow keys scroll a zoomed image.
        tabIndex={0}
        role="group"
        aria-label="Image preview"
        onDoubleClick={(e) => {
          by(zoom === 1 ? 1 : 0, e.clientX, e.clientY);
        }}
        onPointerDown={drag}
      >
        <img className="lfile" src={src} alt={alt} draggable={false} style={{ width: '100%' }} />
      </div>
      <div className="zbar">
        <button
          type="button"
          className="iconbtn"
          aria-label="Zoom out"
          aria-disabled={zoom === ZOOMS[0]}
          onClick={() => {
            by(-1);
          }}
        >
          <Icon name="minus" size={18} />
        </button>
        <button
          type="button"
          className="zpct"
          aria-label="Back to 100%"
          onClick={() => {
            by(0);
          }}
        >
          <span aria-live="polite">{zoom * 100}%</span>
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-label="Zoom in"
          aria-disabled={zoom === ZOOMS.at(-1)}
          onClick={() => {
            by(1);
          }}
        >
          <Icon name="plus" size={18} />
        </button>
      </div>
    </div>
  );
}

/** An image with zoom, or a PDF in the browser's own viewer (`fileBody`). */
export function FileBody({ file }: { file: FileRef }): React.JSX.Element {
  const src = `${fileUrl(file.id)}?view=1`;

  return file.contentType.startsWith('image/') ? (
    <ZoomImage src={src} alt={file.name} />
  ) : (
    <iframe className="lfile" src={src} title={file.name} />
  );
}

/** `fileLink` (leave.js): opens the file inside the app. */
export function FileLink({
  file,
  children = 'View',
}: {
  file: FileRef;
  children?: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        className="link"
        aria-label={`View ${file.name}`}
        onClick={() => {
          setOpen(true);
        }}
      >
        {children}
      </button>
      {open ? (
        <Dialog
          title={file.name}
          wide
          onClose={close}
          footer={
            <>
              <a className="btn" href={fileUrl(file.id)}>
                Download
              </a>
              <Button onClick={close}>Close</Button>
            </>
          }
        >
          <FileBody file={file} />
        </Dialog>
      ) : null}
    </>
  );
}
