/** Der runde Anfangsbuchstabe einer Person. */
export function Initial({ name, className = "h-10 w-10 text-base" }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full bg-profile font-semibold text-on-badge ${className}`}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
