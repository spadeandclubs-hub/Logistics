import React, { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon } from 'lucide-react';
import { subscribeWorkspaceTokenChange } from '../firebase';
import { getCachedMediaUrlSync, isAnyMediaRef, resolveMediaUrl } from '../services/routeMediaStore';

interface ResolvedMediaImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  fallbackLabel?: string;
}

export const ResolvedMediaImage: React.FC<ResolvedMediaImageProps> = ({
  src,
  alt,
  className,
  onClick,
  fallbackLabel,
  ...rest
}) => {
  const [tokenVersion, setTokenVersion] = useState(0);
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (!src) return '';
    return getCachedMediaUrlSync(src) || '';
  });
  const [loading, setLoading] = useState<boolean>(() =>
    Boolean(src && isAnyMediaRef(src) && !getCachedMediaUrlSync(src))
  );

  useEffect(() => {
    return subscribeWorkspaceTokenChange((token) => {
      if (token) {
        setTokenVersion((v) => v + 1);
      }
    });
  }, []);

  useEffect(() => {
    if (!src) {
      setResolvedSrc('');
      setLoading(false);
      return;
    }
    const syncHit = getCachedMediaUrlSync(src);
    if (syncHit) {
      setResolvedSrc(syncHit);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    resolveMediaUrl(src)
      .then((url) => {
        if (!cancelled) {
          setResolvedSrc(url);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedSrc('');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [src, tokenVersion]);

  if (loading) {
    return (
      <div
        onClick={onClick as unknown as React.MouseEventHandler<HTMLDivElement>}
        className={`flex items-center justify-center bg-[#10141D] text-slate-500 animate-pulse ${className || ''}`}
      >
        <ImageIcon className="h-5 w-5 opacity-50" />
      </div>
    );
  }

  if (resolvedSrc.startsWith('data:application/pdf')) {
    return (
      <div
        onClick={onClick as unknown as React.MouseEventHandler<HTMLDivElement>}
        className={`flex flex-col items-center justify-center gap-1 bg-indigo-950/40 text-indigo-300 p-2 text-center ${className || ''}`}
      >
        <FileText className="h-6 w-6 text-indigo-400" />
        <span className="text-[10px] font-semibold uppercase tracking-wide">
          {fallbackLabel || 'PDF Document'}
        </span>
      </div>
    );
  }

  if (!resolvedSrc) {
    return (
      <div
        onClick={onClick as unknown as React.MouseEventHandler<HTMLDivElement>}
        className={`flex items-center justify-center bg-[#10141D] text-slate-500 ${className || ''}`}
      >
        <ImageIcon className="h-5 w-5 opacity-40" />
      </div>
    );
  }

  return <img src={resolvedSrc} alt={alt} className={className} onClick={onClick} {...rest} />;
};
