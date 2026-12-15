import type { CartDetails } from "../types/cart";

export type BrowseCoordinates = { latitude: number; longitude: number };

export function distanceInMiles(origin: BrowseCoordinates, cart: CartDetails): number | null {
  const latitude = cart.pickupLatitude;
  const longitude = cart.pickupLongitude;
  if (latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || !Number.isFinite(origin.latitude) || !Number.isFinite(origin.longitude) || Math.abs(origin.latitude) > 90 || Math.abs(origin.longitude) > 180) return null;
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latDiff = radians(latitude - origin.latitude);
  const lonDiff = radians(longitude - origin.longitude);
  const value = Math.sin(latDiff / 2) ** 2 + Math.cos(radians(origin.latitude)) * Math.cos(radians(latitude)) * Math.sin(lonDiff / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, value))));
}
