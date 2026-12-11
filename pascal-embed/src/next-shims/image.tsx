import type { ImgHTMLAttributes } from 'react';

export type ImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string | { src: string };
  unoptimized?: boolean;
  priority?: boolean;
  fill?: boolean;
  quality?: number;
  placeholder?: string;
  blurDataURL?: string;
  loader?: unknown;
};

/** next/image without the optimizer: Pascal's icons and thumbnails load straight from their host. */
export default function Image({ src, unoptimized: _u, priority, fill, quality: _q, placeholder: _p, blurDataURL: _b, loader: _l, style, ...props }: ImageProps) {
  return (
    <img
      {...props}
      src={typeof src === 'string' ? src : src.src}
      loading={priority ? 'eager' : props.loading ?? 'lazy'}
      decoding="async"
      style={fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...style } : style}
    />
  );
}
