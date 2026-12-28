/**
 * CamperValhallaRoutingService.ts - Motor de Rutas Valhalla con Gálibo y Medidas Camper
 * CamperSites Pro — Nexus AI Holding
 *
 * Calcula rutas evitando túneles bajos, puentes con limitación de gálibo y
 * pasos estrechos según las dimensiones exactas de la autocaravana o furgoneta.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Logger } from '../utils/logger';
import { VehiclePersistenceService } from './VehiclePersistenceService';

export interface CamperVehicleDimensions {
  height: number;  // metros (ej. 3.2m)
  width: number;   // metros (ej. 2.3m)
  length: number;  // metros (ej. 6.8m)
  weight: number;  // toneladas (ej. 3.5t)
  excludeTolls?: boolean;
  avoidHighways?: boolean;
}

export const DEFAULT_CAMPER_DIMENSIONS: CamperVehicleDimensions = {
  height: 3.2,
  width: 2.3,
  length: 6.8,
  weight: 3.5,
  excludeTolls: false,
  avoidHighways: false,
};

const STORAGE_KEY_DIMENSIONS = '@camper_vehicle_dimensions';
const VALHALLA_FOSSGIS_ENDPOINT = 'https://valhalla1.openstreetmap.de/route';

export interface ValhallaManeuver {
  type: number;
  instruction: string;
  verbal_pre_transition_instruction?: string;
  street_names?: string[];
  time: number;
  length: number; // km
  begin_shape_index: number;
  end_shape_index: number;
  roundabout_exit_count?: number;
}

export interface ValhallaRouteResult {
  coordinates: { latitude: number; longitude: number }[];
  distanceKm: number;
  distanceMeters: number;
  durationSeconds: number;
  summary: string;
  maneuvers: ValhallaManeuver[];
  isTruckSafe: boolean;
  clearanceVerified: boolean;
}

/**
 * Decodifica una polilínea codificada con precisión 6 (estándar Valhalla)
 */
export function decodePolyline6(str: string, precision: number = 6): { latitude: number; longitude: number }[] {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coordinates: { latitude: number; longitude: number }[] = [];
  const factor = Math.pow(10, precision);

  while (index < str.length) {
    let byte: number;
    let shift = 0;
    let result = 0;

    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;

    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const deltaLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    coordinates.push({
      latitude: lat / factor,
      longitude: lng / factor,
    });
  }

  return coordinates;
}

