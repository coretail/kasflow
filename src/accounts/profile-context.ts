import { createContext, useContext } from "react";
import type { LocalRepository } from "../data/repository";
import type { StorageError } from "../data/storage-error";
import type { Profile } from "./accounts";

type ProfileState =
  | { status: "loading" }
  | { status: "error"; error: StorageError }
  | { status: "ready"; profile: Profile };

export const ProfileContext = createContext<{
  repo: LocalRepository;
  state: ProfileState;
  retry: () => void;
} | null>(null);

export type { ProfileState };

export function useProfile() {
  const value = useContext(ProfileContext);
  if (!value) throw new Error("ProfileProvider is required");
  return value;
}
