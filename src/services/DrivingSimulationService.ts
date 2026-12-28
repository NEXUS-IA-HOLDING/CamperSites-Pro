/**
 * DrivingSimulationService.ts - Motor de Simulación de Conducción 3D en Cabina
 * CamperSites Pro - Demo Drive & Screen Recording Tool
 *
 * Permite simular una ruta realista en 3D sin necesidad de desplazarse físicamente:
 * - Acelera de 0 a 75 km/h con cálculo continuo de rumbo (bearing)
 * - Mueve el vehículo suavemente por las coordenadas de la ruta
 * - Dispara alertas de radares DGT, velocímetro HUD y sensores de viento
 * - Ideal para que el usuario pruebe la cabina 3D y grabe clips virales para TikTok
 */

import haversine from 'haversine-distance';

export interface SimulatedCoordinate {
  latitude: number;
  longitude: number;
  heading?: number;
}

export type SimulationCallback = (position: {
  latitude: number;
  longitude: number;
  speed: number; // m/s
  heading: number;
  progressPercent: number;
}) => void;

// Ruta escénica por defecto: Cabo de Gata (Almería) hacia calas salvajes
export const DEFAULT_SCENIC_COASTAL_ROUTE: SimulatedCoordinate[] = [
  { latitude: 36.7820, longitude: -2.1950 },
  { latitude: 36.7850, longitude: -2.1920 },
  { latitude: 36.7895, longitude: -2.1880 },
  { latitude: 36.7940, longitude: -2.1830 },
  { latitude: 36.7985, longitude: -2.1770 },
  { latitude: 36.8040, longitude: -2.1700 },
  { latitude: 36.8110, longitude: -2.1610 },
  { latitude: 36.8180, longitude: -2.1520 },
  { latitude: 36.8250, longitude: -2.1430 },
  { latitude: 36.8310, longitude: -2.1350 },
  { latitude: 36.8370, longitude: -2.1260 },
  { latitude: 36.8420, longitude: -2.1180 },
  { latitude: 36.8480, longitude: -2.1090 },
  { latitude: 36.8530, longitude: -2.1000 },
  { latitude: 36.8590, longitude: -2.0910 },
  { latitude: 36.8650, longitude: -2.0820 },
  { latitude: 36.8710, longitude: -2.0730 },
  { latitude: 36.8780, longitude: -2.0620 },
  { latitude: 36.8840, longitude: -2.0510 },
  { latitude: 36.8900, longitude: -2.0400 },
  { latitude: 36.8950, longitude: -2.0290 },
  { latitude: 36.9010, longitude: -2.0180 },
  { latitude: 36.9060, longitude: -2.0080 },
];

function calculateBearing(
  startLat: number,
  startLng: number,
  destLat: number,
  destLng: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;

  const y = Math.sin(toRad(destLng - startLng)) * Math.cos(toRad(destLat));
  const x =
    Math.cos(toRad(startLat)) * Math.sin(toRad(destLat)) -
    Math.sin(toRad(startLat)) * Math.cos(toRad(destLat)) * Math.cos(toRad(destLng - startLng));

  const brng = toDeg(Math.atan2(y, x));
  return (brng + 360) % 360;
}

class DrivingSimulationService {
  private timer: any = null;
  private isSimulating: boolean = false;
  private coordinates: SimulatedCoordinate[] = [];
  private cumulativeDistances: number[] = [];
  private totalDistanceMeters: number = 0;
  private distanceTraveledMeters: number = 0;
  private lastTickTimestamp: number = 0;
  private currentSpeedKmH: number = 0;
  private targetSpeedKmH: number = 72; // Velocidad de crucero estándar camper
  private callback: SimulationCallback | null = null;
  private onEndCallback: (() => void) | null = null;

  public isActive(): boolean {
    return this.isSimulating;
  }

  public getDefaultDemoRoute(): SimulatedCoordinate[] {
    return DEFAULT_SCENIC_COASTAL_ROUTE;
  }

