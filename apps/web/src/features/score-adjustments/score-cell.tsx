import { Badge, type BadgeTone } from '@/components/ui/badge';

export interface ScoreCellProps {
  score: number;
  calculatedScore: number;
  adjusted: boolean;
  tone: BadgeTone;
}

/**
 * A score, and when an administrator changed it, what it was calculated as.
 *
 * Said on the row itself rather than behind a tooltip: a figure somebody corrected by hand
 * reads differently from one the records produced, and whoever is reading the list is
 * entitled to know which they are looking at.
 */
export function ScoreCell({
  adjusted,
  calculatedScore,
  score,
  tone,
}: ScoreCellProps): React.JSX.Element {
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Badge tone={tone}>{score}</Badge>
      {adjusted ? (
        <span className="text-xs whitespace-nowrap text-ink-400">
          Adjusted · calculated {calculatedScore}
        </span>
      ) : null}
    </span>
  );
}
