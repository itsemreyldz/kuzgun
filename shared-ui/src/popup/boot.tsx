// The popup window starts empty and see-through: only the menu it draws is visible.

import PopupApp from './PopupApp';

export function popupElement() {
  document.documentElement.dataset.popup = '';
  return <PopupApp />;
}
