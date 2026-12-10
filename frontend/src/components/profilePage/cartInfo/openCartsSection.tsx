import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import type { ProfileActivity } from "../../../services/user";
import { profileRating } from "../profileFormatting";
import CommunityAndReputation from "../userInfo/communityAndReputation";
import { OpenCarts, RecentContributions } from "./openCarts";

export default function OpenCartsSection({ data }: { data: ProfileActivity }) {
  return (
    <>
      <section>
        <div className="profile-section-heading">
          <h2>Open Carts {data.openCarts && <span className="profile-count">{data.openCarts.length}</span>}</h2>
          <Link to="/messages">My Carts <ArrowRight size={13} /></Link>
        </div>
        {data.openCarts ? <OpenCarts carts={data.openCarts} stores={data.stores} activity={data.details} /> :
          <p className="profile-muted">Could not load open carts.</p>}
      </section>
      <div className="profile-bottom-grid">
        <RecentContributions contributions={data.contributions} />
        <CommunityAndReputation rating={profileRating(data.reviewCounts)} reviewCounts={data.reviewCounts} />
      </div>
    </>
  );
}
