export function LegalDoc({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <article className="prose-legal max-w-3xl space-y-3 text-[14px] leading-relaxed">
      <p className="panel border-warn/50 p-3 text-sm text-warn">⚠ TEMPLATE: have a lawyer review before launch. This draft is not legal advice and has not been reviewed for any jurisdiction.</p>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-xs text-dim">Last updated {updated}</p>
      {children}
    </article>
  );
}
