import { useEffect, useState } from "react";
import { createLocalRepository, type LocalRepository } from "./repository";
import { asStorageError, type StorageError } from "./storage-error";

let localRepository: LocalRepository | undefined;

function getRepository() {
  localRepository ??= createLocalRepository();
  return localRepository;
}

export default function StorageStatus({
  repository,
}: {
  repository?: LocalRepository;
}) {
  const [error, setError] = useState<StorageError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    // Read the settings store to verify that storage is usable without creating user data.
    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        const repo = repository ?? getRepository();
        await repo.open();
        await repo.list("settings");
      })
      .catch((failure: unknown) => {
        if (active) setError(asStorageError(failure));
      });
    return () => {
      active = false;
    };
  }, [attempt, repository]);

  if (!error) return null;

  return (
    <div className="panel mb-4 border-(--danger)">
      <p role="alert" className="font-semibold">
        {error.code === "invalid"
          ? "Setelan tersimpan tidak dapat dibaca."
          : error.message}{" "}
        KasFlow tidak mereset data Anda.
      </p>
      <button
        type="button"
        className="control mt-3"
        onClick={() => {
          setError(null);
          setAttempt((count) => count + 1);
        }}
      >
        Coba lagi
      </button>
    </div>
  );
}
