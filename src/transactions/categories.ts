import type { LocalRepository } from "../data/repository";
import { StorageError } from "../data/storage-error";
import type { DailyKind } from "./cash-records";

type CategoryChange =
  | { kind: "create"; name: string; categoryKind: DailyKind }
  | { kind: "rename"; id: string; revision: number; name: string }
  | { kind: "archive"; id: string; revision: number };

const cleanName = (name: string) =>
  name.normalize("NFC").trim().replace(/\s+/gu, " ");
const nameKey = (name: string) => cleanName(name).toLocaleLowerCase("id-ID");

export function commitCategory(
  repo: LocalRepository,
  operationId: string,
  change: CategoryChange,
) {
  return repo.commitWith(
    operationId,
    ["categories", "settings"],
    async (read) => {
      if (!(await read.list("settings")).length)
        throw new StorageError("profile-required");
      const rows = await read.list("categories");
      if (change.kind === "create") {
        const name = cleanName(change.name);
        if (!name) throw new StorageError("category-name");
        if (
          rows.some(
            (row) =>
              row.kind === change.categoryKind &&
              nameKey(row.name) === nameKey(name),
          )
        ) {
          throw new StorageError("category-duplicate");
        }
        return [
          {
            kind: "create",
            store: "categories",
            value: {
              id: crypto.randomUUID(),
              name,
              kind: change.categoryKind,
              systemKey: null,
              archivedAt: null,
            },
          },
        ];
      }
      const current = rows.find(({ id }) => id === change.id);
      if (
        !current ||
        current.revision !== change.revision ||
        current.archivedAt !== null
      )
        throw new StorageError("stale");
      if (current.systemKey) throw new StorageError("category-system");
      const name =
        change.kind === "rename" ? cleanName(change.name) : current.name;
      if (!name) throw new StorageError("category-name");
      if (
        rows.some(
          (row) =>
            row.id !== current.id &&
            row.kind === current.kind &&
            nameKey(row.name) === nameKey(name),
        )
      ) {
        throw new StorageError("category-duplicate");
      }
      return [
        {
          kind: "update",
          store: "categories",
          expectedRevision: current.revision,
          value: {
            id: current.id,
            name,
            kind: current.kind,
            systemKey: current.systemKey,
            archivedAt:
              change.kind === "archive" ? new Date().toISOString() : null,
          },
        },
      ];
    },
  );
}
