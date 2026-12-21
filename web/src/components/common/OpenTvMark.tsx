import type { CSSProperties } from 'react';

export interface OpenTvMarkProps {
  size?: number;
  className?: string;
  title?: string;
  decorative?: boolean;
  style?: CSSProperties;
}

export function OpenTvMark({
  size = 20,
  className,
  title = 'sig-dream',
  decorative = true,
  style,
}: OpenTvMarkProps) {
  return (
    <img
      src="/sig-dream-icon.png"
      alt={decorative ? '' : title}
      width={size}
      height={size}
      className={className}
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(4, Math.round(size * 0.22)),
        objectFit: 'cover',
        display: 'inline-block',
        flexShrink: 0,
        ...style,
      }}
      aria-hidden={decorative ? 'true' : undefined}
    />
  );
}
