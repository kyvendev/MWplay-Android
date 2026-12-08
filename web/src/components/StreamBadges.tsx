import { useMemo } from 'react';
import type { Stream } from '../services/stremio/types';
import { streamBadges, streamInsights } from '../shared/streamRanking';

/** Resolution, 🇵🇹 Portuguese audio/subtitles, Multiaudio/Multisubs, HDR and "Instantâneo" labels. */
export function StreamBadges({ stream }: { stream: Stream }) {
  const badges = useMemo(() => streamBadges(streamInsights(stream)), [stream]);
  if (badges.length === 0) return null;
  return (
    <span className="stream-badges">
      {badges.map((badge) => (
        <span key={badge.label} className={`stream-badge stream-badge--${badge.tone}`}>
          {badge.label}
        </span>
      ))}
    </span>
  );
}
