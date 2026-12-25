/** Empty place: a dashed frame that says what will appear here, with room for a first action. */
export function EmptyHint({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="animate-rise rounded-2xl border border-dashed border-stroke-strong px-6 py-8 text-center">
      <p className="text-sm font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-96 text-sm text-balance text-fg-muted">{text}</p>
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}
