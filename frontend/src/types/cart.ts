export type CartDetails = {
  id: React.Key,
  storeId?: number,
  notes?: string,
  owner: string,
  ownerId?: number,
  timeLeft: number,
  store: string,
  pickupLocation: string,
  openSpots: number,
  threshold: number,
  curr: number
  title?: string;
};
