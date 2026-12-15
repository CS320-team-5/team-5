import { CircleCheck, Coins, House, Receipt, Star, Users } from "lucide-react";
import { currency, formatProfileRating } from "../profileFormatting";
import StatisticGrid from "./statisticGrid";

export type CommunityActivitySummary = {
  hosted?: number;
  completed?: number;
  joined?: number;
  contributionCount?: number;
  averageContribution?: number | null;
};

export default function CommunityActivity({ activity, rating }: { activity?: CommunityActivitySummary; rating?: number | null }) {
  return (
    <section aria-labelledby="community-activity-heading">
      <div className="profile-section-heading">
        <h2 id="community-activity-heading">Community activity</h2>
        <small>All time</small>
      </div>
      <StatisticGrid tiles={[
        { label: "Total Carts Hosted", icon: House, value: activity?.hosted, color: "lilac" },
        { label: "Total Contributions", icon: Receipt, value: activity?.contributionCount, color: "lilac" },
        { label: "Average Contribution", icon: Coins, value: activity?.averageContribution == null ? null : currency.format(activity.averageContribution), color: "blue" },
        { label: "Total Carts Joined", icon: Users, value: activity?.joined, color: "blue" },
        { label: "Completed Carts", icon: CircleCheck, value: activity?.completed, color: "peach" },
        { label: "Average Rating", icon: Star, value: formatProfileRating(rating), color: "cream" },
      ]} />
    </section>
  );
}
