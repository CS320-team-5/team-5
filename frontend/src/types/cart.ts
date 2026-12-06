/** Cart shape used by the Browse cards and the existing join dialog. */
export type CartDetails = {
  id: React.Key;
  cartid?: number;
  owner: string;
  ownerId?: number;
  ownerAverageRating?: number | null;
  ownerReviewCount?: number;
  storeId?: number;
  store: string;
  storeAddress?: string | null;
  storeType?: 'restaurant' | 'groceries' | 'electronics' | 'etc' | string;
  notes?: string | null;
  pickupLocation: string;
  deadline?: string;
  status?: 'Active' | 'Closed' | 'Completed' | 'Canceled' | string;
  participantCount?: number;
  distanceKm?: number | null;
  membership?: 'owner' | 'active' | 'former' | 'inactive' | null;
  isMember?: boolean;
  hasParticipated?: boolean;
  relationship?: 'owner' | 'participant';
  /** Legacy view-model fields retained for the join dialog and other existing callers. */
  timeLeft: number;
  openSpots?: number;
  threshold: number;
  curr: number;
};
