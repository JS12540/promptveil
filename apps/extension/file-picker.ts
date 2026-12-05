// A detached file input cannot send events to the window guard. Connect it
// while the native picker is open so the guard can intercept the selection.
function openFilePicker(input: HTMLInputElement, open: () => void) {
  if (input.type !== 'file' || input.isConnected || input.disabled ||
      !navigator.userActivation.isActive || !document.documentElement) return open();
  const parent = input.parentNode;
  const next = input.nextSibling;
  const holder = document.createElement('div');
  holder.style.setProperty('display', 'none', 'important');
  const restore = () => {
    input.removeEventListener('cancel', restore);
    input.removeEventListener('promptveil:picker-finished', restore);
    if (input.parentNode === holder) {
      if (parent) parent.insertBefore(input, next?.parentNode === parent ? next : null);
      else input.remove();
    }
    holder.remove();
  };
  input.addEventListener('cancel', restore);
  input.addEventListener('promptveil:picker-finished', restore);
  holder.append(input);
  document.documentElement.append(holder);
  try {
    open();
  } catch (error) {
    restore();
    throw error;
  }
}

const originalClick = HTMLInputElement.prototype.click;
HTMLInputElement.prototype.click = function () {
  openFilePicker(this, () => originalClick.call(this));
};

const originalShowPicker = HTMLInputElement.prototype.showPicker;
if (originalShowPicker) {
  HTMLInputElement.prototype.showPicker = function () {
    openFilePicker(this, () => originalShowPicker.call(this));
  };
}
