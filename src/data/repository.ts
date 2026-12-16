import { liveQuery, type Dexie } from "dexie";
import { createDatabase } from "./database";
import {
  entitySchemas,
  idSchema,
  revisionSchema,
  type Entity,
  type StoreName,
} from "./schema";
import { asStorageError, StorageError } from "./storage-error";

type WithoutMetadata<T> = T extends unknown
  ? Omit<T, "revision" | "createdAt" | "updatedAt">
  : never;

type EntityInput<S extends StoreName> = WithoutMetadata<Entity<S>>;

export type Change = {
  [S in StoreName]:
    | { kind: "create"; store: S; value: EntityInput<S> }
    | {
        kind: "update";
        store: S;
        value: EntityInput<S>;
        expectedRevision: number;
      }
    | { kind: "delete"; store: S; id: string; expectedRevision: number };
}[StoreName];

export interface RepositoryReader {
  get<S extends StoreName>(
    store: S,
    id: string,
  ): Promise<Entity<S> | undefined>;
  list<S extends StoreName>(store: S): Promise<Entity<S>[]>;
  accountTransactions(id: string): Promise<Entity<"transactions">[]>;
}

export interface LocalRepository {
  open(): Promise<void>;
  get<S extends StoreName>(
    store: S,
    id: string,
  ): Promise<Entity<S> | undefined>;
  list<S extends StoreName>(store: S): Promise<Entity<S>[]>;
  observe<S extends StoreName>(
    store: S,
    onRows: (rows: Entity<S>[]) => void,
    onError: (error: StorageError) => void,
  ): () => void;
  commit(
    operationId: string,
    changes: readonly Change[],
  ): Promise<"committed" | "already-committed">;
  commitWith(
    operationId: string,
    stores: readonly StoreName[],
    plan: (
      read: RepositoryReader,
      context: { now: string },
    ) => Promise<readonly Change[]>,
  ): Promise<"committed" | "already-committed">;
  observeSnapshot<T>(
    stores: readonly StoreName[],
    query: (read: RepositoryReader) => Promise<T>,
    onValue: (value: T) => void,
    onError: (error: StorageError) => void,
  ): () => void;
}

function parseEntity<S extends StoreName>(store: S, value: unknown): Entity<S> {
  return entitySchemas[store].parse(value) as Entity<S>;
}

async function storageCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw asStorageError(error);
  }
}

export function createLocalRepository(
  db: Dexie = createDatabase(),
): LocalRepository {
  function list<S extends StoreName>(store: S): Promise<Entity<S>[]> {
    return storageCall(async () => {
      const rows: unknown[] = await db.table(store).toArray();
      return rows.map((row) => parseEntity(store, row));
    });
  }

  const reader: RepositoryReader = {
    get: (store, id) =>
      storageCall(async () => {
        const row: unknown = await db.table(store).get(idSchema.parse(id));
        return row === undefined ? undefined : parseEntity(store, row);
      }),
    list,
    accountTransactions: (id) =>
      storageCall(async () => {
        const key = idSchema.parse(id);
        const rows: unknown[] = await db
          .table("transactions")
          .where("accountId")
          .equals(key)
          .or("destinationId")
          .equals(key)
          .distinct()
          .toArray();
        return rows.map((row) => parseEntity("transactions", row));
      }),
  };

  const repo: LocalRepository = {
    open: () =>
      storageCall(async () => {
        await db.open();
      }),
    get: reader.get,
    list: reader.list,
    observe(store, onRows, onError) {
      return repo.observeSnapshot(
        [store],
        (read) => read.list(store),
        onRows,
        onError,
      );
    },
    observeSnapshot(stores, query, onValue, onError) {
      let active = true;
      let subscription: { unsubscribe(): void } | undefined;
      void db
        .open()
        .then(() => {
          if (!active) return;
          subscription = liveQuery(() =>
            db.transaction(
              "r",
              stores.map((store) => db.table(store)),
              () => query(reader),
            ),
          ).subscribe({
            next: onValue,
            error: (error) => onError(asStorageError(error)),
          });
        })
        .catch((error: unknown) => {
          if (active) onError(asStorageError(error));
        });
      return () => {
        active = false;
        subscription?.unsubscribe();
      };
    },
    commit(operationId, changes) {
      const stores = [...new Set(changes.map((change) => change.store))];
      return repo.commitWith(operationId, stores, async () => changes);
    },
    commitWith(operationId, stores, plan) {
      return storageCall(async () => {
        const id = idSchema.parse(operationId);
        const operations = db.table<
          { id: string; committedAt: string },
          string
        >("operations");

        return db.transaction(
          "rw",
          [operations, ...stores.map((store) => db.table(store))],
          async () => {
            // Reserve one operation ID per user action. All retries of that action reuse it.
            if (await operations.get(id)) return "already-committed";
            // The planner may await repository reads in this transaction before returning writes.
            const now = new Date().toISOString();
            const changes = await plan(reader, { now });
            if (
              !changes.length ||
              changes.some((change) => !stores.includes(change.store))
            ) {
              throw new StorageError("invalid");
            }
            for (const change of changes) {
              const table = db.table(change.store);
              if (change.kind === "create") {
                await table.add(
                  parseEntity(change.store, {
                    ...change.value,
                    createdAt: now,
                    updatedAt: now,
                    revision: 1,
                  }),
                );
                continue;
              }

              const key = idSchema.parse(
                change.kind === "delete" ? change.id : change.value.id,
              );
              const previous: unknown = await table.get(key);
              const expected = revisionSchema.parse(change.expectedRevision);
              if (previous === undefined) throw new StorageError("stale");
              const current = parseEntity(change.store, previous);
              if (current.revision !== expected)
                throw new StorageError("stale");

              if (change.kind === "delete") {
                await table.delete(key);
              } else {
                await table.put(
                  parseEntity(change.store, {
                    ...change.value,
                    createdAt: current.createdAt,
                    updatedAt: now,
                    revision: expected + 1,
                  }),
                );
              }
            }

            await operations.add({ id, committedAt: now });
            return "committed";
          },
        );
      });
    },
  };
  return repo;
}
