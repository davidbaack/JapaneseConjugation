import React, { useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export default function UpdatePrompt() {
  const [dismissed, setDismissed] = useState(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-3 flex flex-wrap items-center justify-between gap-2 bg-indigo-700 text-white rounded-xl px-4 py-2.5 text-sm"
    >
      <span>Update available</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => updateServiceWorker(true)}
          className="min-h-9 font-semibold bg-white/20 hover:bg-white/30 px-3 py-1.5 rounded-lg transition"
        >
          Reload
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss update notice"
          className="min-h-9 text-xs font-medium text-indigo-100 hover:bg-white/15 px-2.5 py-1.5 rounded-lg transition"
        >
          Later
        </button>
      </div>
    </div>
  );
}
