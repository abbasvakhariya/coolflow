export function LoadingText({ label }: { label: string }) {
  return <span role="status" aria-live="polite">{label}</span>;
}

export function LoadingScreen({ label = "Loading your workspace" }: { label?: string }) {
  return <div className="dashboard-loading" role="status" aria-live="polite">{label}</div>;
}
