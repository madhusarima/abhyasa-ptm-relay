import { useLang } from '../lib/i18n';
import type { Pass } from '../types';

export default function ExitGatePass({ pass }: { pass: Pass }) {
  const { t } = useLang();
  return (
    <section className="gate" aria-label={t('gateTitle')}>
      <h2>{t('gateTitle')}</h2>
      <p className="gate__ok">{t('gateOk')}</p>
      <p className="gate__id figure">{pass.gatePassId}</p>
      <p>{pass.family.parentName}</p>
      <ul className="plain">
        {pass.siblings.map((s) => <li key={s.id}>{s.studentName}, {s.grade}</li>)}
      </ul>
    </section>
  );
}
