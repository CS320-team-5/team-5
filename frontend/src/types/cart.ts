export type CartDetails = {
  id: React.Key,
  owner: string,
  ownerId?: number,
  timeLeft: number,
  store: string,
  pickupLocation: string,
  openSpots: number,
  threshold: number,
  curr: number
};
