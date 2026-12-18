import { useEffect, useState, type ReactNode } from "react";
import {
  createLocalRepository,
  type LocalRepository,
} from "../data/repository";
import { readProfile } from "./accounts";
import { ProfileContext, type ProfileState } from "./profile-context";
import { useJakartaToday } from "../useJakartaToday";

let sharedRepository: LocalRepository | undefined;

export default function ProfileProvider({ children }: { children: ReactNode }) {
  const [repo] = useState(() => (sharedRepository ??= createLocalRepository()));
  const [state, setState] = useState<ProfileState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Re-reading the snapshot with the new Jakarta date after midnight keeps
  // balances current even though no database row changed.
  const today = useJakartaToday();

  useEffect(
    () =>
      repo.observeSnapshot(
        [
          "settings",
          "accounts",
          "transactions",
          "categories",
          "liabilities",
          "installments",
          "payments",
          "goldOpenings",
          "goldManualPrices",
        ],
        (read) => readProfile(read, today),
        (profile) => setState({ status: "ready", profile }),
        (error) => setState({ status: "error", error }),
      ),
    [repo, attempt, today],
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
