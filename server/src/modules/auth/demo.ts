import type { Locale } from '../../shared/i18n.js';
import { addMonths, todayInBangkok, type Clock } from '../../shared/time.js';
import type { LedgerService } from '../ledger/service.js';
import type { EntryType } from '../ledger/repo.js';
import type { SavingsService } from '../savings/service.js';

type Name = Record<Locale, string>;
interface Sample {
  type: EntryType;
  day: number;
  name: Name;
  /** Baht, one per month, oldest first; 0 = nothing that month. */
  baht: number[];
}

const MONTHS = 6;

const ENTRIES: Sample[] = [
  { type: 'income', day: 1, name: { th: 'เงินเดือน', en: 'Salary', ja: '給料' }, baht: [28000, 28000, 28000, 30000, 30000, 30000] },
  { type: 'income', day: 12, name: { th: 'งานเสริม', en: 'Side job', ja: '副業' }, baht: [0, 3500, 0, 2800, 4200, 3000] },
  { type: 'expense', day: 1, name: { th: 'ค่าเช่าห้อง', en: 'Rent', ja: '家賃' }, baht: [7500, 7500, 7500, 7500, 7500, 7500] },
  { type: 'expense', day: 3, name: { th: 'ของใช้ในบ้าน', en: 'Groceries', ja: '日用品' }, baht: [2850, 2400, 3100, 2650, 2900, 2550] },
  { type: 'expense', day: 5, name: { th: 'ค่าน้ำค่าไฟ', en: 'Utilities', ja: '水道・光熱費' }, baht: [1480, 1620, 1390, 1270, 1150, 1090] },
  { type: 'expense', day: 8, name: { th: 'ค่าเดินทาง', en: 'Transport', ja: '交通費' }, baht: [1350, 1200, 1500, 1280, 1400, 1100] },
  { type: 'expense', day: 10, name: { th: 'ค่าอาหาร', en: 'Eating out', ja: '食費' }, baht: [6200, 5800, 6900, 5400, 5900, 4800] },
  { type: 'expense', day: 18, name: { th: 'ซื้อเสื้อผ้า', en: 'Clothes', ja: '洋服' }, baht: [0, 1290, 0, 890, 0, 650] },
  { type: 'expense', day: 20, name: { th: 'ซ่อมรถ', en: 'Car repair', ja: '車の修理' }, baht: [0, 0, 9800, 0, 0, 0] },
];

const GOALS: { name: Name; target: number; targetInMonths: number | null; deposits: number[] }[] = [
  { name: { th: 'เที่ยวญี่ปุ่น', en: 'Trip to Japan', ja: '日本旅行' }, target: 40000, targetInMonths: 5, deposits: [3000, 3000, 0, 4000, 5000, 4000] },
  { name: { th: 'เงินสำรองฉุกเฉิน', en: 'Emergency fund', ja: 'もしものための貯金' }, target: 60000, targetInMonths: null, deposits: [2000, 2000, 1000, 2000, 2000, 2000] },
];

/** Fills a trial account with half a year of made-up entries and savings, up to today. */
export function demoSeeder(d: { ledger: LedgerService; savings: SavingsService; clock: Clock }) {
  return async (userId: string, locale: Locale): Promise<void> => {
    const today = todayInBangkok(d.clock.now());
    const thisMonth = today.slice(0, 7);
    const dateIn = (i: number, day: number) => {
      const date = `${addMonths(thisMonth, i - (MONTHS - 1))}-${String(day).padStart(2, '0')}`;
      return date > today ? today : date; // nothing in the future
    };

    for (const e of ENTRIES) {
      for (const [i, baht] of e.baht.entries()) {
        if (baht) await d.ledger.create(userId, { type: e.type, name: e.name[locale], amount: baht * 100, occurredOn: dateIn(i, e.day) });
      }
    }
    for (const g of GOALS) {
      const goal = await d.savings.createGoal(userId, {
        name: g.name[locale],
        targetAmount: g.target * 100,
        targetMonth: g.targetInMonths === null ? null : addMonths(thisMonth, g.targetInMonths),
      });
      for (const [i, baht] of g.deposits.entries()) {
        if (baht) await d.savings.deposit(userId, goal.id, { amount: baht * 100, occurredOn: dateIn(i, 2) });
      }
    }
  };
}
