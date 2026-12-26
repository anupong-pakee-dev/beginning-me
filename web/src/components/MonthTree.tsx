import { useTranslation } from 'react-i18next';
import { useLocale } from '../i18n';
import type { MonthSummary } from '../lib/api';
import { formatMonthTitle } from '../lib/format';
import { sakuraLevel, sakuraStage, type SakuraStage } from '../lib/sakura';
import { SakuraTree } from './SakuraTree';

export const STAGE_CLASS: Record<SakuraStage, string> = { empty: 'stage-bloom', full: 'stage-bloom', bloom: 'stage-bloom', fall: 'stage-fall', bare: 'stage-bare' };

export const keptPct = (m: MonthSummary) => (m.income > 0 ? Math.round((m.balance / m.income) * 100) : 0);

/** One month's income − expense tree. `home` fits it under the summary card and adds the share kept. */
export function MonthTree({ m, home = false }: { m: MonthSummary; home?: boolean }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const stage = sakuraStage(m.income, m.expense);
  const stageName = t(`sakura.stage.${stage}`);
  return (
    <section className={`sakura-scene-card${home ? ' home-tree' : ''}`}>
      <SakuraTree level={sakuraLevel(m.income, m.expense)} label={t('sakura.sceneLabel', { month: formatMonthTitle(m.month, locale), stage: stageName })} />
      <span className={`sakura-badge ${STAGE_CLASS[stage]}`} aria-hidden="true">
        {stage === 'bare' && '▼ '}
        {stageName}
        {home && m.income > 0 && m.balance >= 0 && ` · ${t('sakura.kept', { pct: keptPct(m) })}`}
      </span>
    </section>
  );
}
