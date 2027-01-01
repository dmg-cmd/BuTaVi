export type HotelTourismType = "hotel" | "motel" | "guest_house" | "hostel" | "apartment";

export type HotelColorCategory =
  | "stars_5"
  | "stars_4"
  | "stars_3"
  | "stars_2"
  | "stars_1"
  | "hotel_unrated"
  | "hostel_motel"
  | "guest_apartment";

export type HotelSearchMode = "place" | "nearby" | "route";

export type HotelRadiusKm = 2 | 5 | 10 | 15 | 30;

export interface HotelTargetPoint {
  label: string;
  lat: number;
  lon: number;
}

export interface HotelAddress {
  street: string;
  postcode: string;
  city: string;
}

export interface HotelPlace {
  id: string;
  tourismType: HotelTourismType;
  name: string;
  brand: string | null;
  stars: number | null;
  starsRaw: string | null;
  phone: string | null;
  website: string | null;
  wheelchair: boolean;
  parking: boolean;
  wifi: boolean;
  lat: number;
  lon: number;
  address: HotelAddress;
  kmFromTarget: number;
  kmFromOrigin?: number | null;
  perpendicularDistanceM?: number | null;
  kmFromMe?: number | null;
  isBehindUser?: boolean;
}

export interface HotelFilters {
  query: string;
  minStars: number;
  category: HotelColorCategory | null;
  onlyParking: boolean;
  onlyWifi: boolean;
  brand: string | null;
  sortBy: "distance" | "stars" | "route";
}
