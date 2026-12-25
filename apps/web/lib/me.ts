"use client";

import { createContext, useContext } from "react";

export type Me = {
  name: string;
  is_admin: boolean;
  /** Whether the agent runs on a server that several people can use. */
  team: boolean;
};

/** Die angemeldete Person, damit sie nicht durch jede Komponente gereicht werden muss. */
export const MeContext = createContext<Me>({ name: "", is_admin: false, team: false });

/** Who is using the interface. The server checks every right again. */
export const useMe = () => useContext(MeContext);
