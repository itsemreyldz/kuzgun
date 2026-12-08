// Beside the page: the agent, saved workflows and the night researcher.

import { useEffect, useState } from 'react';
import { mark, tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { useUI } from '../../store';
import { Drawer } from '../../components/ui';
import AgentTab from './AgentTab';
import FlowTab from './FlowTab';
import ResearchTab from './ResearchTab';

const TABS = [
  { id: 'agent', name: mark('Ajan'), Body: AgentTab },
  { id: 'flows', name: mark('Akışlar'), Body: FlowTab },
  { id: 'research', name: mark('Araştırma'), Body: ResearchTab },
] as const;

export default function AgentDrawer() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('agent');

  // An unread report is what the user should see first.
  useEffect(() => {
    void bridge.researchList().then((desk) => {
      if (desk.reports.some((r) => r.unread)) setTab('research');
    }, () => {});
  }, []);

  const { Body } = TABS.find((t) => t.id === tab)!;
  return (
    <Drawer title={tx('Sayfa ajanı')} onClose={() => useUI.getState().setPanel(null)}>
      <div role="tablist" aria-label={tx('Sayfa ajanı')} className="flex gap-1 border-b border-line px-3 py-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`min-h-8 cursor-pointer rounded-md px-3 text-[13px] ${tab === t.id ? 'bg-accent/15 text-accent' : 'text-ink-dim hover:text-ink'}`}
          >
            {tx(t.name)}
          </button>
        ))}
      </div>
      <Body />
    </Drawer>
  );
}
