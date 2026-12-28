/**
 * TurnByTurnNavigationEngine.ts - Motor de Navegación Profesional en Tiempo Real
 * CamperSites Pro - Cockpit Automotive Navigation
 * 
 * Capacidades:
 * 1. Parseo y formateo inteligente de maniobras OSRM (giros, rotondas con salidas, incorporaciones, salidas de autopista)
 * 2. Snap-to-Road (proyección geométrica en tiempo real sobre la calzada para eliminar deriva GPS)
 * 3. Cálculo de distancia precisa al próximo giro y a destino
 * 4. Avisos por voz (TTS) en cascada (1km -> 400m -> Ahora)
 * 5. Detección automática de desvío de ruta (>35m sostenidos) con orden de recálculo instantáneo
 * 6. Orientación de cámara y rumbo de cabina 3D
 */

import { AudioAlertService } from './AudioAlertService';
import { Logger } from '../utils/logger';
import { LaneInfo } from '../components/LaneGuidanceHUD';

export type HUDManeuverType =
  | 'turn-right'
  | 'turn-left'
  | 'straight'
  | 'roundabout'
  | 'merge'
  | 'u-turn'
  | 'arrive'
  | 'fork';

export interface OSRMStep {
  distance: number; // metros
  duration: number; // segundos
  name: string; // ej: "Calle Mayor", "Autovía del Norte"
  ref?: string; // ej: "A-1", "AP-7", "N-340"
  maneuver: {
    location: [number, number]; // [lng, lat]
    bearing_before: number;
    bearing_after: number;
    type: string; // 'turn', 'new name', 'depart', 'arrive', 'merge', 'on ramp', 'off ramp', 'fork', 'end of road', 'continue', 'roundabout', 'rotary'
    modifier?: string; // 'uturn', 'sharp right', 'right', 'slight right', 'straight', 'slight left', 'left', 'sharp left'
    exit?: number;
  };
  intersections?: Array<{
    location: [number, number];
    bearings: number[];
    lanes?: Array<{
      valid: boolean;
      indications: string[];
    }>;
  }>;
  geometry?: string | { coordinates: [number, number][] };
}

export interface ValhallaManeuverInput {
  type: number | string;
  instruction?: string;
  verbal_pre_transition_instruction?: string;
  street_names?: string[];
  time?: number;
  length?: number; // km
  begin_shape_index?: number;
  end_shape_index?: number;
  roundabout_exit_count?: number;
}

export interface NavigationStep {
  id: string;
  name: string;
  roadRef?: string;
  instruction: string;
  voiceInstruction: string;
  maneuverType: HUDManeuverType;
  distanceMeters: number;
  durationSeconds: number;
  location: { latitude: number; longitude: number };
  routeCoordIndex?: number;
  bearingBefore: number;
  bearingAfter: number;
  exitNumber?: number;
  lanes?: LaneInfo[];
}

export interface NavigationProgress {
  currentStepIndex: number;
  currentStep: NavigationStep | null;
  nextStep: NavigationStep | null;
  distanceToTurnMeters: number;
  instruction: string;
  roadName: string;
  maneuverType: HUDManeuverType;
  remainingDistanceKm: number;
  remainingMinutes: number;
  etaString: string;
  snappedPosition: {
    latitude: number;
    longitude: number;
    bearing: number;
    segmentIndex?: number;
  };
  activeLanes?: LaneInfo[];
  isOffRoute: boolean;
  offRouteDistanceMeters: number;
  isDestinationReached: boolean;
}

// Cálculo de distancia euclidiana esférica Haversine en metros
function haversineMeters(
  coord1: { latitude: number; longitude: number },
  coord2: { latitude: number; longitude: number }
): number {
  const R = 6371000; // Radio terrestre en metros
  const dLat = (coord2.latitude - coord1.latitude) * (Math.PI / 180);
  const dLng = (coord2.longitude - coord1.longitude) * (Math.PI / 180);
  const lat1 = coord1.latitude * (Math.PI / 180);
  const lat2 = coord2.latitude * (Math.PI / 180);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.sin(dLng / 2) * Math.sin(dLng / 2) * Math.cos(lat1) * Math.cos(lat2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Rumbo (bearing) entre dos puntos en grados (0° - 360°)
function calculateBearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLng = (lng2 - lng1) * (Math.PI / 180);
  const phi1 = lat1 * (Math.PI / 180);
  const phi2 = lat2 * (Math.PI / 180);

  const y = Math.sin(dLng) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);

  let brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

// Proyección ortogonal de punto P sobre segmento AB para Snap-to-Road
function projectPointOnSegment(
  p: { latitude: number; longitude: number },
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number }
): { point: { latitude: number; longitude: number }; distance: number; t: number } {
  // Conversión aproximada plana local en metros
  const latMid = (a.latitude + b.latitude) / 2;
  const mPerDegLat = 111132.95;
  const mPerDegLng = 111132.95 * Math.cos(latMid * (Math.PI / 180));

  const ax = a.longitude * mPerDegLng;
  const ay = a.latitude * mPerDegLat;
  const bx = b.longitude * mPerDegLng;
  const by = b.latitude * mPerDegLat;
  const px = p.longitude * mPerDegLng;
  const py = p.latitude * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    const dist = Math.hypot(px - ax, py - ay);
    return { point: a, distance: dist, t: 0 };
  }

  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t)); // Clamped al segmento

  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const dist = Math.hypot(px - projX, py - projY);

  return {
    point: {
      latitude: projY / mPerDegLat,
      longitude: projX / mPerDegLng,
    },
    distance: dist,
    t,
  };
}

