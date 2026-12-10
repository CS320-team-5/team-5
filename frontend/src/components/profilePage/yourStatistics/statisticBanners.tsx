import { useState } from "react";
import type { Contribution } from "../../../services/user";
import { currency } from "../profileFormatting";

const periods = ["Weekly", "Monthly", "Yearly"] as const;
type Period = typeof periods[number];
const dateLabel = (date: Date, options: Intl.DateTimeFormatOptions) =>
  date.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

function spendingBuckets(period: Period, contributions: Contribution[], now: Date) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const monday = now.getUTCDate() - (now.getUTCDay() + 6) % 7;
  const count = period === "Weekly" ? 7 : period === "Monthly" ? 12 : 5;
  const buckets = Array.from({ length: count + 1 }, (_, index) => {
    if (period === "Weekly") return new Date(Date.UTC(year, month, monday + index));
    if (period === "Monthly") return new Date(Date.UTC(year, index));
    return new Date(Date.UTC(year - 4 + index, 0));
  });
  return buckets.slice(0, count).map((start, index) => ({
    label: dateLabel(start, period === "Weekly" ? { weekday: "short" } :
      period === "Monthly" ? { month: "short" } : { year: "numeric" }),
    amount: contributions.reduce((sum, row) => {
      const date = Date.parse(row.date);
      return date >= start.getTime() && date < buckets[index + 1].getTime() ? sum + row.amount : sum;
    }, 0),
  }));
}

export function SpendingOverTime({ contributions }: { contributions: Contribution[] }) {
  const [period, setPeriod] = useState<Period>("Monthly");
  const [now] = useState(() => new Date());
  const buckets = spendingBuckets(period, contributions, now);
  const total = buckets.reduce((sum, bucket) => sum + bucket.amount, 0);
  const max = Math.max(4, Math.ceil(Math.max(...buckets.map(bucket => bucket.amount)) / 4) * 4);
  const points = buckets.map((bucket, index) => ({
    x: 48 + index * 546 / (buckets.length - 1),
    y: 138 - bucket.amount / max * 126,
  }));
  const line = points.map(point => `${point.x},${point.y}`).join(" ");

  return (
    <section className="profile-panel profile-spending">
      <div className="profile-section-heading">
        <h2>Spending over time</h2>
        <div className="profile-periods" aria-label="Spending period" role="group">
          {periods.map(option => <button key={option} type="button" aria-pressed={period === option} onClick={() => setPeriod(option)}>{option}</button>)}
        </div>
      </div>
      <p className="profile-chart-total"><strong>{currency.format(total)}</strong> <small>{period === "Weekly" ? "this week" : period === "Monthly" ? `in ${now.getUTCFullYear()}` : "over five years"}</small></p>
      <svg className="profile-chart" viewBox="0 0 606 167" role="img" aria-label={`${period} spending: ${buckets.map(bucket => `${bucket.label} ${currency.format(bucket.amount)}`).join(", ")}`}>
        {[0, 1, 2, 3, 4].map(index => {
          const y = 138 - index * 31.5;
          return <g key={index}><line x1="42" x2="594" y1={y} y2={y} /><text x="0" y={y + 3}>${max / 4 * index}</text></g>;
        })}
        <polygon points={`48,138 ${line} 594,138`} />
        <polyline points={line} />
        {points.map((point, index) => <g key={buckets[index].label}>
          <circle cx={point.x} cy={point.y} r="2.5"><title>{buckets[index].label} {currency.format(buckets[index].amount)}</title></circle>
          <text x={point.x} y="160" textAnchor="middle">{buckets[index].label}</text>
        </g>)}
      </svg>
      <small className="profile-chart-key">Your contributions by date joined</small>
    </section>
  );
}

export function ContributionsByStore({ contributions }: { contributions: Contribution[] }) {
  const counts = new Map<string, number>();
  for (const row of contributions) counts.set(row.store, (counts.get(row.store) ?? 0) + 1);
  const stores = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4);
  const top = stores[0];
  return (
    <section className="profile-panel">
      <h2>Contributions by store</h2>
      <p className="profile-muted">{contributions.length ? `${contributions.length} contributions across ${counts.size} stores` : "No contributions to display."}</p>
      {top && <>
        <ul className="profile-bars">
          {stores.map(([store, count]) => <li key={store}>
            <span>{store}</span><span className="profile-bar"><span style={{ width: `${count / top[1] * 100}%` }} /></span><strong>{count}</strong>
          </li>)}
        </ul>
        <div className="profile-callout"><strong>Most contributions · {top[0]}</strong><small>{top[1]} contributions</small></div>
      </>}
    </section>
  );
}
