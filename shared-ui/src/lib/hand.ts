// Whether the last thing the user did was with the pointer or with the keys. A menu is a window of its own: the engine
// cannot know there how it was opened, takes it for the keyboard and rings its first line at every press of the mouse.

let pointer = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (pointer = true), { capture: true, passive: true });
  window.addEventListener('keydown', () => (pointer = false), { capture: true, passive: true });
}

export const byPointer = (): boolean => pointer;
