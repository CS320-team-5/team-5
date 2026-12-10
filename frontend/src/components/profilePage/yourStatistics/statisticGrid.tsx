import type { LucideIcon } from "lucide-react";

type Statistic = {
  label: string;
  icon: LucideIcon;
  value: string | number | null | undefined;
  color: "mint" | "blue" | "lilac" | "cream" | "peach";
};

export default function StatisticGrid({ tiles }: { tiles: Statistic[] }) {
  return (
    <dl className="profile-stat-grid">
      {tiles.map(({ label, icon: Icon, value, color }) => (
        <div className={`profile-stat is-${color}`} key={label}>
          <dt><Icon size={15} aria-hidden="true" /> {label}</dt>
          <dd>{value ?? <span aria-label="Unavailable">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
