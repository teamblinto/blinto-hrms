import { useSearchParams } from 'react-router-dom';

import { useToday } from '@/lib/clock';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month on screen: `?m=YYYY-MM` (kept while dialogs open and close), else today's. */
export function useShownMonth(): [string, (m: string) => void] {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const m = params.get('m') ?? '';
  const month = MONTH.test(m) ? m : today.slice(0, 7);

  return [
    month,
    (next) => {
      setParams((p) => {
        p.set('m', next);
        return p;
      });
    },
  ];
}
