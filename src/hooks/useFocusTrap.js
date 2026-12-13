// @ts-check
import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Accessible modal-dialog behavior in one place (improvement #10):
//   - Escape closes the dialog.
//   - On open, focus moves to the first form field (or first focusable).
//   - Tab / Shift+Tab cycle within the dialog (focus trap).
//   - On close, focus returns to whatever element opened the dialog.
//
// Returns a ref to attach to the dialog container. No-op while `isOpen` is
// false so it's safe to call unconditionally.
/**
 * @typedef {object} FocusTrapOptions
 * @property {boolean} isOpen
 * @property {() => void} [onClose]
 * @property {{ current: HTMLElement | null }} [returnFocusRef]
 */

/**
 * @param {FocusTrapOptions} options
 * @returns {import('react').RefObject<HTMLElement | null>}
 */
export function useFocusTrap({ isOpen, onClose, returnFocusRef }) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));

  // Keep the latest onClose without re-running the trap effect on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = ref.current;
    if (!dialog) return;
    const previouslyFocused = returnFocusRef?.current || document.activeElement;

    const getFocusable = () => {
      /** @type {HTMLElement[]} */
      const focusable = [];
      dialog.querySelectorAll(FOCUSABLE_SELECTOR).forEach((el) => {
        if (
          el instanceof window.HTMLElement &&
          (el.offsetParent !== null || window.getComputedStyle(el).position === 'fixed')
        ) {
          focusable.push(el);
        }
      });
      return focusable;
    };

    // Prefer the first form field; fall back to first focusable / the dialog.
    const firstField = dialog.querySelector('input:not([disabled]), textarea, select');
    const initialFocusTarget =
      firstField instanceof window.HTMLElement ? firstField : getFocusable()[0] || dialog;
    initialFocusTarget.focus();

    /**
     * @param {KeyboardEvent} e
     */
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = getFocusable();
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previouslyFocused instanceof window.HTMLElement) {
        previouslyFocused.focus();
      }
    };
  }, [isOpen, returnFocusRef]);

  return ref;
}
