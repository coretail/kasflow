import type { Profile } from "../../accounts/accounts";
import {
  reportAccount,
  reportExpense,
  reportIncome,
  reportInstallment,
  reportLiability,
  reportPayment,
  reportProfile,
  reportRepayment,
} from "./report-profile";

export const reportScaleToday = "2026-12-31";
const transactionCount = 10_000;
const liabilityCount = 1_000;
const repaymentCount = liabilityCount;
const cashTransactionCount = transactionCount - repaymentCount;

function id(offset: number): string {
  return `00000000-0000-4000-8000-${offset.toString(16).padStart(12, "0")}`;
}

function dateFor(index: number): string {
  return `2026-12-${String((index % 28) + 1).padStart(2, "0")}`;
}

export function reportScaleProfile(): Profile {
  const account = id(0x100);
  const transactions: Profile["transactions"] = [];
  for (let index = 0; index < cashTransactionCount; index += 1) {
    const date = dateFor(index);
    transactions.push(
      index % 2 === 0
        ? reportIncome(
            id(0x1000 + index),
            account,
            "00000000-0000-4000-8000-000000000101",
            1_000,
            date,
            "Pemasukan sintetis",
          )
        : reportExpense(
            id(0x1000 + index),
            account,
            "00000000-0000-4000-8000-000000000102",
            1_000,
            date,
            "Pengeluaran sintetis",
          ),
    );
  }

  const liabilities: Profile["liabilities"] = [];
  const installments: Profile["installments"] = [];
  const payments: Profile["payments"] = [];
  for (let index = 0; index < liabilityCount; index += 1) {
    const liabilityId = id(0x3000 + index);
    const repaymentId = id(0x5000 + index);
    liabilities.push(
      reportLiability(liabilityId, {
        kind: "paylater",
        origin: "new",
        party: "SPayLater",
        title: `Tagihan sintetis ${index + 1}`,
        recordedDate: "2026-12-01",
        totalDue: 1_000,
        term: 1,
        firstDueDate: "2026-12-10",
      }),
    );
    installments.push(
      reportInstallment(
        id(0x4000 + index),
        liabilityId,
        1,
        "2026-12-10",
        1_000,
      ),
    );
    transactions.push(
      reportRepayment(repaymentId, account, liabilityId, 1_000, "2026-12-09"),
    );
    payments.push(
      reportPayment(id(0x6000 + index), liabilityId, repaymentId, "2026-12-09"),
    );
  }

  return reportProfile(
    {
      accounts: [reportAccount(account, "BCA", "2026-01-01", 10_000_000)],
      transactions,
      liabilities,
      installments,
      payments,
    },
    reportScaleToday,
  );
}
