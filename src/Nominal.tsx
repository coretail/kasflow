import { formatRupiah } from "./domain/money";
import { usePreferences } from "./preferences/preferences";

export default function Nominal({ value }: { value: number | null }) {
  const { hideAmounts } = usePreferences();

  if (hideAmounts) {
    return (
      <span className="nominal">
        <span aria-hidden="true">••••</span>
        <span className="sr-only">Nominal disembunyikan</span>
      </span>
    );
  }

  return (
    <span className="nominal">
      {value === null ? "Belum tersedia" : formatRupiah(value)}
    </span>
  );
}
