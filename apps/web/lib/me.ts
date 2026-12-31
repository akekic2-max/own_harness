"use client";

import { createContext, useContext } from "react";

export type Person = {
  name: string;
  is_admin: boolean;
  /** Whether the agent runs on a server that several people can use. */
  team: boolean;
};

export type Me = Person & {
  /** Zeigt einen gerade geänderten Namen, ohne dass die Seite neu lädt. */
  rename: (name: string) => void;
};

/** Die angemeldete Person, damit sie nicht durch jede Komponente gereicht werden muss. */
export const MeContext = createContext<Me>({ name: "", is_admin: false, team: false, rename: () => {} });

/** Who is using the interface. The server checks every right again. */
export const useMe = () => useContext(MeContext);
