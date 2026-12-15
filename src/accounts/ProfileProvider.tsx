import { useEffect, useState, type ReactNode } from "react";
import {
  createLocalRepository,
  type LocalRepository,
} from "../data/repository";
import { readProfile } from "./accounts";
import { ProfileContext, type ProfileState } from "./profile-context";

let sharedRepository: LocalRepository | undefined;

export default function ProfileProvider({ children }: { children: ReactNode }) {
  const [repo] = useState(() => (sharedRepository ??= createLocalRepository()));
  const [state, setState] = useState<ProfileState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(
    () =>
      repo.observeSnapshot(
        ["settings", "accounts", "transactions", "categories", "liabilities"],
        readProfile,
        (profile) => setState({ status: "ready", profile }),
        (error) => setState({ status: "error", error }),
      ),
    [repo, attempt],
  );

  return (
    <ProfileContext.Provider
      value={{
        repo,
        state,
        retry: () => {
          setState({ status: "loading" });
          setAttempt((value) => value + 1);
        },
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
}
