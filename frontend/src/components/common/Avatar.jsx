import { useState } from 'react';

export default function Avatar({ initials, src, accent = false }) {
  const [failedSrc, setFailedSrc] = useState(null);
  return (
    <span className={`avatar${accent ? ' avatar-accent' : ''}`} aria-hidden="true">
      {src && src !== failedSrc ? <img src={src} alt="" loading="lazy" onError={() => setFailedSrc(src)} /> : initials}
    </span>
  );
}
