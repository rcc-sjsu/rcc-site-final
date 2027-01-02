'use client';

import { useState } from 'react';
import Cropper, { type Area } from 'react-easy-crop';
import { Loader2, RotateCcw, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export type CropPreset = { label: string; aspect: number | null };

/** The upload route's limits: keep the edited image well inside them. */
const MAX_EDGE = 2000;
const MAX_BYTES = 5 * 1024 * 1024;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read that image.'));
    image.src = src;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Draws the rotated image, cuts out the cropped area, scales it down to MAX_EDGE and encodes WebP (or JPEG). */
async function renderCrop(src: string, area: Area, rotation: number, name: string): Promise<File> {
  const image = await loadImage(src);
  const radians = (rotation * Math.PI) / 180;
  const sin = Math.abs(Math.sin(radians));
  const cos = Math.abs(Math.cos(radians));
  const rotatedWidth = image.naturalWidth * cos + image.naturalHeight * sin;
  const rotatedHeight = image.naturalWidth * sin + image.naturalHeight * cos;

  const rotated = document.createElement('canvas');
  rotated.width = Math.round(rotatedWidth);
  rotated.height = Math.round(rotatedHeight);
  const rctx = rotated.getContext('2d');
  if (!rctx) throw new Error('Image editing isn’t supported in this browser.');
  rctx.translate(rotated.width / 2, rotated.height / 2);
  rctx.rotate(radians);
  rctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);

  const scale = Math.min(1, MAX_EDGE / Math.max(area.width, area.height));
  const output = document.createElement('canvas');
  output.width = Math.max(1, Math.round(area.width * scale));
  output.height = Math.max(1, Math.round(area.height * scale));
  const octx = output.getContext('2d');
  if (!octx) throw new Error('Image editing isn’t supported in this browser.');
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(rotated, area.x, area.y, area.width, area.height, 0, 0, output.width, output.height);

  // Browsers that can't encode WebP hand back PNG; use JPEG for those instead.
  let blob = await toBlob(output, 'image/webp', 0.9);
  let type = 'image/webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await toBlob(output, 'image/jpeg', 0.9);
    type = 'image/jpeg';
  }
  if (blob && blob.size > MAX_BYTES) blob = await toBlob(output, type, 0.75);
  if (!blob) throw new Error('Could not save the edited image.');
  const base = name.replace(/\.[^.]+$/, '') || 'image';
  return new File([blob], `${base}.${type === 'image/webp' ? 'webp' : 'jpg'}`, { type });
}

/**
 * Crop, zoom and rotate a dropped or chosen image before it is uploaded. Opens whenever `file` is set; confirming
 * hands back the edited file, “Use original” the untouched one.
 */
