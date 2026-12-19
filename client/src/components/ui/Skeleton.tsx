export function DriverSkeleton() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5" aria-busy="true" aria-label="Loading parking discovery">
      <div className="h-16 rounded-2xl skeleton" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 flex flex-col gap-3">
          <div className="h-44 rounded-2xl skeleton" />
          <div className="h-28 rounded-2xl skeleton" />
          <div className="h-28 rounded-2xl skeleton" />
        </div>
        <div className="lg:col-span-7 h-[560px] rounded-2xl skeleton" />
      </div>
    </div>
  );
}

export function PanelSkeleton({ height = 'h-48' }: { height?: string }) {
  return <div className={`w-full ${height} rounded-2xl skeleton`} aria-busy="true" />;
}
