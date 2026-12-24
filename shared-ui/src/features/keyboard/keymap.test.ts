import { describe, expect, it } from 'vitest';
import rust from '../../../../core-vault/src/keymap.rs?raw';
import coreTests from '../../../../core-vault/src/keymap/tests.rs?raw';
import { LAUNCHER_DEFAULT, SHORTCUTS, SINGLE, comboName, comboOf, comboOk, launcherComboOf, launcherKeys, launcherOk, shortcutFor } from '../../lib/shortcuts';

const press = (key: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods }) as KeyboardEvent;

describe('reassigned shortcuts', () => {
  it('names a press the way the shell does', () => {
    expect(comboOf(press('e', { ctrlKey: true }))).toBe('ctrl+e');
    expect(comboOf(press('F', { altKey: true, shiftKey: true }))).toBe('alt+shift+f');
    expect(comboOf(press('!', { ctrlKey: true, shiftKey: true, code: 'Digit1' }))).toBe('ctrl+shift+1');
    expect(comboOf(press('F6'))).toBe('f6');
    expect(comboOf(press('Shift', { shiftKey: true }))).toBeNull();
  });

  it('allows what the shell allows', () => {
    for (const good of ['ctrl+e', 'alt+f', 'f6', 'ctrl+shift+x']) expect(comboOk(good), good).toBe(true);
    for (const bad of ['e', 'shift+e', 'ctrl+c', 'alt+f4', 'alt+shift+3', 'ctrl+alt+e']) expect(comboOk(bad), bad).toBe(false);
  });

  it('runs the new combination and silences the old one', () => {
    const chosen = { new_tab: 'ctrl+e', reload: 'f6' };
    expect(shortcutFor(press('e', { ctrlKey: true }), chosen)).toBe('new_tab');
    expect(shortcutFor(press('t', { ctrlKey: true }), chosen)).toBe('swallow');
    expect(shortcutFor(press('F5'), chosen)).toBe('swallow');
    expect(shortcutFor(press('w', { ctrlKey: true }), chosen)).toBe('close_tab');
  });

  it('lists defaults that really are the defaults', () => {
    for (const [action, combo] of SHORTCUTS) {
      const key = combo.split('+').pop()!;
      const event = press(key, { ctrlKey: combo.includes('ctrl'), altKey: combo.includes('alt'), shiftKey: combo.includes('shift') });
      expect(shortcutFor(event), action).toBe(action);
    }
  });

  it('takes for the quick bar only what the core takes', () => {
    const tests = coreTests.slice(coreTests.indexOf('fn the_quick_bar_never'));
    const [good, bad] = [...tests.matchAll(/for \w+ in \[([^\]]*)\]/g)].map((m) => [...m[1]!.matchAll(/"([^"]*)"/g)].map((c) => c[1]!));
    expect(good!.length).toBeGreaterThan(5);
    for (const combo of good!) expect(launcherOk(combo), combo).toBe(true);
    for (const combo of bad!) expect(launcherOk(combo), combo).toBe(false);
    expect(rust).toContain(`LAUNCHER_DEFAULT: &str = "${LAUNCHER_DEFAULT}"`);
    expect(launcherKeys({ launcher: 'ctrl+c' })).toBe(LAUNCHER_DEFAULT);
    expect(launcherComboOf(press(' ', { altKey: true, shiftKey: true }))).toBe('alt+shift+space');
    expect(launcherComboOf(press('F9', { ctrlKey: true }))).toBe('ctrl+f9');
    expect(comboName('ctrl+shift+f9')).toBe('Ctrl+Shift+F9');
  });

  it('keeps the single keys in step with the core', () => {
    const inCore = [...rust.matchAll(/^\s+\("(\w+)", "(\w)"\),$/gm)].map((m) => [m[1], m[2]]);
    expect(SINGLE.map(([action, key]) => [action, key])).toEqual(inCore);
  });
});
