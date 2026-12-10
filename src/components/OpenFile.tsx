import { createContext } from "react";

/** Lets any chat row open a project file in the file view. Path is relative to the project. */
export const OpenFileContext = createContext<(path: string) => void>(() => {});
