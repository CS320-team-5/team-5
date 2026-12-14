export type CartDetails = {
  id: React.Key,
  storeId?: number,
  notes?: string,
  owner: string,
  ownerId?: number,
  ownerRating?: number | null;
  timeLeft: number,
  deadline?: string;
  store: string,
  pickupLocation: string,
  pickupLatitude?: number | null;
  pickupLongitude?: number | null;
  openSpots: number,
  threshold: number,
  curr: number
  title?: string;
};
