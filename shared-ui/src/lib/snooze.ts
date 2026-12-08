import { tx } from './lang';
// The ready-made "bring this tab back later" times.

export interface SnoozeChoice {
  label: string;
  at: number;
}

export function snoozeChoices(now: Date = new Date()): SnoozeChoice[] {
  const day = (offset: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    d.setHours(hour, 0, 0, 0);
    return d.getTime();
  };
  const choices: SnoozeChoice[] = [{ label: tx('1 saat sonra'), at: now.getTime() + 3_600_000 }];
  if (now.getHours() < 18) choices.push({ label: tx('Bu akşam 19.00'), at: day(0, 19) });
  choices.push({ label: tx('Yarın sabah 09.00'), at: day(1, 9) });
  const toMonday = (8 - now.getDay()) % 7 || 7;
  choices.push({ label: tx('Pazartesi 09.00'), at: day(toMonday, 9) });
  return choices;
}
