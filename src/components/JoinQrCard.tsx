import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface JoinQrCardProps {
  url: string;
  size?: number;
  label?: string;
  dark?: boolean;
  className?: string;
}

export function JoinQrCard({
  url,
  size = 160,
  label,
  dark = false,
  className = '',
}: JoinQrCardProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((generated) => {
        if (!cancelled) setDataUrl(generated);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [url, size]);

  return (
    <div
      data-testid="join-qr-card"
      data-qr-url={url}
      className={`inline-flex flex-col items-center rounded-2xl p-2.5 border ${
        dark
          ? 'bg-white border-slate-700 text-slate-900 shadow-lg'
          : 'bg-white border-slate-200 text-slate-900 shadow-sm'
      } ${className}`}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={label ? `QR-code: ${label}` : `QR-code om mee te doen via ${url}`}
          width={size}
          height={size}
          style={{ width: size, height: size }}
          className="rounded-lg block"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="rounded-lg bg-slate-100 flex items-center justify-center text-xs text-slate-500"
        >
          QR laden...
        </div>
      )}
      {label && (
        <p className="mt-1.5 text-[11px] font-semibold text-slate-700 text-center max-w-[180px] leading-tight">
          {label}
        </p>
      )}
    </div>
  );
}