export class TurnByTurnNavigationEngine {
  private routeCoordinates: Array<{ latitude: number; longitude: number }> = [];
  private cumulativeDistances: number[] = [];
  private steps: NavigationStep[] = [];
  private currentStepIndex: number = 0;
  private totalDistanceMeters: number = 0;
  private totalDurationSeconds: number = 0;
  private lastSnappedSegmentIndex: number = 0;
  private consecutiveOffRouteCount: number = 0;
  private isOffRoute: boolean = false;
  private lastOffRouteNotifyTime: number = 0;
  private onOffRouteCallback?: (lat: number, lng: number) => void;
  private announcedPhases: Set<string> = new Set(); // ej: 'step-2-400m'

  /**
   * Carga una ruta OSRM (legs[].steps) o Valhalla (maneuvers[]) con geometría y calcula distancias acumuladas
   */
  public initializeRoute(
    rawRoute: any,
    routeCoordinatesOrInitialLoc?:
      | Array<{ latitude: number; longitude: number }>
      | { latitude: number; longitude: number },
    onOffRoute?: (lat: number, lng: number) => void,
    isRecalculation: boolean = false
  ) {
    this.onOffRouteCallback = onOffRoute;
    this.consecutiveOffRouteCount = 0;
    this.isOffRoute = false;
    this.lastOffRouteNotifyTime = 0;
    this.lastSnappedSegmentIndex = 0;
    this.announcedPhases.clear();
    this.currentStepIndex = 0;

    // 1. Extraer coordenadas de la polilínea (soporta GeoJSON OSRM, Valhalla o array directo)
    if (rawRoute?.geometry?.coordinates && Array.isArray(rawRoute.geometry.coordinates)) {
      this.routeCoordinates = rawRoute.geometry.coordinates.map((c: [number, number]) => ({
        longitude: c[0],
        latitude: c[1],
      }));
    } else if (rawRoute?.coordinates && Array.isArray(rawRoute.coordinates)) {
      this.routeCoordinates = rawRoute.coordinates;
    } else if (Array.isArray(routeCoordinatesOrInitialLoc)) {
      this.routeCoordinates = routeCoordinatesOrInitialLoc;
    } else {
      this.routeCoordinates = [];
    }

    // Precalcular distancias acumuladas por vértice para consultas O(1)
    this.cumulativeDistances = [0];
    let cumMeters = 0;
    for (let i = 1; i < this.routeCoordinates.length; i++) {
      cumMeters += haversineMeters(this.routeCoordinates[i - 1], this.routeCoordinates[i]);
      this.cumulativeDistances.push(cumMeters);
    }

    // 2. Extraer y formatear pasos de navegación (OSRM o Valhalla)
    const osrmSteps: OSRMStep[] = [];
    if (Array.isArray(rawRoute?.legs)) {
      for (const leg of rawRoute.legs) {
        if (Array.isArray(leg?.steps)) {
          osrmSteps.push(...leg.steps);
        }
      }
    }

    const valhallaManeuvers: ValhallaManeuverInput[] = Array.isArray(rawRoute?.maneuvers)
      ? rawRoute.maneuvers
      : [];

    if (osrmSteps.length > 0) {
      this.steps = osrmSteps.map((step, idx) => this.parseOSRMStep(step, idx));
    } else if (valhallaManeuvers.length > 0) {
      this.steps = valhallaManeuvers.map((m, idx) => this.parseValhallaManeuver(m, idx));
    } else {
      this.steps = [];
    }

    // Calcular distancia y duración totales precisas para ambos motores
    const rawDist =
      typeof rawRoute?.distanceMeters === 'number' && rawRoute.distanceMeters > 0
        ? rawRoute.distanceMeters
        : typeof rawRoute?.distanceKm === 'number' && rawRoute.distanceKm > 0
        ? Math.round(rawRoute.distanceKm * 1000)
        : typeof rawRoute?.distance === 'number' && rawRoute.distance > 0
        ? rawRoute.distance
        : 0;
    const sumStepsDist = this.steps.reduce((acc, s) => acc + (s.distanceMeters || 0), 0);
    this.totalDistanceMeters = rawDist > 0 ? rawDist : sumStepsDist > 0 ? sumStepsDist : cumMeters;

    const rawDur =
      typeof rawRoute?.durationSeconds === 'number' && rawRoute.durationSeconds > 0
        ? rawRoute.durationSeconds
        : typeof rawRoute?.duration === 'number' && rawRoute.duration > 0
        ? rawRoute.duration
        : 0;
    const sumStepsDur = this.steps.reduce((acc, s) => acc + (s.durationSeconds || 0), 0);
    this.totalDurationSeconds =
      rawDur > 0 ? rawDur : sumStepsDur > 0 ? sumStepsDur : Math.round(this.totalDistanceMeters / 15);

    // Si no devolvieron steps detallados, creamos paso por defecto
    if (this.steps.length === 0 && this.routeCoordinates.length > 0) {
      const lastCoord = this.routeCoordinates[this.routeCoordinates.length - 1];
      this.steps = [
        {
          id: 'step-0',
          name: 'Vía asignada',
          instruction: 'Siga la ruta trazada hacia el destino',
          voiceInstruction: 'Siga la ruta trazada hacia su destino',
          maneuverType: 'straight',
          distanceMeters: this.totalDistanceMeters,
          durationSeconds: this.totalDurationSeconds,
          location: lastCoord,
          routeCoordIndex: Math.max(0, this.routeCoordinates.length - 1),
          bearingBefore: 0,
          bearingAfter: 0,
        },
      ];
    } else if (this.routeCoordinates.length > 0 && osrmSteps.length > 0) {
      // Asociar cada maniobra OSRM con su vértice exacto en la polilínea (monótonamente creciente)
      let searchStartIdx = 0;
      for (let s = 0; s < this.steps.length; s++) {
        const stepLoc = this.steps[s].location;
        let bestIdx = searchStartIdx;
        let bestDist = Infinity;
        for (let k = searchStartIdx; k < this.routeCoordinates.length; k++) {
          const d = haversineMeters(stepLoc, this.routeCoordinates[k]);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = k;
          }
          if (bestDist < 12 && d > 45) {
            break;
          }
        }
        this.steps[s].routeCoordIndex = bestIdx;
        searchStartIdx = bestIdx;
      }
    }