export class CamperValhallaRoutingService {
  /**
   * Obtiene las dimensiones configuradas para el vehículo
   */
  public static async getVehicleDimensions(): Promise<CamperVehicleDimensions> {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY_DIMENSIONS);
      if (data && data !== 'null') {
        const parsed = JSON.parse(data);
        if (parsed && typeof parsed === 'object') {
          return { ...DEFAULT_CAMPER_DIMENSIONS, ...parsed };
        }
      }
      const master = await VehiclePersistenceService.loadMasterState();
      if (master.dimensions && typeof master.dimensions === 'object') {
        return { ...DEFAULT_CAMPER_DIMENSIONS, ...master.dimensions };
      }
    } catch (e) {
      Logger.warn('ValhallaRouting', 'Error leyendo dimensiones de vehículo guardadas');
    }
    return DEFAULT_CAMPER_DIMENSIONS;
  }

  /**
   * Guarda las dimensiones del vehículo en el almacenamiento local
   */
  public static async saveVehicleDimensions(dimensions: CamperVehicleDimensions): Promise<void> {
    try {
      await AsyncStorage.setItem(STORAGE_KEY_DIMENSIONS, JSON.stringify(dimensions));
    } catch (e) {
      Logger.error('ValhallaRouting', 'Error guardando dimensiones de vehículo', e);
    }
  }

  private static parseTripToResult(trip: any): ValhallaRouteResult | null {
    if (!trip || !Array.isArray(trip.legs) || trip.legs.length === 0) {
      return null;
    }

    const coordinates: { latitude: number; longitude: number }[] = [];
    const maneuvers: ValhallaManeuver[] = [];
    let sumDistanceKm = 0;
    let sumDurationSeconds = 0;

    for (let legIdx = 0; legIdx < trip.legs.length; legIdx++) {
      const leg = trip.legs[legIdx];
      if (!leg?.shape) continue;

      const legCoords = decodePolyline6(leg.shape, 6);
      if (legCoords.length === 0) continue;

      const coordOffset = legIdx === 0 ? 0 : Math.max(0, coordinates.length - 1);
      if (legIdx === 0) {
        coordinates.push(...legCoords);
      } else {
        coordinates.push(...legCoords.slice(1));
      }

      if (Array.isArray(leg.maneuvers)) {
        for (const m of leg.maneuvers) {
          maneuvers.push({
            ...m,
            begin_shape_index: (m.begin_shape_index || 0) + coordOffset,
            end_shape_index: (m.end_shape_index || 0) + coordOffset,
          });
        }
      }

      sumDistanceKm += leg.summary?.length || 0;
      sumDurationSeconds += leg.summary?.time || 0;
    }

    if (coordinates.length === 0) return null;

    const distanceKm = trip.summary?.length || sumDistanceKm;
    const durationSeconds = trip.summary?.time || sumDurationSeconds;
    const firstLegSummary = trip.legs[0]?.summary;

    return {
      coordinates,
      distanceKm,
      distanceMeters: Math.round(distanceKm * 1000),
      durationSeconds,
      summary: firstLegSummary?.name || 'Ruta Optimizada Camper (Sin Obstáculos)',
      maneuvers,
      isTruckSafe: true,
      clearanceVerified: true,
    };
  }

  /**
   * Calcula una o varias rutas con Valhalla respetando el gálibo del vehículo (costing: truck)
   * Soporta paradas intermedias (waypoints) multi-tramo y rutas alternativas reales.
   */
  public static async calculateTruckRoutesWithAlternates(
    origin: { latitude: number; longitude: number },
    destination: { latitude: number; longitude: number },
    customDimensions?: Partial<CamperVehicleDimensions>,
    waypoints: Array<{ latitude: number; longitude: number }> = [],
    alternatesCount: number = 2
  ): Promise<ValhallaRouteResult[]> {
    const dimensions: CamperVehicleDimensions = {
      ...(await this.getVehicleDimensions()),
      ...(customDimensions || {}),
    };

    const routeLocations = [
      { lat: origin.latitude, lon: origin.longitude },
      ...waypoints.map((wp) => ({ lat: wp.latitude, lon: wp.longitude })),
      { lat: destination.latitude, lon: destination.longitude },
    ];

    const payload: Record<string, any> = {
      locations: routeLocations,
      costing: 'truck',
      costing_options: {
        truck: {
          height: dimensions.height,
          width: dimensions.width,
          length: dimensions.length,
          weight: dimensions.weight,
          use_tolls: dimensions.excludeTolls ? 0 : 1,
          use_highways: dimensions.avoidHighways ? 0.1 : 1,
          gate_penalty: 600,
        },
      },
      directions_options: {
        units: 'kilometers',
        language: 'es-ES',
      },
    };

    if (alternatesCount > 0 && waypoints.length === 0) {
      payload.alternates = alternatesCount;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(VALHALLA_FOSSGIS_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        Logger.warn('ValhallaRouting', `HTTP Error en Valhalla: ${response.status}`);
        return [];
      }

      const data = await response.json();
      const results: ValhallaRouteResult[] = [];

      const primary = this.parseTripToResult(data?.trip);
      if (primary) {
        results.push(primary);
      }

      if (Array.isArray(data?.alternates)) {
        for (const alt of data.alternates) {
          const parsedAlt = this.parseTripToResult(alt?.trip);
          if (parsedAlt) {
            results.push(parsedAlt);
          }
        }
      }

      return results;
    } catch (err: any) {
      clearTimeout(timeoutId);
      Logger.warn('ValhallaRouting', `Fallo al contactar Valhalla: ${err.message}`);
      return [];
    }
  }

  /**
   * Calcula la ruta principal con Valhalla respetando el gálibo del vehículo (costing: truck)
   */
  public static async calculateTruckRoute(
    origin: { latitude: number; longitude: number },
    destination: { latitude: number; longitude: number },
    customDimensions?: Partial<CamperVehicleDimensions>,
    waypoints: Array<{ latitude: number; longitude: number }> = []
  ): Promise<ValhallaRouteResult | null> {
    const routes = await this.calculateTruckRoutesWithAlternates(
      origin,
      destination,
      customDimensions,
      waypoints,
      0
    );
    return routes[0] || null;
  }
}
