import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Image as ImageIcon,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  X,
} from 'lucide-react';
import { compressCanvasImage } from '../utils/imageCompress';

interface CameraCaptureModalProps {
  isOpen: boolean;
  title?: string;
  maxPhotos: number;
  onClose: () => void;
  onConfirmPhotos: (dataUrls: string[]) => Promise<void> | void;
  onFallbackGallery?: () => void;
  onFallbackDeviceCamera?: () => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  isOpen,
  title = 'Capture Delivery Photo',
  maxPhotos,
  onClose,
  onConfirmPhotos,
  onFallbackGallery,
  onFallbackDeviceCamera,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPhotos, setCapturedPhotos] = useState<string[]>([]);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop error
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream();
      setCapturedPhotos([]);
      setPreviewPhoto(null);
      setCameraError(null);
      setIsSaving(false);
      return;
    }

    let cancelled = false;

    const startStream = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'In-app camera is not supported on this browser. Use Choose Photo below instead.'
        );
        return;
      }

      setIsStarting(true);
      setCameraError(null);
      stopCameraStream();

      const constraintsList: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        {
          video: { facingMode },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ];

      let acquired: MediaStream | null = null;
      let lastErr: unknown = null;

      for (const constraints of constraintsList) {
        try {
          acquired = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (cancelled) {
        if (acquired) {
          acquired.getTracks().forEach((t) => t.stop());
        }
        return;
      }

      if (!acquired) {
        setIsStarting(false);
        const errName = (lastErr as { name?: string })?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser settings or use Choose Photo below.'
          );
        } else {
          setCameraError(
            'Could not open camera directly. Tap Choose Photo below to pick or capture an image.'
          );
        }
        return;
      }

      streamRef.current = acquired;
      if (videoRef.current) {
        videoRef.current.srcObject = acquired;
        try {
          await videoRef.current.play();
        } catch {
          // autoplay play() can resolve on user gesture or metadata load
        }
      }
      setIsStarting(false);
    };

    void startStream();

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  const totalCount = capturedPhotos.length + (previewPhoto ? 1 : 0);
  const canAddMore = capturedPhotos.length + 1 < maxPhotos;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const compressed = compressCanvasImage(
      video,
      video.videoWidth,
      video.videoHeight,
      220000,
      1080
    );
    if (compressed) {
      setPreviewPhoto(compressed);
    }
  };

  const handleKeepAndTakeAnother = () => {
    if (!previewPhoto) return;
    if (capturedPhotos.length >= maxPhotos) return;
    setCapturedPhotos((prev) => [...prev, previewPhoto].slice(0, maxPhotos));
    setPreviewPhoto(null);
  };

  const handleConfirm = async () => {
    if (isSaving) return;
    const allPhotos = previewPhoto
      ? [...capturedPhotos, previewPhoto].slice(0, maxPhotos)
      : capturedPhotos.slice(0, maxPhotos);
    if (allPhotos.length === 0) return;

    setIsSaving(true);
    stopCameraStream();
    try {
      await Promise.resolve(onConfirmPhotos(allPhotos));
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleClose = () => {
    if (isSaving) return;
    stopCameraStream();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] bg-black/95 flex flex-col text-white select-none"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-[#090B10]/90 border-b border-white/[0.08] shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-white truncate flex items-center gap-2">
            <Camera className="h-4 w-4 text-sky-400 shrink-0" />
            <span className="truncate">{title}</span>
          </h3>
          <p className="text-[11px] text-slate-400 tabular-nums">
            {totalCount > 0
              ? `${totalCount} photo${totalCount > 1 ? 's' : ''} ready • In-app camera (no reload)`
              : 'Position cargo or delivery proof and tap the shutter button'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!previewPhoto && !cameraError && (
            <button
              type="button"
              onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
              title="Switch camera"
              aria-label="Switch camera"
              className="p-2 rounded-lg bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 cursor-pointer"
            >
              <SwitchCamera className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            disabled={isSaving}
            aria-label="Close camera"
            className="p-2 rounded-lg bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Viewfinder / Preview Stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center bg-black overflow-hidden">
        {previewPhoto ? (
          <img
            src={previewPhoto}
            alt="Captured preview"
            className="max-h-full max-w-full object-contain"
          />
        ) : cameraError ? (
          <div className="max-w-sm mx-auto p-6 text-center space-y-4">
            <div className="h-12 w-12 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center mx-auto">
              <Camera className="h-6 w-6" />
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{cameraError}</p>
            <div className="flex flex-col gap-2">
              {onFallbackGallery && (
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onFallbackGallery();
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ImageIcon className="h-4 w-4" />
                  <span>Choose Photo from Device</span>
                </button>
              )}
              {onFallbackDeviceCamera && (
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onFallbackDeviceCamera();
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  <span>Open Device Camera App</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-contain ${
                facingMode === 'user' ? 'scale-x-[-1]' : ''
              }`}
            />
            {isStarting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70">
                <RefreshCw className="h-6 w-6 animate-spin text-sky-400" />
                <span className="text-xs text-slate-300">Starting camera...</span>
              </div>
            )}
          </>
        )}

        {/* Captured thumbnail strip */}
        {capturedPhotos.length > 0 && (
          <div className="absolute top-3 left-3 right-3 flex items-center gap-1.5 overflow-x-auto pb-1">
            {capturedPhotos.map((shot, sIdx) => (
              <div
                key={sIdx}
                className="relative h-12 w-12 rounded-lg overflow-hidden border border-sky-400/60 shrink-0 bg-[#090B10]"
              >
                <img src={shot} alt={`Shot ${sIdx + 1}`} className="w-full h-full object-cover" />
                <span className="absolute bottom-0 left-0 right-0 bg-black/70 text-[9px] font-bold text-center tabular-nums">
                  #{sIdx + 1}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="px-4 py-4 bg-[#090B10]/95 border-t border-white/[0.08] shrink-0">
        {previewPhoto ? (
          <div className="max-w-md mx-auto flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setPreviewPhoto(null)}
              className="px-4 py-2.5 rounded-xl bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Retake</span>
            </button>

            {canAddMore && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleKeepAndTakeAnother}
                className="px-4 py-2.5 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                <span>Add &amp; Next Shot</span>
              </button>
            )}

            <button
              type="button"
              disabled={isSaving}
              onClick={handleConfirm}
              className="flex-1 min-w-[130px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              <span>
                {isSaving
                  ? 'Saving...'
                  : capturedPhotos.length > 0
                  ? `Use ${capturedPhotos.length + 1} Photos`
                  : 'Use Photo (OK)'}
              </span>
            </button>
          </div>
        ) : (
          <div className="max-w-md mx-auto flex items-center justify-between gap-3">
            {onFallbackGallery ? (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onFallbackGallery();
                }}
                className="px-3 py-2 rounded-xl bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ImageIcon className="h-4 w-4 text-sky-400" />
                <span>Gallery</span>
              </button>
            ) : (
              <div className="w-16" />
            )}

            <button
              type="button"
              disabled={Boolean(cameraError) || isStarting}
              onClick={handleSnap}
              aria-label="Take photo"
              className="h-16 w-16 rounded-full bg-white hover:bg-slate-200 active:scale-95 disabled:opacity-40 border-4 border-sky-500 shadow-lg flex items-center justify-center transition-transform cursor-pointer shrink-0"
            >
              <Camera className="h-6 w-6 text-slate-900" />
            </button>

            {capturedPhotos.length > 0 ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirm}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Check className="h-4 w-4" />
                <span>Done ({capturedPhotos.length})</span>
              </button>
            ) : (
              <div className="w-16" />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
