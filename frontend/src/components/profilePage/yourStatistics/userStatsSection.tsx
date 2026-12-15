import { CircleCheck, Coins, House, Receipt, ShoppingBag, Star, Users, Wallet } from "lucide-react";
import type { ProfileActivity } from "../../../services/user";
import { contributionTotals, currency, formatProfileRating, profileRating } from "../profileFormatting";
import StatisticGrid from "./statisticGrid";
import { ContributionsByStore, SpendingOverTime } from "./statisticBanners";

export default function UserStatsSection({ data }: { data: ProfileActivity }) {
  const rating = profileRating(data.reviewCounts);
  const { count, total: spending, average } = contributionTotals(data);
  const tiles = [
    { label: "Total Spending", icon: Wallet, value: spending == null ? null : currency.format(spending), color: "mint" },
    { label: "Average Contribution", icon: Coins, value: average == null ? null : currency.format(average), color: "blue" },
    { label: "Total Contributions", icon: Receipt, value: count, color: "lilac" },
    { label: "Average Rating", icon: Star, value: formatProfileRating(rating), color: "cream" },
    { label: "Total Carts Joined", icon: Users, value: data.joined, color: "blue" },
    { label: "Total Carts Hosted", icon: House, value: data.hosted, color: "lilac" },
    { label: "Open Carts Hosted", icon: ShoppingBag, value: data.openHosted, color: "mint" },
    { label: "Completed Carts", icon: CircleCheck, value: data.completed, color: "peach" },
  ];

  return (
    <section>
      <div className="profile-section-heading"><h2>Your statistics</h2><small>All time</small></div>
      <StatisticGrid tiles={tiles} />
      <div className="profile-chart-grid">
        <SpendingOverTime contributions={data.contributions} />
        <ContributionsByStore contributions={data.contributions} />
      </div>
    </section>
  );
}
