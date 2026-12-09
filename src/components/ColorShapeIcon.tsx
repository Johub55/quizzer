import { PILLAR_COLOR_META, type PillarColorId } from '../shared/types';

interface ColorShapeIconProps {
  color: PillarColorId;
  className?: string;
}

export function ColorShapeIcon({ color, className = 'w-5 h-5' }: ColorShapeIconProps) {
  const shape = PILLAR_COLOR_META[color].shape;

  if (shape === 'circle') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
      </svg>
    );
  }
  if (shape === 'square') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <rect x="5" y="5" width="14" height="14" rx="2.5" />
      </svg>
    );
  }
  if (shape === 'triangle') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 4L21 19H3L12 4Z" />
      </svg>
    );
  }
  if (shape === 'diamond') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 3L21 12L12 21L3 12L12 3Z" />
      </svg>
    );
  }
  if (shape === 'star') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2.5L14.9 8.6L21.5 9.5L16.7 14.1L17.9 20.7L12 17.5L6.1 20.7L7.3 14.1L2.5 9.5L9.1 8.6L12 2.5Z" />
      </svg>
    );
  }
  if (shape === 'hex') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M12 2.5L20 7.2V16.8L12 21.5L4 16.8V7.2L12 2.5Z" />
      </svg>
    );
  }
  if (shape === 'ring') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="7" />
      </svg>
    );
  }
  // plus
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M10 4H14V10H20V14H14V20H10V14H4V10H10V4Z" />
    </svg>
  );
}
