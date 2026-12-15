import { formatRupiah } from "./domain/money";
import { usePreferences } from "./preferences/preferences";

export default function Nominal({
  value,
  signed,
}: {
  value: number | null;
  signed?: boolean;
}) {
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
      {signed && value !== null && value > 0 && "+"}
      {value === null ? "Belum tersedia" : formatRupiah(value)}
    </span>
  );
}