  public startSimulation(
    routeCoordinates?: SimulatedCoordinate[],
    onUpdate?: SimulationCallback,
    onEnd?: () => void
  ): boolean {
    if (this.isSimulating) {
      this.stopSimulation();
    }

    this.coordinates =
      routeCoordinates && routeCoordinates.length >= 2
        ? routeCoordinates
        : DEFAULT_SCENIC_COASTAL_ROUTE;

    // Precalcular distancias acumuladas para interpolación real por velocidad (m/s * dt)
    this.cumulativeDistances = [0];
    let total = 0;
    for (let i = 1; i < this.coordinates.length; i++) {
      const segLen = haversine(this.coordinates[i - 1], this.coordinates[i]);
      total += segLen;
      this.cumulativeDistances.push(total);
    }
    this.totalDistanceMeters = Math.max(1, total);
    this.distanceTraveledMeters = 0;
    this.lastTickTimestamp = Date.now();

    this.callback = onUpdate || null;
    this.onEndCallback = onEnd || null;
    this.currentSpeedKmH = 20; // Inicia a baja velocidad y acelera
    this.isSimulating = true;

    this.timer = setInterval(() => {
      this.tick();
    }, 350);

    return true;
  }

  private tick() {
    if (!this.isSimulating || this.coordinates.length < 2) {
      this.stopSimulation();
      if (this.onEndCallback) this.onEndCallback();
      return;
    }

    const now = Date.now();
    const dtSeconds = Math.min(1.0, Math.max(0.05, (now - this.lastTickTimestamp) / 1000));
    this.lastTickTimestamp = now;

    // Aceleración gradual hasta velocidad crucero (72 km/h)
    if (this.currentSpeedKmH < this.targetSpeedKmH) {
      this.currentSpeedKmH = Math.min(this.targetSpeedKmH, this.currentSpeedKmH + 14 * dtSeconds);
    }

    const speedMetersPerSecond = this.currentSpeedKmH / 3.6;
    this.distanceTraveledMeters += speedMetersPerSecond * dtSeconds;

    if (this.distanceTraveledMeters >= this.totalDistanceMeters) {
      const last = this.coordinates[this.coordinates.length - 1];
      const prev = this.coordinates[this.coordinates.length - 2];
      const finalBearing = calculateBearing(prev.latitude, prev.longitude, last.latitude, last.longitude);
      if (this.callback) {
        this.callback({
          latitude: last.latitude,
          longitude: last.longitude,
          speed: speedMetersPerSecond,
          heading: finalBearing,
          progressPercent: 100,
        });
      }
      const endCb = this.onEndCallback;
      this.stopSimulation();
      if (endCb) endCb();
      return;
    }

    // Encontrar segmento actual en la polilínea e interpolar exactamente entre sus dos vértices
    let segIdx = 0;
    for (let i = 0; i < this.cumulativeDistances.length - 1; i++) {
      if (
        this.distanceTraveledMeters >= this.cumulativeDistances[i] &&
        this.distanceTraveledMeters <= this.cumulativeDistances[i + 1]
      ) {
        segIdx = i;
        break;
      }
    }

    const segStartDist = this.cumulativeDistances[segIdx];
    const segEndDist = this.cumulativeDistances[segIdx + 1];
    const segLen = Math.max(0.001, segEndDist - segStartDist);
    const ratio = Math.max(0, Math.min(1, (this.distanceTraveledMeters - segStartDist) / segLen));

    const startPt = this.coordinates[segIdx];
    const endPt = this.coordinates[segIdx + 1];

    const interpLat = startPt.latitude + (endPt.latitude - startPt.latitude) * ratio;
    const interpLng = startPt.longitude + (endPt.longitude - startPt.longitude) * ratio;
    const bearing = calculateBearing(
      startPt.latitude,
      startPt.longitude,
      endPt.latitude,
      endPt.longitude
    );

    const progressPercent = Math.min(
      99,
      Math.round((this.distanceTraveledMeters / this.totalDistanceMeters) * 100)
    );

    if (this.callback) {
      this.callback({
        latitude: interpLat,
        longitude: interpLng,
        speed: speedMetersPerSecond,
        heading: bearing,
        progressPercent,
      });
    }
  }

  public stopSimulation(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isSimulating = false;
    this.callback = null;
    this.onEndCallback = null;
  }
}

export const drivingSimulationService = new DrivingSimulationService();