    // steps[0] suele ser 'depart' / kStart en el origen. La primera maniobra por delante es steps[1]
    this.currentStepIndex = this.steps.length > 1 ? 1 : 0;

    Logger.info(
      'TurnByTurnNavigationEngine',
      `Ruta inicializada: ${this.steps.length} maniobras, ${(this.totalDistanceMeters / 1000).toFixed(1)} km, ${Math.round(this.totalDurationSeconds / 60)} min`
    );

    const firstUpcoming = this.steps[this.currentStepIndex] || this.steps[0];
    if (firstUpcoming) {
      AudioAlertService.speak(
        isRecalculation
          ? `Ruta recalculada. ${firstUpcoming.voiceInstruction}`
          : `Iniciando navegación 3D. ${firstUpcoming.voiceInstruction}`,
        isRecalculation ? 'nav_recalc' : 'nav_start',
        1000,
        'nav'
      );
    }
  }

  private computeDistToStep(
    lat: number,
    lng: number,
    closestSegmentIndex: number,
    step: NavigationStep
  ): number {
    const targetIdx = step.routeCoordIndex;
    if (
      targetIdx !== undefined &&
      targetIdx > closestSegmentIndex &&
      this.routeCoordinates.length > targetIdx &&
      this.cumulativeDistances.length > targetIdx
    ) {
      const toNextVertex = haversineMeters(
        { latitude: lat, longitude: lng },
        this.routeCoordinates[closestSegmentIndex + 1]
      );
      const alongPolyline =
        this.cumulativeDistances[targetIdx] - this.cumulativeDistances[closestSegmentIndex + 1];
      return Math.max(0, toNextVertex + alongPolyline);
    }
    return haversineMeters({ latitude: lat, longitude: lng }, step.location);
  }

  /**
   * Procesa la posición GPS actual del vehículo, realiza snap-to-road con ventana deslizante,
   * calcula distancias reales por carretera al próximo giro y emite avisos por voz
   */
  public updateLocation(
    currentLat: number,
    currentLng: number,
    speed: number,
    gpsHeading?: number
  ): NavigationProgress {
    const rawPos = { latitude: currentLat, longitude: currentLng };

    // 1. Proyección ortogonal (Snap-to-road) con ventana deslizante hacia adelante
    let closestDist = Infinity;
    let closestPoint = rawPos;
    let closestSegmentBearing = gpsHeading || 0;
    let closestSegmentIndex = 0;

    const scanRange = (startIdx: number, endIdx: number) => {
      for (let i = startIdx; i <= endIdx; i++) {
        const segA = this.routeCoordinates[i];
        const segB = this.routeCoordinates[i + 1];
        const proj = projectPointOnSegment(rawPos, segA, segB);

        if (proj.distance < closestDist) {
          closestDist = proj.distance;
          closestPoint = proj.point;
          let lookAheadIdx = i + 1;
          while (
            lookAheadIdx < this.routeCoordinates.length - 1 &&
            haversineMeters(closestPoint, this.routeCoordinates[lookAheadIdx]) < 8
          ) {
            lookAheadIdx++;
          }
          closestSegmentBearing = calculateBearing(
            segA.latitude,
            segA.longitude,
            this.routeCoordinates[lookAheadIdx].latitude,
            this.routeCoordinates[lookAheadIdx].longitude
          );
          closestSegmentIndex = i;
        }
      }
    };

    if (this.routeCoordinates.length >= 2) {
      const maxSeg = this.routeCoordinates.length - 2;
      const winStart = Math.max(0, this.lastSnappedSegmentIndex - 3);
      const winEnd = Math.min(maxSeg, this.lastSnappedSegmentIndex + 60);
      scanRange(winStart, winEnd);

      // Si no encontramos segmento cercano en la ventana local (salto GPS o inicio), explorar toda la ruta
      if (closestDist > 65 && (winStart > 0 || winEnd < maxSeg)) {
        scanRange(0, maxSeg);
      }

      if (closestDist <= 65) {
        this.lastSnappedSegmentIndex = closestSegmentIndex;
      }
    }

    // 2. Detección de Desvío de Ruta (Off-Route > 45 metros sostenidos) con reintento cada 10s
    const OFF_ROUTE_THRESHOLD_METERS = 45;
    if (closestDist > OFF_ROUTE_THRESHOLD_METERS) {
      this.consecutiveOffRouteCount += 1;
      const now = Date.now();
      if (
        this.consecutiveOffRouteCount >= 3 &&
        (!this.isOffRoute || now - this.lastOffRouteNotifyTime >= 10000)
      ) {
        this.isOffRoute = true;
        this.lastOffRouteNotifyTime = now;
        Logger.warn(
          'TurnByTurnNavigationEngine',
          `Vehículo desviado de ruta (${Math.round(closestDist)}m). Recalculando...`
        );
        AudioAlertService.speak('Recalculando ruta...', 'off_route', 10000, 'nav');
        if (this.onOffRouteCallback) {
          this.onOffRouteCallback(currentLat, currentLng);
        }
      }
    } else {
      this.consecutiveOffRouteCount = 0;
      this.isOffRoute = false;
      this.lastOffRouteNotifyTime = 0;
    }

    const isSnapped = closestDist <= 45 && this.routeCoordinates.length >= 2;
    const finalLat = isSnapped ? closestPoint.latitude : currentLat;
    const finalLng = isSnapped ? closestPoint.longitude : currentLng;
    const finalHeading = isSnapped
      ? closestSegmentBearing
      : gpsHeading !== undefined && gpsHeading >= 0
      ? gpsHeading
      : closestSegmentBearing;

    // 3. Avanzar automáticamente de paso si ya superamos el vértice de la maniobra en la polilínea
    while (
      this.currentStepIndex < this.steps.length - 1 &&
      this.steps[this.currentStepIndex].routeCoordIndex !== undefined &&
      closestSegmentIndex > this.steps[this.currentStepIndex].routeCoordIndex!
    ) {
      this.currentStepIndex += 1;
    }

    let currentStep = this.steps[this.currentStepIndex] || null;

    // Calcular distancia REAL por carretera (O(1) con distancias acumuladas) hasta la maniobra activa
    let distToManeuver = 0;
    if (currentStep) {
      distToManeuver = this.computeDistToStep(finalLat, finalLng, closestSegmentIndex, currentStep);

      // Transición al siguiente paso si estamos a menos de 25m de la maniobra
      if (distToManeuver < 25 && this.currentStepIndex < this.steps.length - 1) {
        this.currentStepIndex += 1;
        currentStep = this.steps[this.currentStepIndex];
        // Recalcular INMEDIATAMENTE la distancia al NUEVO currentStep antes de anunciar por voz
        distToManeuver = this.computeDistToStep(finalLat, finalLng, closestSegmentIndex, currentStep);
        Logger.info('TurnByTurnNavigationEngine', `Maniobra completada. Siguiente: ${currentStep.instruction}`);
      }
    }

    const nextStep = this.steps[this.currentStepIndex + 1] || null;
    const activeRoadStep = this.steps[Math.max(0, this.currentStepIndex - 1)] || currentStep;

    // 4. Calcular distancia y ETA restantes usando duraciones reales de cada paso (inmune a paradas/rotondas)
    let remainingDistMeters = 0;
    if (this.routeCoordinates.length >= 2 && this.cumulativeDistances.length === this.routeCoordinates.length) {
      const nextVertexIdx = Math.min(this.routeCoordinates.length - 1, closestSegmentIndex + 1);
      const toNextVertex = haversineMeters(
        { latitude: finalLat, longitude: finalLng },
        this.routeCoordinates[nextVertexIdx]
      );
      const tailDist =
        this.cumulativeDistances[this.routeCoordinates.length - 1] -
        this.cumulativeDistances[nextVertexIdx];
      remainingDistMeters = Math.max(0, toNextVertex + tailDist);
    }

    let remainingSeconds = 0;
    if (this.steps.length === 1) {
      const ratio = this.totalDistanceMeters > 0 ? Math.min(1, remainingDistMeters / this.totalDistanceMeters) : 1;
      remainingSeconds = Math.round(this.totalDurationSeconds * ratio);
    } else if (this.steps.length > 1) {
      // Tiempo proporcional del tramo activo actual (prevStep -> currentStep)
      if (activeRoadStep && activeRoadStep.distanceMeters > 0 && activeRoadStep.durationSeconds > 0) {
        const activeRatio = Math.min(1, Math.max(0, distToManeuver / activeRoadStep.distanceMeters));
        remainingSeconds += activeRoadStep.durationSeconds * activeRatio;
      }
      // Sumar duraciones de los pasos restantes por delante
      for (let s = this.currentStepIndex; s < this.steps.length; s++) {
        remainingSeconds += this.steps[s].durationSeconds || 0;
      }
      // Fallback proporcional si las duraciones por paso vinieran a 0
      if (remainingSeconds <= 0 && this.totalDurationSeconds > 0 && this.totalDistanceMeters > 0) {
        remainingSeconds =
          this.totalDurationSeconds * Math.min(1, remainingDistMeters / this.totalDistanceMeters);
      }
    }

    if (remainingSeconds <= 0 && remainingDistMeters > 0) {
      remainingSeconds = remainingDistMeters / 15; // Fallback ~54 km/h si no hubiera metadatos de duración
    }
    remainingSeconds = Math.max(0, Math.round(remainingSeconds));

    const etaDate = new Date(Date.now() + remainingSeconds * 1000);
    const etaString = etaDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const isDestinationReached =
      this.currentStepIndex >= this.steps.length - 1 && distToManeuver < 30;

    // 5. Gestión de Locución por Voz inteligente
    if (currentStep && !this.isOffRoute && !isDestinationReached) {
      this.handleVoiceAnnouncements(currentStep, distToManeuver);
    } else if (isDestinationReached) {
      const arrivedKey = 'destination_reached';
      if (!this.announcedPhases.has(arrivedKey)) {
        this.announcedPhases.add(arrivedKey);
        AudioAlertService.speak('Ha llegado a su destino.', arrivedKey, 30000, 'nav');
      }
    }

    // 6. Determinar carriles activos si estamos a menos de 800m del giro
    let activeLanes: LaneInfo[] | undefined;
    if (currentStep && distToManeuver <= 800) {
      if (currentStep.lanes && currentStep.lanes.length > 0) {
        activeLanes = currentStep.lanes;
      } else if (
        currentStep.maneuverType === 'fork' ||
        currentStep.maneuverType === 'turn-right' ||
        currentStep.maneuverType === 'turn-left'
      ) {
        activeLanes = this.synthesizeLanes(currentStep.maneuverType);
      }
    }

    return {
      currentStepIndex: this.currentStepIndex,
      currentStep,
      nextStep,
      distanceToTurnMeters: Math.round(distToManeuver),
      instruction: currentStep ? currentStep.instruction : 'Continúe hacia el destino',
      roadName: activeRoadStep ? activeRoadStep.name || activeRoadStep.roadRef || 'Vía principal' : '',
      maneuverType: currentStep ? currentStep.maneuverType : 'straight',
      remainingDistanceKm: remainingDistMeters / 1000,
      remainingMinutes: Math.max(1, Math.round(remainingSeconds / 60)),
      etaString,
      snappedPosition: {
        latitude: finalLat,
        longitude: finalLng,
        bearing: finalHeading,
        segmentIndex: closestSegmentIndex,
      },
      activeLanes,
      isOffRoute: this.isOffRoute,
      offRouteDistanceMeters: closestDist,
      isDestinationReached,
    };
  }

  /**
   * Genera avisos de voz estructurados por umbrales <= threshold (inmune a saltos a 120 km/h)
   */
  private handleVoiceAnnouncements(step: NavigationStep, distanceMeters: number) {
    const stepPrefix = `step-${this.currentStepIndex}`;
    const key1km = `${stepPrefix}-1km`;
    const key400m = `${stepPrefix}-400m`;
    const keyNow = `${stepPrefix}-now`;

    // Nivel 3: Aviso inminente de ejecución (<= 90m)
    if (distanceMeters <= 90) {
      if (!this.announcedPhases.has(keyNow)) {
        this.announcedPhases.add(keyNow);
        this.announcedPhases.add(key400m);
        this.announcedPhases.add(key1km);
        const instantVoice = this.formatImmediateVoice(step);
        AudioAlertService.speak(instantVoice, keyNow, 6000, 'nav');
      }
      return;
    }

    // Nivel 2: Aviso intermedio de preparación (<= 420m)
    if (distanceMeters <= 420) {
      if (!this.announcedPhases.has(key400m)) {
        this.announcedPhases.add(key400m);
        this.announcedPhases.add(key1km);
        AudioAlertService.speak(`A 400 metros, ${step.voiceInstruction}`, key400m, 8000, 'nav');
      }
      return;
    }

    // Nivel 1: Aviso lejano en autovía / carretera (<= 1050m)
    if (distanceMeters <= 1050) {
      if (!this.announcedPhases.has(key1km)) {
        this.announcedPhases.add(key1km);
        AudioAlertService.speak(`En un kilómetro, ${step.voiceInstruction}`, key1km, 10000, 'nav');
      }
    }
  }

  private mapModifierToTurn(
    modifier: string | undefined,
    roadLabel: string,
    prefix: string = ''
  ): { maneuverType: HUDManeuverType; textInstruction: string; voiceInstruction: string } {
    const pfx = prefix ? `${prefix}, ` : '';
    const pfxLower = prefix ? `${prefix.toLowerCase()}, ` : '';
    if (modifier === 'uturn') {
      return {
        maneuverType: 'u-turn',
        textInstruction: `${pfx}Realice un cambio de sentido`.replace(/^r/, 'R'),
        voiceInstruction: `${pfxLower}realice un cambio de sentido cuando sea posible`,
      };
    }
    if (modifier?.includes('right')) {
      const turnVerb =
        modifier === 'slight right'
          ? 'Gire ligeramente a la derecha'
          : modifier === 'sharp right'
          ? 'Gire cerrado a la derecha'
          : 'Gire a la derecha';
      return {
        maneuverType: 'turn-right',
        textInstruction: roadLabel ? `${pfx}${turnVerb} en ${roadLabel}` : `${pfx}${turnVerb}`,
        voiceInstruction: roadLabel
          ? `${pfxLower}${turnVerb.toLowerCase()} en ${roadLabel}`
          : `${pfxLower}${turnVerb.toLowerCase()}`,
      };
    }
    if (modifier?.includes('left')) {
      const turnVerb =
        modifier === 'slight left'
          ? 'Gire ligeramente a la izquierda'
          : modifier === 'sharp left'
          ? 'Gire cerrado a la izquierda'
          : 'Gire a la izquierda';
      return {
        maneuverType: 'turn-left',
        textInstruction: roadLabel ? `${pfx}${turnVerb} en ${roadLabel}` : `${pfx}${turnVerb}`,
        voiceInstruction: roadLabel
          ? `${pfxLower}${turnVerb.toLowerCase()} en ${roadLabel}`
          : `${pfxLower}${turnVerb.toLowerCase()}`,
      };
    }
    return {
      maneuverType: 'straight',
      textInstruction: roadLabel ? `${pfx}Continúe por ${roadLabel}` : `${pfx}Continúe recto por la vía`,
      voiceInstruction: roadLabel ? `${pfxLower}continúe por ${roadLabel}` : `${pfxLower}continúe recto`,
    };
  }

  /**
   * Convierte una maniobra de Valhalla en NavigationStep
   */
  private parseValhallaManeuver(m: ValhallaManeuverInput, index: number): NavigationStep {
    const shapeIdx = Math.max(
      0,
      Math.min(this.routeCoordinates.length - 1, m.begin_shape_index ?? 0)
    );
    const coord = this.routeCoordinates[shapeIdx] || { latitude: 0, longitude: 0 };
    const nextCoord = this.routeCoordinates[Math.min(this.routeCoordinates.length - 1, shapeIdx + 1)] || coord;
    const bearingAfter =
      coord.latitude !== nextCoord.latitude || coord.longitude !== nextCoord.longitude
        ? calculateBearing(coord.latitude, coord.longitude, nextCoord.latitude, nextCoord.longitude)
        : 0;

    const rawType = typeof m.type === 'string' ? m.type.toLowerCase() : m.type;
    let maneuverType: HUDManeuverType = 'straight';

    if (rawType === 4 || rawType === 5 || rawType === 6 || rawType === 'arrive' || rawType === 'destination') {
      maneuverType = 'arrive';
    } else if (rawType === 9 || rawType === 10 || rawType === 11 || rawType === 'right' || rawType === 'slight_right' || rawType === 'sharp_right') {
      maneuverType = 'turn-right';
    } else if (rawType === 14 || rawType === 15 || rawType === 16 || rawType === 'left' || rawType === 'slight_left' || rawType === 'sharp_left') {
      maneuverType = 'turn-left';
    } else if (rawType === 12 || rawType === 13 || rawType === 'uturn' || rawType === 'u-turn') {
      maneuverType = 'u-turn';
    } else if (rawType === 26 || rawType === 27 || rawType === 'roundabout') {
      maneuverType = 'roundabout';
    } else if (rawType === 25 || rawType === 37 || rawType === 38 || rawType === 'merge') {
      maneuverType = 'merge';
    } else if (
      rawType === 18 ||
      rawType === 19 ||
      rawType === 20 ||
      rawType === 21 ||
      rawType === 23 ||
      rawType === 24 ||
      rawType === 'fork' ||
      rawType === 'ramp' ||
      rawType === 'exit'
    ) {
      maneuverType = 'fork';
    }

    const streetNames = Array.isArray(m.street_names) ? m.street_names : [];
    const name = streetNames[0] || 'Vía principal';
    const roadRef = streetNames.length > 1 ? streetNames[1] : undefined;
    const instruction = m.instruction || 'Continúe por la vía';
    const voiceInstruction = (m.verbal_pre_transition_instruction || instruction).toLowerCase();

    return {
      id: `valhalla-step-${index}`,
      name,
      roadRef,
      instruction,
      voiceInstruction,
      maneuverType,
      distanceMeters: Math.round((m.length || 0) * 1000),
      durationSeconds: m.time || 0,
      location: coord,
      routeCoordIndex: shapeIdx,
      bearingBefore: 0,
      bearingAfter,
      exitNumber: m.roundabout_exit_count,
    };
  }

  /**
   * Convierte un paso de OSRM en datos en español claros y unificados
   */
  private parseOSRMStep(step: OSRMStep, index: number): NavigationStep {
    const maneuver = step.maneuver || { type: 'continue', modifier: 'straight', location: [0, 0], bearing_before: 0, bearing_after: 0 };
    const name = step.name || '';
    const ref = step.ref || '';
    const exitNum = maneuver.exit;

    let maneuverType: HUDManeuverType = 'straight';
    let textInstruction = 'Continúe recto';
    let voiceInstruction = 'continúe recto';

    const roadLabel = ref ? `${ref}${name ? ` - ${name}` : ''}` : name;

    switch (maneuver.type) {
      case 'turn':
      case 'end of road':
      case 'continue':
      case 'new name': {
        const mapped = this.mapModifierToTurn(maneuver.modifier, roadLabel);
        maneuverType = mapped.maneuverType;
        textInstruction = mapped.textInstruction;
        voiceInstruction = mapped.voiceInstruction;
        break;
      }

      case 'roundabout turn': {
        if (exitNum) {
          maneuverType = 'roundabout';
          const exitText = `la ${exitNum}ª salida`;
          textInstruction = roadLabel
            ? `En la rotonda, tome ${exitText} hacia ${roadLabel}`
            : `En la rotonda, tome ${exitText}`;
          voiceInstruction = textInstruction.toLowerCase();
        } else {
          const mapped = this.mapModifierToTurn(maneuver.modifier, roadLabel, 'En la rotonda');
          maneuverType = mapped.maneuverType === 'straight' ? 'roundabout' : mapped.maneuverType;
          textInstruction = mapped.textInstruction;
          voiceInstruction = mapped.voiceInstruction;
        }
        break;
      }

      case 'roundabout':
      case 'rotary': {
        maneuverType = 'roundabout';
        const exitText = exitNum ? `la ${exitNum}ª salida` : 'la salida indicada';
        textInstruction = roadLabel ? `En la rotonda, tome ${exitText} hacia ${roadLabel}` : `En la rotonda, tome ${exitText}`;
        voiceInstruction = roadLabel ? `en la rotonda, tome ${exitText} hacia ${roadLabel}` : `en la rotonda, tome ${exitText}`;
        break;
      }

      case 'off ramp':
        maneuverType = 'fork';
        textInstruction = roadLabel ? `Tome la salida hacia ${roadLabel}` : 'Tome la salida';
        voiceInstruction = roadLabel ? `tome la salida hacia ${roadLabel}` : 'tome la salida a la derecha';
        break;

      case 'on ramp':
      case 'merge':
        maneuverType = 'merge';
        textInstruction = roadLabel ? `Incorpórese a ${roadLabel}` : 'Incorpórese a la vía principal';
        voiceInstruction = roadLabel ? `incorpórese a ${roadLabel}` : 'incorpórese a la vía principal';
        break;

      case 'fork': {
        maneuverType = 'fork';
        const forkSide = maneuver.modifier?.includes('left') ? 'la izquierda' : 'la derecha';
        textInstruction = roadLabel ? `Manténgase a ${forkSide} hacia ${roadLabel}` : `Manténgase a ${forkSide}`;
        voiceInstruction = textInstruction.toLowerCase();
        break;
      }

      case 'arrive':
        maneuverType = 'arrive';
        textInstruction = 'Ha llegado a su destino';
        voiceInstruction = 'ha llegado a su destino';
        break;

      default:
        maneuverType = 'straight';
        textInstruction = roadLabel ? `Continúe por ${roadLabel}` : 'Continúe recto por la vía';
        voiceInstruction = roadLabel ? `continúe por ${roadLabel}` : 'continúe recto';
        break;
    }

    // Extraer configuración de carriles si OSRM los proporciona
    let stepLanes: LaneInfo[] | undefined;
    if (step.intersections && step.intersections[0] && step.intersections[0].lanes) {
      stepLanes = step.intersections[0].lanes.map(l => ({
        valid: l.valid,
        indications: l.indications || ['straight'],
      }));
    }

    return {
      id: `step-${index}`,
      name: name || ref || 'Vía principal',
      roadRef: ref,
      instruction: textInstruction,
      voiceInstruction,
      maneuverType,
      distanceMeters: step.distance || 0,
      durationSeconds: step.duration || 0,
      location: {
        latitude: maneuver.location[1],
        longitude: maneuver.location[0],
      },
      bearingBefore: maneuver.bearing_before || 0,
      bearingAfter: maneuver.bearing_after || 0,
      exitNumber: exitNum,
      lanes: stepLanes,
    };
  }

  /**
   * Genera configuración de carriles realista para autovías y bifurcaciones
   */
  private synthesizeLanes(maneuver: HUDManeuverType): LaneInfo[] {
    switch (maneuver) {
      case 'fork':
      case 'turn-right':
        return [
          { valid: false, indications: ['straight'] },
          { valid: false, indications: ['straight'] },
          { valid: true, indications: ['slight right'] },
          { valid: true, indications: ['right'] },
        ];
      case 'turn-left':
        return [
          { valid: true, indications: ['left'] },
          { valid: true, indications: ['slight left'] },
          { valid: false, indications: ['straight'] },
          { valid: false, indications: ['straight'] },
        ];
      default:
        return [
          { valid: true, indications: ['straight'] },
          { valid: true, indications: ['straight'] },
        ];
    }
  }

  private formatImmediateVoice(step: NavigationStep): string {
    switch (step.maneuverType) {
      case 'turn-right':
        return 'Ahora, gire a la derecha';
      case 'turn-left':
        return 'Ahora, gire a la izquierda';
      case 'roundabout':
        return `Entre en la rotonda y tome la ${step.exitNumber || 1}ª salida`;
      case 'fork':
        return 'Tome la salida ahora';
      case 'merge':
        return 'Incorpórese con precaución';
      case 'u-turn':
        return 'Cambio de sentido ahora';
      case 'arrive':
        return 'Ha llegado al destino';
      default:
        return 'Continúe recto';
    }
  }
}

export const navigationEngine = new TurnByTurnNavigationEngine();
