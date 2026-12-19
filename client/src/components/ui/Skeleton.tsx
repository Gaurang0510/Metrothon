export function DriverSkeleton() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5" aria-busy="true" aria-label="Loading parking discovery">
      <div className="h-24 rounded-[26px] skeleton" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="h-56 rounded-[24px] skeleton" />
          <div className="h-44 rounded-[24px] skeleton" />
        </div>
        <div className="lg:col-span-7 h-[580px] rounded-[26px] skeleton" />
      </div>
    </div>
  );
}

export function PanelSkeleton({ height = 'h-48' }: { height?: string }) {
  return <div className={`w-full ${height} rounded-2xl skeleton`} aria-busy="true" />;
}
