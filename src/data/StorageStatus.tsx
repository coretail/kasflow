import { useProfile } from "../accounts/profile-context";

export default function StorageStatus() {
  const { state, retry } = useProfile();
  if (state.status !== "error") return null;
  const { error } = state;

  return (
    <div className="panel mb-4 border-(--danger)">
      <p role="alert" className="font-semibold">
        {error.code === "invalid"
          ? "Data tersimpan tidak dapat dibaca."
          : error.message}{" "}
        KasFlow tidak mereset data Anda.
      </p>
      <button type="button" className="control mt-3" onClick={retry}>
        Coba lagi
      </button>
    </div>
  );
}
