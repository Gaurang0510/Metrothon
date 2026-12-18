import { RotateCcw } from 'lucide-react';
import { useGullyPass } from '../context/GullyPassContext';
import { DriverPage } from './DriverPage';
import { CaptainPage } from './CaptainPage';
import { AdminPage } from './AdminPage';

export function DemoPage() {
  const { connected, resetDemo } = useGullyPass();

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-headline-lg text-light-on-surface">Live Split-Screen Demo</h1>
          <p className="text-body-md text-light-on-surface-variant">
            Tap a status in Captain, check in on Driver, or toggle Odd/Even in Admin to see all
            three views and maps update instantaneously.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-label-sm text-light-on-surface-variant">
            {connected ? 'Live sync active' : 'Reconnecting...'}
          </span>
          <button
            type="button"
            onClick={resetDemo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container-low"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Baseline</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div className="bg-light-surface-container-low/60 border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-light-on-surface pb-2 border-b border-light-outline-variant/60">
            1. Driver View (/)
          </h2>
          <DriverPage compact />
        </div>

        <div className="bg-light-surface-container-low/60 border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-light-on-surface pb-2 border-b border-light-outline-variant/60">
            2. Lane Captain (/captain)
          </h2>
          <CaptainPage compact />
        </div>

        <div className="bg-light-surface-container-low/60 border border-light-outline-variant rounded-xl p-4 flex flex-col gap-3">
          <h2 className="text-title-md text-light-on-surface pb-2 border-b border-light-outline-variant/60">
            3. Traffic Police (/admin)
          </h2>
          <AdminPage compact />
        </div>
      </div>
    </div>
  );
}
