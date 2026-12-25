export function LoadingText({ label }: { label: string }) {
  return <span role="status" aria-live="polite">{label}</span>;
}

export function LoadingScreen({ label = "Loading your workspace" }: { label?: string }) {
  return <div className="dashboard-loading" role="status" aria-live="polite">{label}</div>;
}

export function DashboardSkeleton() {
  return <div className="app-shell app-shell-loading" role="status" aria-label="Loading your workspace">
    <aside className="skeleton-sidebar"><span className="skeleton-block skeleton-brand" /><span className="skeleton-block skeleton-nav" /><span className="skeleton-block skeleton-nav" /><span className="skeleton-block skeleton-nav" /></aside>
    <main className="main-area"><header className="skeleton-topbar"><span className="skeleton-block" /><span className="skeleton-block" /></header><div className="content skeleton-content"><span className="skeleton-block skeleton-title" /><div className="skeleton-stats">{[0, 1, 2, 3].map(item => <span className="skeleton-block" key={item} />)}</div><section className="skeleton-panel"><span className="skeleton-block skeleton-panel-heading" />{[0, 1, 2, 3, 4].map(item => <span className="skeleton-block skeleton-row" key={item} />)}</section></div></main>
  </div>;
}
