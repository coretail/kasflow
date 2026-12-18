import { formatGoldWeight } from "../domain/gold";
import { usePreferences } from "../preferences/preferences";

export function GoldWeight({ units }: { units: number }) {
  const { hideAmounts } = usePreferences();
  return (
    <span className="nominal">
      {hideAmounts ? (
        <>
          <span aria-hidden="true">••••</span>
          <span className="sr-only">Berat disembunyikan</span>
        </>
      ) : (
        <>{formatGoldWeight(units)} g</>
      )}
    </span>
  );
}
