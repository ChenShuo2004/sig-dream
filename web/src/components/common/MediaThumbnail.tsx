import { createContext, useContext, useState, type ComponentProps } from 'react';

export const ThumbnailFallback = createContext(false);

const playPlaceholder = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><path fill="gray" d="M70 30v30l25-15z"/></svg>',
);

type Props = Omit<ComponentProps<'img'>, 'src'> & { src: string; kind?: 'image' | 'video' };

export function MediaThumbnail({ src, kind = 'image', alt = '', ...props }: Props) {
  const [failed, setFailed] = useState('');
  const fallback = useContext(ThumbnailFallback) || failed === src;
  // Preserve the hosted/standalone prefix, owner, encoded path and retry query.
  const local = /^\/(?:[^/?#]+\/)*projects\/[^/?#]+\/assets\/file\?/.test(src);
  const thumbnail = local && !fallback && !/\.svg(?:&|$)/i.test(src);
  const url = thumbnail ? src.replace('/assets/file?', '/assets/thumb?')
    : kind === 'video' ? playPlaceholder : src;
  return (
    <img {...props} src={url} alt={alt} draggable={false} loading="lazy" decoding="async"
      data-thumbnail={thumbnail ? kind : undefined}
      data-poster-failed={fallback && kind === 'video' || undefined}
      onError={thumbnail ? () => setFailed(src) : props.onError}
    />
  );
}
