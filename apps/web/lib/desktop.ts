/** What the desktop application (apps/desktop) offers the interface. Missing in a browser. */
type Desktop = {
  /** Sets up the agent on this device if needed and resolves once it answers. */
  startAgent: () => Promise<void>;
};

export function desktop(): Desktop | undefined {
  return (window as typeof window & { desktop?: Desktop }).desktop;
}
