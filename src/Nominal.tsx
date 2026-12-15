import { usePreferences } from "./preferences/preferences";

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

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
      {value === null
        ? "Belum tersedia"
        : rupiah.format(value).replace(/\s/gu, "")}
    </span>
  );
}
