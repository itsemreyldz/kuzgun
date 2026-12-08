// The page agent beside the page it works on.

import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { Drawer } from '../../components/ui';
import AgentTab from './AgentTab';

export default function AgentDrawer() {
  return (
    <Drawer title={tx('Sayfa ajanı')} onClose={() => useUI.getState().setPanel(null)}>
      <AgentTab />
    </Drawer>
  );
}
