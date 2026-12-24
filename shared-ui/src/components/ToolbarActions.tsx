import { ActionIcon, isPressed, isReady, pressAction } from '../features/actions/run';
import { ACTIONS } from '../lib/actionList';
import { tx } from '../lib/lang';
import { useUI } from '../store';
import { toolbarActions } from './MoreMenu';
import { IconButton } from './ui';

/** The buttons the user put at the end of the toolbar, in their order. */
export function ToolbarActions({ compact = false }: { compact?: boolean }) {
  useUI((s) => s.vault?.data.settings.toolbar);
  const ids = toolbarActions(compact);
  const pressed = useUI((s) => ids.filter((id) => isPressed(id, s)).join(' ')).split(' ');
  const ready = useUI((s) => ids.filter((id) => isReady(id, s)).join(' ')).split(' ');
  return ids.map((id) => (
    <IconButton
      key={id}
      label={tx(ACTIONS[id].name)}
      hint={ACTIONS[id].keys}
      pressed={pressed.includes(id)}
      disabled={!ready.includes(id)}
      onClick={() => pressAction(id)}
      className={ACTIONS[id].danger ? 'enabled:hover:!bg-ghost/10 enabled:hover:!text-danger-ink' : ''}
    >
      <ActionIcon id={id} />
    </IconButton>
  ));
}
