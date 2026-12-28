/**
 * OverpassPoiService.ts - Carga bajo demanda de servicios reales OpenStreetMap (Nominatim) + MITECO (Gasolineras)
 * Solo consulta y dibuja en el mapa cuando el usuario selecciona explícitamente un filtro de servicio.
 */

import { Logger } from '../utils/logger';
import { FuelPriceService } from './FuelPriceService';

export interface OnDemandServicePoi {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  category: string;
  description?: string;
  address?: string;
  has_water?: boolean;
  has_electricity?: boolean;
  price?: number | null;
}

interface NominatimFilterSpec {
  q: string;
  bboxDeltaDeg: number;
  category: string;
  defaultName: string;
  hasWater?: boolean;
}

const FILTER_SPECS: Record<string, NominatimFilterSpec> = {
  water: {
    q: 'fuente',
    bboxDeltaDeg: 0.06,
    category: 'LLENADO_AGUA',
    defaultName: 'Fuente / Punto de Agua',
    hasWater: true,
  },
  glp: {
    q: 'gasolinera',
    bboxDeltaDeg: 0.09,
    category: 'GASOLINERA_GLP',
    defaultName: 'Estación de Servicio',
  },
  supermarket: {
    q: 'supermercado',
    bboxDeltaDeg: 0.06,
    category: 'SUPERMERCADO',
    defaultName: 'Supermercado',
  },
  food: {
    q: 'restaurante',
    bboxDeltaDeg: 0.06,
    category: 'RESTAURANTE',
    defaultName: 'Restaurante',
  },
  sos_help: {
    q: 'farmacia',
    bboxDeltaDeg: 0.06,
    category: 'FARMACIA',
    defaultName: 'Farmacia',
  },
  camper: {
    q: 'camping',
    bboxDeltaDeg: 0.25,
    category: 'CAMPING',
    defaultName: 'Camping / Área Camper',
    hasWater: true,
  },
};

const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const APP_USER_AGENT = 'CamperSitesPro/2.2.0 (support@campersitespro.app)';
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 6000;
const MAX_LIMIT = 25;

interface CacheEntry {
  timestamp: number;
  items: OnDemandServicePoi[];
}

const poiCache = new Map<string, CacheEntry>();

function isNearDuplicate(list: OnDemandServicePoi[], lat: number, lng: number): boolean {
  return list.some(
    (existing) =>
      Math.abs(existing.latitude - lat) < 0.00025 &&
      Math.abs(existing.longitude - lng) < 0.00025
  );
}

async function fetchNominatimPois(
  spec: NominatimFilterSpec,
  lat: number,
  lng: number
): Promise<OnDemandServicePoi[]> {
  const d = spec.bboxDeltaDeg;
  const minLng = (lng - d).toFixed(5);
  const maxLat = (lat + d).toFixed(5);
  const maxLng = (lng + d).toFixed(5);
  const minLat = (lat - d).toFixed(5);
  const viewbox = `${minLng},${maxLat},${maxLng},${minLat}`;

  const url =
    `${NOMINATIM_ENDPOINT}?format=jsonv2` +
    `&q=${encodeURIComponent(spec.q)}` +
    `&viewbox=${encodeURIComponent(viewbox)}` +
    `&bounded=1&limit=${MAX_LIMIT}`;

  const controller = new AbortController();
  const timeoutId: ReturnType<typeof setTimeout> = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': APP_USER_AGENT,
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      Logger.warn('OverpassPoiService', `Nominatim HTTP ${response.status} for ${spec.q}`);
      return [];
    }

    const items = await response.json();
    if (!Array.isArray(items)) return [];

    const pois: OnDemandServicePoi[] = [];
    for (const item of items) {
      const elLat = parseFloat(item.lat);
      const elLng = parseFloat(item.lon);
      if (!Number.isFinite(elLat) || !Number.isFinite(elLng)) continue;

      const rawName = item.name || (typeof item.display_name === 'string' ? item.display_name.split(',')[0] : '');
      const name = rawName ? String(rawName).trim() : spec.defaultName;
      const osmType = item.osm_type || 'node';
      const osmId = item.osm_id || `${elLat.toFixed(5)}_${elLng.toFixed(5)}`;

      pois.push({
        id: `osm_${osmType}_${osmId}`,
        name,
        latitude: elLat,
        longitude: elLng,
        category: spec.category,
        address: typeof item.display_name === 'string' ? item.display_name : undefined,
        description: spec.defaultName,
        has_water: spec.hasWater ? true : undefined,
      });
    }
    return pois;
  } catch (error) {
    clearTimeout(timeoutId);
    Logger.warn('OverpassPoiService', `Nominatim silent fail for ${spec.q}`, error);
    return [];
  }
}

export class OverpassPoiService {
  public static isSupportedFilter(filterId: string): boolean {
    return Object.prototype.hasOwnProperty.call(FILTER_SPECS, filterId);
  }

  public static clearCache(): void {
    poiCache.clear();
  }

  public static async fetchServicePois(
    filterId: string,
    lat: number,
    lng: number
  ): Promise<OnDemandServicePoi[]> {
    const spec = FILTER_SPECS[filterId];
    if (!spec || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return [];
    }

    const cacheKey = `${filterId}_${lat.toFixed(2)}_${lng.toFixed(2)}`;
    const cached = poiCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.items;
    }

    const nominatimPromise = fetchNominatimPois(spec, lat, lng);
    const mitecoPromise =
      filterId === 'glp'
        ? FuelPriceService.getNearbyFuelStations(lat, lng, 'diesel', 8).catch(() => [])
        : Promise.resolve([]);

    const [nominatimPois, mitecoStations] = await Promise.all([nominatimPromise, mitecoPromise]);

    const seenIds = new Set<string>();
    const deduped: OnDemandServicePoi[] = [];

    for (const poi of nominatimPois) {
      if (seenIds.has(poi.id) || isNearDuplicate(deduped, poi.latitude, poi.longitude)) {
        continue;
      }
      seenIds.add(poi.id);
      deduped.push(poi);
    }

    if (filterId === 'glp' && Array.isArray(mitecoStations)) {
      for (const st of mitecoStations.slice(0, 25)) {
        if (!Number.isFinite(st.latitude) || !Number.isFinite(st.longitude)) continue;
        if (seenIds.has(st.id) || isNearDuplicate(deduped, st.latitude, st.longitude)) {
          continue;
        }
        seenIds.add(st.id);
        const priceParts: string[] = [];
        if (st.dieselPrice) priceParts.push(`Diésel: ${st.dieselPrice.toFixed(3)}€/L`);
        if (st.glpPrice) priceParts.push(`GLP: ${st.glpPrice.toFixed(3)}€/L`);
        deduped.push({
          id: st.id,
          name: st.name || 'Gasolinera',
          latitude: st.latitude,
          longitude: st.longitude,
          category: 'GASOLINERA_GLP',
          address: [st.address, st.locality].filter(Boolean).join(', '),
          description: priceParts.length > 0 ? priceParts.join(' · ') : st.schedule || 'Estación MITECO',
        });
      }
    }

    poiCache.set(cacheKey, { timestamp: Date.now(), items: deduped });
    return deduped;
  }
}
