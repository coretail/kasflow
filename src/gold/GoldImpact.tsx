import type { Profile } from "../accounts/accounts";
import Nominal from "../Nominal";
import { GoldWeight } from "./holdings";
import type { GoldCorrectionImpact } from "./corrections";

export default function GoldImpact({
  impact,
  profile,
}: {
  impact: GoldCorrectionImpact;
  profile: Profile;
}) {
  return (
    <dl className="cash-impacts">
      {impact.brands.map((item) => (
        <div key={item.brand}>
          <dt>Saldo {item.brand}</dt>
          <dd>
            Sebelum <GoldWeight units={item.before} /> Setelah{" "}
            <GoldWeight units={item.after} />
          </dd>
        </div>
      ))}
      <div>
        <dt>Total emas</dt>
        <dd>
          Sebelum <GoldWeight units={impact.totalWeight.before} /> Setelah{" "}
          <GoldWeight units={impact.totalWeight.after} />
        </dd>
      </div>
      {impact.cash.map((item) => (
        <div key={item.accountId}>
          <dt>
            Kas{" "}
            {profile.accounts.find((account) => account.id === item.accountId)
              ?.name ?? "Rekening"}
          </dt>
          <dd>
            Sebelum <Nominal value={item.before} /> Setelah{" "}
            <Nominal value={item.after} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
