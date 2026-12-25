/** ENTWURF. Leere Stelle: ein Rahmen und ein Satz, was hier später erscheint. */
export function EmptyHint({ title, text }: { title: string; text: string }) {
  return (
    <div className="animate-rise rounded-2xl border border-dashed border-stroke-strong px-6 py-8 text-center">
      <p className="text-sm font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-80 text-sm text-balance text-fg-muted">{text}</p>
    </div>
  );
}