export default function ImageEditorDialog({
  file,
  presets,
  round = false,
  onCancel,
  onConfirm,
}: {
  file: File | null;
  /** crop shapes to choose from; the first is selected */
  presets: CropPreset[];
  /** show a round crop guide (headshots) */
  round?: boolean;
  onCancel: () => void;
  onConfirm: (file: File) => void;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={Boolean(file)} onOpenChange={(open) => !open && !saving && onCancel()}>
      <DialogContent
        data-workspace=""
        showCloseButton={!saving}
        className="gap-0 overflow-hidden rounded-[var(--ws-radius-lg)] p-0 shadow-ws-overlay ring-ws-border sm:max-w-2xl"
      >
        {/* keyed by the file: a new image starts with fresh crop, zoom and rotation */}
        {file && (
          <ImageEditor
            key={`${file.name}:${file.size}:${file.lastModified}`}
            file={file}
            presets={presets}
            round={round}
            saving={saving}
            onSavingChange={setSaving}
            onCancel={onCancel}
            onConfirm={onConfirm}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ImageEditor({
  file,
  presets,
  round,
  saving,
  onSavingChange,
  onCancel,
  onConfirm,
}: {
  file: File;
  presets: CropPreset[];
  round: boolean;
  saving: boolean;
  onSavingChange: (saving: boolean) => void;
  onCancel: () => void;
  onConfirm: (file: File) => void;
}) {
  // Freed when the editor closes through its buttons; a dismissal leaves it for the page's unload.
  const [src] = useState(() => URL.createObjectURL(file));
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [presetIndex, setPresetIndex] = useState(0);
  const [area, setArea] = useState<Area | null>(null);
  const [naturalAspect, setNaturalAspect] = useState(1);
  const [error, setError] = useState('');

  const preset = presets[presetIndex] ?? presets[0];
  const aspect = preset?.aspect ?? (rotation % 180 === 0 ? naturalAspect : 1 / naturalAspect);

  function finish(result: File | null) {
    URL.revokeObjectURL(src);
    if (result) onConfirm(result);
    else onCancel();
  }

  async function confirm() {
    if (!area) return;
    onSavingChange(true);
    setError('');
    try {
      const edited = await renderCrop(src, area, rotation, file.name);
      onSavingChange(false);
      finish(edited);
    } catch (caught) {
      onSavingChange(false);
      setError(caught instanceof Error ? caught.message : 'Could not save the edited image.');
    }
  }

  return (
    <>
      <DialogHeader className="border-b border-ws-border px-5 py-4 pr-14">
        <DialogTitle className="text-base font-semibold text-ws-text">Edit image</DialogTitle>
        <DialogDescription className="text-[13px] text-ws-muted">
          Drag to reposition. Zoom and rotate to frame it, then save.
        </DialogDescription>
      </DialogHeader>

      <div className="relative h-[min(60vh,26rem)] bg-[#1b1f24]">
        <Cropper
          image={src}
          crop={crop}
          zoom={zoom}
          rotation={rotation}
          aspect={aspect}
          cropShape={round ? 'round' : 'rect'}
          showGrid={!round}
          minZoom={1}
          maxZoom={4}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_, pixels) => setArea(pixels)}
          onMediaLoaded={({ naturalWidth, naturalHeight }) => setNaturalAspect(naturalWidth / naturalHeight)}
        />
      </div>

      <div className="grid gap-3 border-t border-ws-border px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {presets.length > 1 && (
            <div role="group" aria-label="Crop shape" className="flex items-center gap-0.5">
              {presets.map((option, index) => (
                <Button
                  key={option.label}
                  type="button"
                  variant="ws-ghost"
                  size="ws-sm"
                  aria-pressed={index === presetIndex}
                  onClick={() => setPresetIndex(index)}
                  className={cn(
                    index === presetIndex &&
                      'bg-ws-surface text-ws-text shadow-ws-raised ring-1 ring-ws-border hover:bg-ws-surface'
                  )}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          )}
          <label className="flex min-w-48 flex-1 items-center gap-2 text-[13px] text-ws-muted">
            <ZoomOut aria-hidden className="size-4 shrink-0 text-ws-icon" />
            <span className="sr-only">Zoom</span>
            <input
              type="range"
              min={1}
              max={4}
              step={0.01}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="w-full accent-[var(--ws-accent)]"
            />
            <ZoomIn aria-hidden className="size-4 shrink-0 text-ws-icon" />
          </label>
          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              variant="ws-ghost"
              size="ws-icon-sm"
              aria-label="Rotate left"
              onClick={() => setRotation((value) => (value + 270) % 360)}
            >
              <RotateCcw aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ws-ghost"
              size="ws-icon-sm"
              aria-label="Rotate right"
              onClick={() => setRotation((value) => (value + 90) % 360)}
            >
              <RotateCw aria-hidden />
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-ws-danger">
            {error}
          </p>
        )}
      </div>

      <DialogFooter className="border-ws-border bg-ws-subtle">
        <Button
          type="button"
          variant="ws-ghost"
          size="ws"
          disabled={saving}
          onClick={() => finish(file)}
          className="sm:mr-auto"
        >
          Use original
        </Button>
        <Button type="button" variant="ws-secondary" size="ws" disabled={saving} onClick={() => finish(null)}>
          Cancel
        </Button>
        <Button type="button" variant="ws-primary" size="ws" disabled={saving || !area} onClick={confirm}>
          {saving && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
          {saving ? 'Saving…' : 'Save image'}
        </Button>
      </DialogFooter>
    </>
  );
}
