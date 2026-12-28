import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Text,
  Alert,
  ActivityIndicator,
  Platform,
  ScrollView,
  Vibration,
  Share,
  Linking,
  Animated,
  PanResponder,
  Dimensions,
} from 'react-native';
import MapLibreGL from '@maplibre/maplibre-react-native';
import Geolocation from 'react-native-geolocation-service';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { request, PERMISSIONS, RESULTS } from 'react-native-permissions';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BackgroundTimer from 'react-native-background-timer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import haversine from 'haversine-distance';
import { supabase } from '../lib/supabase';
import { Logger } from '../utils/logger';
import ReportAlertButton from '../components/ReportAlertButton';
import { LocationReviewsModal } from '../components/LocationReviewsModal';
import { RouteModeSelector } from '../components/RouteModeSelector';
import { SpeedGaugesHUD } from '../components/SpeedGaugesHUD';
import { MapControlDock } from '../components/MapControlDock';
import { VehicleMapCursor } from '../components/VehicleMapCursor';
import { VehicleCursorSelectorModal } from '../components/VehicleCursorSelectorModal';
import { CockpitSearchBar, QUICK_FILTERS, QuickFilter } from '../components/CockpitSearchBar';
import { CockpitLocationDetailSheet } from '../components/CockpitLocationDetailSheet';
import { MarkedPointDetailSheet, MarkedPointItem } from '../components/MarkedPointDetailSheet';
import { CockpitTurnByTurnHUD } from '../components/CockpitTurnByTurnHUD';
import { LaneGuidanceHUD } from '../components/LaneGuidanceHUD';
import { CockpitSectionRadarHUD } from '../components/CockpitSectionRadarHUD';
import { CockpitHazardVerificationHUD } from '../components/CockpitHazardVerificationHUD';
import { FuelPriceComparatorModal } from '../components/FuelPriceComparatorModal';
import { CamperLevelerModal } from '../components/CamperLevelerModal';
import { OvernightSleepModeModal } from '../components/OvernightSleepModeModal';
import { VehicleTelemetryModal } from '../components/VehicleTelemetryModal';
import { CamperTravelPlannerModal } from '../components/CamperTravelPlannerModal';
import { CamperVehicleDimensionsModal } from '../components/CamperVehicleDimensionsModal';
import { PreDepartureChecklistModal, SKIP_CHECKLIST_STORAGE_KEY } from '../components/PreDepartureChecklistModal';
import { CockpitQuickWaypointModal } from '../components/CockpitQuickWaypointModal';
import { OfflineTripPackService } from '../services/OfflineTripPackService';
import { TripCostCalculatorService, TripCostEstimate } from '../services/TripCostCalculatorService';
import { CamperValhallaRoutingService } from '../services/CamperValhallaRoutingService';
import { FuelStationItem } from '../services/FuelPriceService';
import {
  CommunityAlert,
  ALERT_CONFIG as COMMUNITY_ALERT_CONFIG,
  getNearbyAlerts,
  voteAlert,
} from '../lib/communityAlerts';
import {
  AdvancedSpotFilterModal,
  SpotFilterCriteria,
  DEFAULT_FILTER_CRITERIA,
} from '../components/AdvancedSpotFilterModal';
import { AudioAlertService } from '../services/AudioAlertService';
import { CockpitNightModeService, NightModeState } from '../services/CockpitNightModeService';
import {
  sectionRadarTracker,
  SectionRadarStatus,
} from '../services/SectionRadarTracker';
import { offlineSpotVault } from '../services/OfflineSpotVaultService';
import { ClearanceHazardService } from '../services/ClearanceHazardService';
import { drivingSimulationService } from '../services/DrivingSimulationService';
import { routeHistoryService } from '../services/RouteHistoryService';
import {
  navigationEngine,
  NavigationProgress,
} from '../services/TurnByTurnNavigationEngine';
import {
  AudioAlertMode,
  ClearanceHazard,
  DrivingPreferences,
  MapStyleType,
  TachographStatus,
  VehicleCursorType,
  VehicleProfileMode,
} from '../types/assistant';
import { VehicleRoutingService } from '../services/VehicleRoutingService';
import { OverpassPoiService } from '../services/OverpassPoiService';
import {
  VehiclePersistenceService,
  parseDecimalDimension,
} from '../services/VehiclePersistenceService';

// Inicializar MapLibre (sin token - usa raster gratuito)
MapLibreGL.setAccessToken(null);

// Función de Auto-Zoom Adaptativo por Velocidad y Asistencia en Cruces/Visibilidad
export function calculateSpeedAdaptiveCamera(
  speedKmH: number,
  distanceToManeuverMeters?: number
): { zoom: number; pitch: number } {
  // 1. Asistencia en Maniobras / Cruces / Rotondas (< 180 metros de distancia)
  // Permite al conductor identificar el carril y salida exactos con máxima claridad en niebla, noche o rutas desconocidas
  if (
    distanceToManeuverMeters !== undefined &&
    distanceToManeuverMeters > 0 &&
    distanceToManeuverMeters < 180
  ) {
    const proximityRatio = Math.max(0, distanceToManeuverMeters / 180);
    const junctionZoom = 18.3 - proximityRatio * 0.5; // Zoom 18.3 a 17.8 cerca del cruce
    const junctionPitch = 50 + proximityRatio * 10;   // Inclinación 50° para vista cenital-perspectiva del cruce
    return { zoom: Math.min(18.6, junctionZoom), pitch: junctionPitch };
  }

  // 2. Escala Adaptativa según Velocidad del Vehículo (km/h)
  if (speedKmH <= 25) {
    // Maniobras a paso de peatón / calles estrechas de pueblos / entrada a campings
    return { zoom: 18.2, pitch: 58 };
  } else if (speedKmH <= 50) {
    // Ciudad / travesías urbanas (25 a 50 km/h) -> zoom suave de 18.2 a 17.2
    const t = (speedKmH - 25) / 25;
    return { zoom: 18.2 - t * 1.0, pitch: 58 };
  } else if (speedKmH <= 80) {
    // Carreteras convencionales / secundarias (50 a 80 km/h) -> zoom de 17.2 a 16.2
    const t = (speedKmH - 50) / 30;
    return { zoom: 17.2 - t * 1.0, pitch: 60 };
  } else if (speedKmH <= 110) {
    // Autovías / vías rápidas (80 a 110 km/h) -> visión expandida de 16.2 a 15.2
    const t = (speedKmH - 80) / 30;
    return { zoom: 16.2 - t * 1.0, pitch: 62 };
  } else {
    // Alta velocidad autopista (> 110 km/h) -> zoom 14.8 para anticipar salidas y radares a gran distancia
    return { zoom: 14.8, pitch: 64 };
  }
}

// Proyecta el foco de la cámara unos metros por delante del vehículo en modo Cabina 3D
// para que la furgoneta se ubique en el tercio inferior de la pantalla y el conductor vea toda la calzada por delante
export function projectLookAhead(
  lat: number,
  lng: number,
  bearingDeg: number,
  metersAhead: number = 85
): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (metersAhead * Math.cos(rad)) / 111132.95;
  const dLng =
    (metersAhead * Math.sin(rad)) /
    (111132.95 * Math.cos((lat * Math.PI) / 180));
  return [lng + dLng, lat + dLat];
}

// Calcula el rumbo exacto (0-360°) entre dos posiciones GPS reales consecutivas
function computeGpsBearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// 5 Estilos de Mapa Conmutables de Alta Definición y Relieve 3D (100% Libres de API Keys y sin marcas de agua)
const CARTO_GLYPHS_URL = 'https://tiles.basemaps.cartocdn.com/v/20261118-01/fonts/{fontstack}/{range}.pbf';

const MAP_STYLES: Record<MapStyleType, any> = {
  day: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  satellite: Object.freeze({
    version: 8 as const,
    glyphs: CARTO_GLYPHS_URL,
    sources: {
      satellite: {
        type: 'raster' as const,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© Esri World Imagery',
        maxzoom: 19,
      },
    },
    layers: [
      { id: 'satellite-pure-layer', type: 'raster' as const, source: 'satellite', minzoom: 0, maxzoom: 19 },
    ],
  }),
  hybrid: Object.freeze({
    version: 8 as const,
    glyphs: CARTO_GLYPHS_URL,
    sources: {
      satellite: {
        type: 'raster' as const,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© Esri Satellite',
        maxzoom: 19,
      },
      roads: {
        type: 'raster' as const,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© Esri Roads',
        maxzoom: 19,
      },
      labels: {
        type: 'raster' as const,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© Esri Labels',
        maxzoom: 19,
      },
    },
    layers: [
      { id: 'satellite-layer', type: 'raster' as const, source: 'satellite', minzoom: 0, maxzoom: 19 },
      { id: 'roads-layer', type: 'raster' as const, source: 'roads', minzoom: 0, maxzoom: 19 },
      { id: 'labels-layer', type: 'raster' as const, source: 'labels', minzoom: 0, maxzoom: 19 },
    ],
  }),
  topo: Object.freeze({
    version: 8 as const,
    glyphs: CARTO_GLYPHS_URL,
    sources: {
      topo: {
        type: 'raster' as const,
        tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenTopoMap',
        maxzoom: 17,
      },
    },
    layers: [
      { id: 'topo-layer', type: 'raster' as const, source: 'topo', minzoom: 0, maxzoom: 17 },
    ],
  }),
};

// Centro de España (fallback)
const DEFAULT_CENTER: [number, number] = [-3.5, 40.0]; // [lng, lat]
const DEFAULT_ZOOM = 5;

const LAST_LOCATION_KEY = '@camper_last_known_location';
const PREFERENCES_STORAGE_KEY = '@camper_driving_preferences';
const VEHICLE_STORAGE_KEY = '@camper_vehicle_config';

const DEFAULT_DRIVING_PREFS: DrivingPreferences = {
  radarAlertDistance: 1000,
  controlAlertDistance: 5000,
  clearanceAlertDistance: 1000,
  audioMode: 'multimedia',
  hapticFeedback: true,
  tachographWarningsEnabled: false,
};

// Base de datos de puentes bajos, túneles y barreras de altura en España
const KNOWN_CLEARANCE_HAZARDS: ClearanceHazard[] = ClearanceHazardService.getAllHazards();

const GPS_UPDATE_INTERVAL = 1000;
const CHECK_INTERVAL = 2000;

export interface Location {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  category: string;
  description?: string;
  address?: string;
}

interface Radar {
  id: string;
  latitude: number;
  longitude: number;
  type: 'RADAR' | 'CONTROL';
  speedLimit: number;
  verified: boolean;
  lastVerified?: string;
  description?: string;
  radarType?: string;
  roadName?: string;
}

interface Route {
  id?: string;
  name?: string;
  subtitle?: string;
  badge?: string;
  coordinates: Array<{latitude: number; longitude: number}>;
  distance: number;
  duration: number;
  incidents: string[];
  clearanceHazard?: { hazard: ClearanceHazard; distanceMeters: number };
  type: 'fastest' | 'alternative';
  rawRoute?: any;
}

export type DestinationSheetMode = 'minimized' | 'standard' | 'full';

// Memoizar configuración de marcadores - evita recreación en cada render
const MARKER_CONFIG_CACHE: Record<string, { icon: string; color: string }> = {};
const getMarkerConfig = (category: string): { icon: string; color: string } => {
  if (MARKER_CONFIG_CACHE[category]) {
    return MARKER_CONFIG_CACHE[category];
  }
  
  let config: { icon: string; color: string };
  switch (category) {
    case 'CAMPING': config = { icon: 'tent', color: '#2D5016' }; break;
    case 'PARKING_PERMITIDO': config = { icon: 'parking', color: '#1976D2' }; break;
    case 'AREA_DESCANSO': config = { icon: 'table-picnic', color: '#E67E22' }; break;
    case 'AREA_SERVICIOS': config = { icon: 'water-pump', color: '#8E44AD' }; break;
    case 'FUENTE_AGUA': config = { icon: 'water', color: '#06B6D4' }; break;
    case 'LLENADO_AGUA': config = { icon: 'water-pump', color: '#06B6D4' }; break;
    case 'VACIADO_AGUAS': config = { icon: 'arrow-down-bold-circle-outline', color: '#8B5CF6' }; break;
    case 'MIRADOR': config = { icon: 'binoculars', color: '#27AE60' }; break;
    case 'PLAYA': config = { icon: 'beach', color: '#3498DB' }; break;
    case 'MONTANA': config = { icon: 'image-filter-hdr', color: '#795548' }; break;
    case 'LAGO': config = { icon: 'waves', color: '#0097A7' }; break;
    case 'CASCADA': config = { icon: 'waterfall', color: '#00BCD4' }; break;
    case 'LAVADERO_COCHES': config = { icon: 'car-wash', color: '#607D8B' }; break;
    case 'GASOLINERA':
    case 'GASOLINERA_GLP': config = { icon: 'gas-station', color: '#F44336' }; break;
    case 'LAVANDERIA': config = { icon: 'tshirt-crew', color: '#9C27B0' }; break;
    case 'SUPERMERCADO': config = { icon: 'cart', color: '#4CAF50' }; break;
    case 'RESTAURANTE': config = { icon: 'silverware-fork-knife', color: '#FF9800' }; break;
    case 'BAR':
    case 'BAR_CAFETERIA': config = { icon: 'glass-cocktail', color: '#D97706' }; break;
    case 'HOTEL': config = { icon: 'bed', color: '#6366F1' }; break;
    case 'FARMACIA': config = { icon: 'medical-bag', color: '#F44336' }; break;
    default: config = { icon: 'map-marker', color: '#2E7D32' };
  }
  
  MARKER_CONFIG_CACHE[category] = config;
  return config;
};

const getDestinationCategoryIcon = (category?: string): string => {
  const cat = (category || '').toUpperCase();
  if (cat === 'CAMPING' || cat.includes('CAMP')) return 'tent';
  if (cat === 'AREA_SERVICIOS' || cat === 'AREA_DESCANSO' || cat === 'AREA_AUTOCARAVANAS') return 'caravan';
  if (cat === 'PARKING_PERMITIDO' || cat === 'PARKING_DIA' || cat === 'PERNOCTA_LIBRE') return 'parking';
  if (cat === 'GASOLINERA_GLP' || cat === 'GASOLINERA') return 'gas-station';
  if (cat === 'RESTAURANTE' || cat.includes('BAR')) return 'silverware-fork-knife';
  if (cat === 'SUPERMERCADO') return 'cart';
  return 'map-marker-radius';
};

export interface ActiveDestination {
  latitude: number;
  longitude: number;
  name: string;
  category?: string;
  location?: Location;
}

export interface RouteWaypoint {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  category?: string;
}

const MapScreen = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [currentLocation, setCurrentLocation] = useState<{
    latitude: number;
    longitude: number;
    speed: number;
    heading?: number;
  } | null>(null);

  // Centro anclado para cálculo de marcadores de mapa (Throttled a 200m de desplazamiento)
  const [markerAnchorLocation, setMarkerAnchorLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const lastMarkerCalculationPos = useRef<{ latitude: number; longitude: number } | null>(null);

  const [locations, setLocations] = useState<Location[]>([]);
  const [radars, setRadars] = useState<Radar[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<Location | null>(null);
  const [isNavigating, setIsNavigating] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<Route | null>(null);
  const [loading, setLoading] = useState(true);

  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [cameraCenter, setCameraCenter] = useState<[number, number]>(DEFAULT_CENTER);
  const [cameraZoom, setCameraZoom] = useState(DEFAULT_ZOOM);

  const [alertedRadars, setAlertedRadars] = useState<Set<string>>(new Set());
  const [showFullDetailSheet, setShowFullDetailSheet] = useState(false);
  const [showRadarVerification, setShowRadarVerification] = useState(false);
  const [radarToVerify, setRadarToVerify] = useState<Radar | null>(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  // Estados del Asistente Inteligente (Pilar 1, 2, 3, 4, 5)
  const [currentMapStyle, setCurrentMapStyle] = useState<MapStyleType>('day');
  const [profileMode, setProfileMode] = useState<VehicleProfileMode>('camper');
  const [drivingPrefs, setDrivingPrefs] = useState<DrivingPreferences>(DEFAULT_DRIVING_PREFS);
  const [vehicleHeight, setVehicleHeight] = useState<number>(2.80);
  const [tachographStatus, setTachographStatus] = useState<TachographStatus | null>(null);
  const [activeClearanceHazard, setActiveClearanceHazard] = useState<{ hazard: ClearanceHazard; distanceMeters: number } | null>(null);
  const [navStartTime, setNavStartTime] = useState<number>(0);
  const [reviewsModalVisible, setReviewsModalVisible] = useState(false);
  const [reviewsLocation, setReviewsLocation] = useState<Location | null>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [currentSpeedLimit, setCurrentSpeedLimit] = useState<number | null>(null);
  const [waypoints, setWaypoints] = useState<RouteWaypoint[]>([]);
  const [routeErrorBanner, setRouteErrorBanner] = useState<string | null>(null);
  const [controlBanner, setControlBanner] = useState<{
    id: string;
    title: string;
    subtitle: string;
    altRoute?: Route | null;
  } | null>(null);
  const [radarBanner, setRadarBanner] = useState<{
    radar: Radar;
    feedback?: string;
  } | null>(null);
  const [arrivedDestination, setArrivedDestination] = useState<{
    name: string;
    location?: Location | null;
  } | null>(null);
  const [isRouteOverview, setIsRouteOverview] = useState<boolean>(false);
  const [selectedCursor, setSelectedCursor] = useState<VehicleCursorType>('camper_arca');
  const [showCursorModal, setShowCursorModal] = useState(false);
  const [activeFilterId, setActiveFilterId] = useState<string>('clean');
  const [onDemandServicePois, setOnDemandServicePois] = useState<Location[]>([]);
  const [isLoadingFilterPois, setIsLoadingFilterPois] = useState<boolean>(false);
  const [navProgress, setNavProgress] = useState<NavigationProgress | null>(null);
  const [camera3DMode, setCamera3DMode] = useState<boolean>(false);
  const [sectionRadarStatus, setSectionRadarStatus] = useState<SectionRadarStatus | null>(null);
  const [showAdvancedFilterModal, setShowAdvancedFilterModal] = useState<boolean>(false);
  const [advancedFilterCriteria, setAdvancedFilterCriteria] = useState<SpotFilterCriteria>(DEFAULT_FILTER_CRITERIA);
  const [nightModeState, setNightModeState] = useState<NightModeState>(CockpitNightModeService.getState());
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isSimulationActive, setIsSimulationActive] = useState<boolean>(false);
  const [isAwayFromUser, setIsAwayFromUser] = useState(false);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [isCruisingActive, setIsCruisingActive] = useState<boolean>(false);
  const [communityAlerts, setCommunityAlerts] = useState<CommunityAlert[]>([]);
  const [activeVerificationAlert, setActiveVerificationAlert] = useState<{
    alert: CommunityAlert;
    distanceMeters: number;
  } | null>(null);
  const lastVerificationAlertId = useRef<string | null>(null);
  const cruisingInactiveCount = useRef<number>(0);
  const [showFuelModal, setShowFuelModal] = useState<boolean>(false);
  const [showLevelerModal, setShowLevelerModal] = useState<boolean>(false);
  const [showSleepModal, setShowSleepModal] = useState<boolean>(false);
  const [showTelemetryModal, setShowTelemetryModal] = useState<boolean>(false);
  const [showTravelPlannerModal, setShowTravelPlannerModal] = useState<boolean>(false);
  const [showDimensionsModal, setShowDimensionsModal] = useState<boolean>(false);
  const [markedPoint, setMarkedPoint] = useState<MarkedPointItem | null>(null);
  const [isMarkedPointFavorite, setIsMarkedPointFavorite] = useState(false);
  const [savedCustomPoints, setSavedCustomPoints] = useState<MarkedPointItem[]>([]);
  const [showPreDepartureChecklist, setShowPreDepartureChecklist] = useState<boolean>(false);
  const [showQuickWaypointModal, setShowQuickWaypointModal] = useState<boolean>(false);
  const [pendingNavigationRoute, setPendingNavigationRoute] = useState<Route | null>(null);
  const [tripCostEstimate, setTripCostEstimate] = useState<TripCostEstimate | null>(null);
  const [isSavingOfflinePack, setIsSavingOfflinePack] = useState<boolean>(false);
  const [isTripSavedOffline, setIsTripSavedOffline] = useState<boolean>(false);
  const [destinationSheetMode, setDestinationSheetMode] = useState<DestinationSheetMode>('standard');
  const destinationSheetModeRef = useRef<DestinationSheetMode>('standard');
  destinationSheetModeRef.current = destinationSheetMode;
  const isDestinationCardMinimized = destinationSheetMode === 'minimized';
  const cardDragY = useRef(new Animated.Value(0)).current;
  const minimizedOffsetY = useRef(0);
  const setIsDestinationCardMinimized = useCallback(
    (minimized: boolean) => {
      if (minimized) {
        minimizedOffsetY.current = 0;
        cardDragY.setValue(0);
        setDestinationSheetMode('minimized');
      } else {
        minimizedOffsetY.current = 0;
        Animated.spring(cardDragY, {
          toValue: 0,
          useNativeDriver: true,
          tension: 70,
          friction: 11,
        }).start();
        setDestinationSheetMode('standard');
      }
    },
    [cardDragY]
  );

  useEffect(() => {
    minimizedOffsetY.current = 0;
    cardDragY.setValue(0);
  }, [selectedLocation?.id, cardDragY]);

  const destinationCardPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_evt, gesture) => Math.abs(gesture.dy) > 4,
        onPanResponderMove: (_evt, gesture) => {
          const maxLift = Math.round(Dimensions.get('window').height * 0.56);
          if (destinationSheetModeRef.current === 'minimized') {
            const clamped = Math.max(-maxLift, Math.min(20, minimizedOffsetY.current + gesture.dy));
            cardDragY.setValue(clamped);
          } else {
            const clamped = Math.max(-90, Math.min(220, gesture.dy));
            cardDragY.setValue(clamped);
          }
        },
        onPanResponderRelease: (_evt, gesture) => {
          const maxLift = Math.round(Dimensions.get('window').height * 0.56);
          if (destinationSheetModeRef.current === 'minimized') {
            if (gesture.vy < -0.95 && minimizedOffsetY.current > -30) {
              minimizedOffsetY.current = 0;
              setDestinationSheetMode('standard');
              Animated.spring(cardDragY, {
                toValue: 0,
                useNativeDriver: true,
                tension: 70,
                friction: 11,
              }).start();
            } else {
              const clamped = Math.max(-maxLift, Math.min(0, minimizedOffsetY.current + gesture.dy));
              minimizedOffsetY.current = clamped;
              Animated.spring(cardDragY, {
                toValue: clamped,
                useNativeDriver: true,
                tension: 80,
                friction: 12,
              }).start();
            }
          } else if (gesture.dy > 45 || gesture.vy > 0.6) {
            minimizedOffsetY.current = 0;
            cardDragY.setValue(0);
            setDestinationSheetMode('minimized');
          } else if (gesture.dy < -65 || gesture.vy < -0.75) {
            Animated.spring(cardDragY, {
              toValue: 0,
              useNativeDriver: true,
            }).start();
            setShowFullDetailSheet(true);
          } else {
            Animated.spring(cardDragY, {
              toValue: 0,
              useNativeDriver: true,
              tension: 75,
              friction: 11,
            }).start();
          }
        },
      }),
    [cardDragY]
  );
  const currentMapCenterRef = useRef<[number, number]>(DEFAULT_CENTER);
  const lastStableHeading = useRef<number>(0);

  const handleShareLocation = useCallback(async (loc: Location) => {
    const lat = loc.latitude;
    const lng = loc.longitude;
    const name = loc.name || 'Punto de Destino';
    const googleUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    const wazeUrl = `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;

    Alert.alert(
      'Compartir o Abrir con otra App',
      `📍 ${name}\nCoordenadas: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      [
        {
          text: 'Google Maps',
          onPress: () => Linking.openURL(googleUrl).catch(() => {}),
        },
        {
          text: 'Waze',
          onPress: () => Linking.openURL(wazeUrl).catch(() => Linking.openURL(googleUrl)),
        },
        {
          text: 'Compartir Enlace',
          onPress: () => {
            Share.share({
              title: `${name} - CamperSites Pro`,
              message: `📍 ${name}\nCoordenadas: ${lat.toFixed(5)}, ${lng.toFixed(5)}\nVer en Google Maps: ${googleUrl}\n\nEnviado desde CamperSites Pro`,
            }).catch(() => {});
          },
        },
        { text: 'Cancelar', style: 'cancel' },
      ]
    );
  }, []);

  const loadSavedCustomPoints = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem('@campersites_custom_locations');
      if (raw) {
        setSavedCustomPoints(JSON.parse(raw));
      }
    } catch {}
  }, []);

  // Comprobación de estado offline al seleccionar destino
  useEffect(() => {
    if (selectedLocation) {
      OfflineTripPackService.isTripSavedOffline(selectedLocation.id).then((saved) => {
        setIsTripSavedOffline(saved);
      });
    } else {
      setIsTripSavedOffline(false);
      setTripCostEstimate(null);
    }
  }, [selectedLocation]);

  // Cálculo dinámico de presupuesto de viaje (Diésel/GLP + Pernocta + Descuento Waylet)
  useEffect(() => {
    const route = selectedRoute || (routes.length > 0 ? routes[0] : null);
    if (route && selectedLocation) {
      TripCostCalculatorService.calculateEstimate({
        distanceMeters: route.distance,
        durationSeconds: route.duration,
      }).then((est) => {
        setTripCostEstimate(est);
      });
    } else {
      setTripCostEstimate(null);
    }
  }, [selectedRoute, routes, selectedLocation]);

  const handleToggleFullScreen = useCallback(() => {
    setIsFullScreen(prev => {
      const next = !prev;
      AudioAlertService.speak(
        next ? 'Mapa maximizado a pantalla completa.' : 'Mapa minimizado.'
      );
      return next;
    });
  }, []);

  const handleZoomIn = useCallback(async () => {
    try {
      const zoomFromMap = await mapRef.current?.getZoom?.();
      const baseZoom =
        typeof zoomFromMap === 'number' && !isNaN(zoomFromMap)
          ? zoomFromMap
          : cameraZoomRef.current;
      const nextZoom = Math.min(19, baseZoom + 1);
      setCameraZoom(nextZoom);
      cameraZoomRef.current = nextZoom;
      cameraRef.current?.setCamera({
        centerCoordinate: currentMapCenterRef.current,
        zoomLevel: nextZoom,
        animationDuration: 250,
      });
    } catch {}
  }, []);

  const handleZoomOut = useCallback(async () => {
    try {
      const zoomFromMap = await mapRef.current?.getZoom?.();
      const baseZoom =
        typeof zoomFromMap === 'number' && !isNaN(zoomFromMap)
          ? zoomFromMap
          : cameraZoomRef.current;
      const nextZoom = Math.max(3, baseZoom - 1);
      setCameraZoom(nextZoom);
      cameraZoomRef.current = nextZoom;
      cameraRef.current?.setCamera({
        centerCoordinate: currentMapCenterRef.current,
        zoomLevel: nextZoom,
        animationDuration: 250,
      });
    } catch {}
  }, []);

  const handleRecenter = useCallback(() => {
    const loc = currentLocationRef.current;
    const navActive = isNavigatingRef.current;
    if (loc) {
      const activeBearing = navActive
        ? (navProgressRef.current?.snappedPosition?.bearing ?? loc.heading ?? 0)
        : (loc.heading || 0);
      const speedKmH = (loc.speed || 0) * 3.6;
      const adaptiveCam = calculateSpeedAdaptiveCamera(speedKmH, navProgressRef.current?.distanceToTurnMeters);
      const lookAheadCenter = projectLookAhead(
        loc.latitude,
        loc.longitude,
        activeBearing,
        85
      );
      currentMapCenterRef.current = lookAheadCenter;

      setIsAwayFromUser(false);
      isAwayFromUserRef.current = false;
      setIsRouteOverview(false);
      setCamera3DMode(true);
      camera3DModeRef.current = true;

      cameraRef.current?.setCamera({
        centerCoordinate: lookAheadCenter,
        zoomLevel: adaptiveCam.zoom,
        pitch: 60,
        heading: activeBearing,
        animationDuration: 700,
      });
      AudioAlertService.speak('Modo conducción 3D activo');
    } else {
      cameraRef.current?.setCamera({
        centerCoordinate: DEFAULT_CENTER,
        zoomLevel: DEFAULT_ZOOM,
        pitch: 0,
        heading: 0,
        animationDuration: 800,
      });
      setIsAwayFromUser(false);
      isAwayFromUserRef.current = false;
      setIsRouteOverview(false);
    }
  }, []);

  const handleToggleRouteOverview = useCallback(() => {
    const activeRt = selectedRouteRef.current;
    if (!activeRt || !activeRt.coordinates || activeRt.coordinates.length < 2) {
      handleRecenter();
      return;
    }

    if (isRouteOverview) {
      handleRecenter();
      return;
    }

    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    activeRt.coordinates.forEach((c) => {
      if (c.latitude < minLat) minLat = c.latitude;
      if (c.latitude > maxLat) maxLat = c.latitude;
      if (c.longitude < minLng) minLng = c.longitude;
      if (c.longitude > maxLng) maxLng = c.longitude;
    });

    setIsRouteOverview(true);
    setIsAwayFromUser(true);
    isAwayFromUserRef.current = true;
    setCamera3DMode(false);
    camera3DModeRef.current = false;

    cameraRef.current?.setCamera({
      pitch: 0,
      heading: 0,
      animationDuration: 300,
    });
    cameraRef.current?.fitBounds(
      [maxLng, maxLat],
      [minLng, minLat],
      [150, 48, 170, 48],
      700
    );
  }, [isRouteOverview, handleRecenter]);

  const currentLocationRef = useRef(currentLocation);
  const radarsRef = useRef(radars);
  const selectedRouteRef = useRef(selectedRoute);
  const selectedLocationRef = useRef(selectedLocation);
  const activeDestinationRef = useRef<ActiveDestination | null>(null);
  const communityAlertsRef = useRef(communityAlerts);
  const alertedRadarsRef = useRef(alertedRadars);
  const isCruisingActiveRef = useRef(isCruisingActive);
  const drivingPrefsRef = useRef(drivingPrefs);
  const vehicleHeightRef = useRef(vehicleHeight);
  const isNavigatingRef = useRef(false);
  const isSimulationActiveRef = useRef(false);
  const waypointsRef = useRef<RouteWaypoint[]>([]);
  const currentSpeedLimitRef = useRef<number | null>(currentSpeedLimit);
  const profileModeRef = useRef(profileMode);
  const navStartTimeRef = useRef(navStartTime);
  const navProgressRef = useRef(navProgress);
  const markedPointRef = useRef(markedPoint);
  const cameraZoomRef = useRef(cameraZoom);
  const preferredDayMapStyleRef = useRef<MapStyleType>('day');
  const hasInitialCenteredRef = useRef<boolean>(false);
  const controlBannerTimerRef = useRef<any>(null);
  const radarBannerTimerRef = useRef<any>(null);
  const routeErrorTimerRef = useRef<any>(null);
  const camera3DModeRef = useRef(false);
  const isAwayFromUserRef = useRef(false);
  const lastGpsFixRef = useRef<{ latitude: number; longitude: number; timestamp: number } | null>(null);
  const lastUiLocationEmitRef = useRef<{ lat: number; lng: number; speed: number; ts: number } | null>(null);
  const lastSectionRadarActiveRef = useRef<boolean>(false);

  currentLocationRef.current = currentLocation;
  radarsRef.current = radars;
  selectedRouteRef.current = selectedRoute;
  selectedLocationRef.current = selectedLocation;
  communityAlertsRef.current = communityAlerts;
  alertedRadarsRef.current = alertedRadars;
  isCruisingActiveRef.current = isCruisingActive;
  drivingPrefsRef.current = drivingPrefs;
  vehicleHeightRef.current = vehicleHeight;
  isNavigatingRef.current = isNavigating;
  isSimulationActiveRef.current = isSimulationActive;
  waypointsRef.current = waypoints;
  currentSpeedLimitRef.current = currentSpeedLimit;
  profileModeRef.current = profileMode;
  navStartTimeRef.current = navStartTime;
  navProgressRef.current = navProgress;
  markedPointRef.current = markedPoint;
  cameraZoomRef.current = cameraZoom;

  useEffect(() => {
    camera3DModeRef.current = camera3DMode;
  }, [camera3DMode]);

  useEffect(() => {
    isAwayFromUserRef.current = isAwayFromUser;
  }, [isAwayFromUser]);

  // Ocultar TabBar inferior en pantalla completa, navegación o fichas abiertas para cero colisiones
  useEffect(() => {
    const shouldHideTabBar =
      isNavigating || isFullScreen || !!selectedLocation || !!markedPoint || !!arrivedDestination;

    navigation.setOptions({
      tabBarStyle: shouldHideTabBar
        ? { display: 'none' }
        : {
            position: 'absolute',
            bottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 12),
            left: 12,
            right: 12,
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            borderRadius: 26,
            borderWidth: 1.5,
            borderColor: 'rgba(255, 255, 255, 0.12)',
            borderTopWidth: 1.5,
            height: 66,
            paddingTop: 8,
            paddingBottom: 8,
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 10 },
            shadowOpacity: 0.4,
            shadowRadius: 18,
            elevation: 20,
          },
    });
  }, [navigation, isNavigating, isFullScreen, selectedLocation, markedPoint, arrivedDestination, insets.bottom]);

  const handleSelectMapStyle = useCallback((style: MapStyleType) => {
    if (style !== 'dark') {
      preferredDayMapStyleRef.current = style;
    }
    setCurrentMapStyle(style);
  }, []);

  const updateSpeedLimitForPosition = useCallback(
    (lat: number, lng: number, secStatus: SectionRadarStatus | null) => {
      if (secStatus?.isActive && secStatus.speedLimitKmH > 0) {
        if (currentSpeedLimitRef.current !== secStatus.speedLimitKmH) {
          currentSpeedLimitRef.current = secStatus.speedLimitKmH;
          setCurrentSpeedLimit(secStatus.speedLimitKmH);
        }
        return;
      }

      // Buscar radar cercano (<= 1000m) con límite válido
      let nearestLimit: number | null = null;
      let nearestDist = Infinity;
      for (const r of radarsRef.current) {
        if (r.type === 'RADAR' && r.speedLimit > 0) {
          const d = haversine({ latitude: lat, longitude: lng }, { latitude: r.latitude, longitude: r.longitude });
          if (d <= 1000 && d < nearestDist) {
            nearestDist = d;
            nearestLimit = r.speedLimit;
          }
        }
      }

      // Fallback a metadatos maxspeed de ruta OSRM usando el segmento actual del vehículo
      if (nearestLimit === null) {
        const maxSpeeds = selectedRouteRef.current?.rawRoute?.legs?.[0]?.annotation?.maxspeed;
        if (Array.isArray(maxSpeeds) && maxSpeeds.length > 0) {
          const segIdx = Math.max(
            0,
            Math.min(
              navProgressRef.current?.snappedPosition?.segmentIndex ?? 0,
              maxSpeeds.length - 1
            )
          );
          const currentEntry = maxSpeeds[segIdx];
          if (typeof currentEntry?.speed === 'number' && currentEntry.speed > 0) {
            nearestLimit = currentEntry.speed;
          } else {
            const nearbyValid = maxSpeeds
              .slice(segIdx, Math.min(maxSpeeds.length, segIdx + 8))
              .find((m: any) => typeof m?.speed === 'number' && m.speed > 0);
            if (nearbyValid?.speed) {
              nearestLimit = nearbyValid.speed;
            }
          }
        }
      }

      if (currentSpeedLimitRef.current !== nearestLimit) {
        currentSpeedLimitRef.current = nearestLimit;
        setCurrentSpeedLimit(nearestLimit);
      }
    },
    []
  );

  const mapRef = useRef<any>(null);
  const cameraRef = useRef<any>(null);
  const watchId = useRef<number | null>(null);
  const checkIntervalId = useRef<any>(null);
  const lastFetchCenter = useRef<{lat: number; lng: number} | null>(null);
  const lastBoundsFetch = useRef<string>('');
  const isRecalculating = useRef<boolean>(false);

  const saveLastKnownLocation = useCallback(async (lat: number, lng: number) => {
    try {
      await AsyncStorage.setItem(LAST_LOCATION_KEY, JSON.stringify({
        latitude: lat,
        longitude: lng,
        timestamp: Date.now(),
      }));
    } catch (e) {
      Logger.error('MapScreen', 'AsyncStorage setItem error', e);
    }
  }, []);

  const getLastKnownLocation = useCallback(async (): Promise<{latitude: number; longitude: number} | null> => {
    try {
      const saved = await AsyncStorage.getItem(LAST_LOCATION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Date.now() - parsed.timestamp < 30 * 24 * 60 * 60 * 1000) {
          return { latitude: parsed.latitude, longitude: parsed.longitude };
        }
      }
    } catch (e) {
      Logger.error('MapScreen', 'AsyncStorage getItem error', e);
    }
    return null;
  }, []);

  const reloadVehicleAndPrefs = useCallback(async () => {
    try {
      const master = await VehiclePersistenceService.loadMasterState();
      if (master.drivingPreferences) {
        const parsedPrefs = { ...DEFAULT_DRIVING_PREFS, ...master.drivingPreferences };
        setDrivingPrefs(parsedPrefs);
        AudioAlertService.setAudioMode(parsedPrefs.audioMode);
      }
      const savedCursor = await AsyncStorage.getItem('@camper_cursor_type');
      if (savedCursor) {
        setSelectedCursor(savedCursor as VehicleCursorType);
      }
      const dimHeight = master.dimensions?.height;
      const cfgHeight = parseDecimalDimension(master.vehicleConfig?.height, 2.8);
      const resolvedHeight =
        typeof dimHeight === 'number' && Number.isFinite(dimHeight) && dimHeight > 0
          ? dimHeight
          : cfgHeight;
      setVehicleHeight(resolvedHeight);
      vehicleHeightRef.current = resolvedHeight;

      const vType = master.vehicleConfig?.type;
      if (vType === 'truck' || vType === 'camion' || vType === 'camion_rigido' || vType === 'camion_trailer') {
        setProfileMode('truck');
      } else if (vType === 'delivery' || vType === 'furgon_reparto') {
        setProfileMode('delivery');
      } else {
        setProfileMode('camper');
      }
    } catch (e) {
      Logger.error('MapScreen', 'Error loading vehicle or prefs', e);
    }
  }, []);

  useEffect(() => {
    const initMap = async () => {
      await reloadVehicleAndPrefs();

      const lastLoc = await getLastKnownLocation();
      if (lastLoc) {
        setCameraCenter([lastLoc.longitude, lastLoc.latitude]);
        setCameraZoom(13.5);
        cameraZoomRef.current = 13.5;
        currentMapCenterRef.current = [lastLoc.longitude, lastLoc.latitude];
        if (!lastMarkerCalculationPos.current) {
          lastMarkerCalculationPos.current = lastLoc;
          setMarkerAnchorLocation(lastLoc);
        }
        setTimeout(() => {
          if (!hasInitialCenteredRef.current) {
            hasInitialCenteredRef.current = true;
            cameraRef.current?.setCamera({
              centerCoordinate: [lastLoc.longitude, lastLoc.latitude],
              zoomLevel: 13.5,
              animationDuration: 600,
            });
          }
        }, 250);
        fetchLocations(lastLoc.latitude, lastLoc.longitude);
      } else {
        fetchLocations(DEFAULT_CENTER[1], DEFAULT_CENTER[0]);
      }

      fetchRadars();
      if (lastLoc) {
        fetchCommunityAlerts(lastLoc.latitude, lastLoc.longitude);
      } else {
        fetchCommunityAlerts(DEFAULT_CENTER[1], DEFAULT_CENTER[0]);
      }
      setLoading(false);
      requestLocationPermission();

      try {
        const { data: { session } } = await supabase.auth.getSession();
        setIsLoggedIn(!!session);
      } catch (e) {
        // Modo offline
      }
    };

    initMap();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(!!session);
    });

    const unsubscribeNight = CockpitNightModeService.subscribe((state) => {
      setNightModeState(state);
      if (state.mode === 'auto' || state.mode === 'night') {
        if (state.isNight) {
          setCurrentMapStyle('dark');
        } else {
          setCurrentMapStyle(preferredDayMapStyleRef.current || 'day');
        }
      } else if (state.mode === 'day') {
        setCurrentMapStyle(preferredDayMapStyleRef.current || 'day');
      }
    });

    return () => {
      unsubscribeNight();
      authListener?.subscription?.unsubscribe();
      if (watchId.current !== null) {
        Geolocation.clearWatch(watchId.current);
      }
      if (checkIntervalId.current) {
        BackgroundTimer.clearInterval(checkIntervalId.current);
      }
      if (controlBannerTimerRef.current) clearTimeout(controlBannerTimerRef.current);
      if (radarBannerTimerRef.current) clearTimeout(radarBannerTimerRef.current);
      if (routeErrorTimerRef.current) clearTimeout(routeErrorTimerRef.current);
    };
  }, []);

  const startRouteWithChecklistRef = useRef<(targetRoute: Route) => void>(() => {});
  const arrivalReachedRef = useRef<() => void>(() => {});

  // Al enfocarse en el mapa, comprobar si viene de Favoritos o Explorar para centrar en el punto
  useFocusEffect(
    useCallback(() => {
      reloadVehicleAndPrefs();
      loadSavedCustomPoints();
      const checkJumpLocation = async () => {
        try {
          const raw = await AsyncStorage.getItem('@campersites_jump_to_location');
          if (raw) {
            await AsyncStorage.removeItem('@campersites_jump_to_location');
            const target: Location & { _autoCalculateRoute?: boolean } = JSON.parse(raw);
            setSelectedLocation(target);
            setMarkedPoint(null);
            setArrivedDestination(null);
            waypointsRef.current = [];
            setWaypoints([]);
            activeDestinationRef.current = {
              latitude: target.latitude,
              longitude: target.longitude,
              name: target.name,
              category: target.category,
              location: target,
            };
            setDestinationSheetMode('standard');
            const targetCoord: [number, number] = [target.longitude, target.latitude];
            currentMapCenterRef.current = targetCoord;
            setCameraCenter(targetCoord);
            setCameraZoom(16.5);
            cameraZoomRef.current = 16.5;
            cameraRef.current?.setCamera({
              centerCoordinate: targetCoord,
              zoomLevel: 16.5,
              animationDuration: 1000,
            });
            AudioAlertService.speak(`Destino seleccionado: ${target.name}`);

            // Respetar _autoCalculateRoute:
            // - false: solo ver en mapa sin calcular/iniciar ruta automáticamente
            // - undefined: pre-calcular opciones de ruta en segundo plano
            // - true: calcular ruta e iniciar navegación con checklist
            if (target._autoCalculateRoute !== false) {
              const loc = currentLocationRef.current;
              const fromLat = loc?.latitude || DEFAULT_CENTER[1];
              const fromLng = loc?.longitude || DEFAULT_CENTER[0];
              const calcs = await calculateRoutes(fromLat, fromLng, target.latitude, target.longitude, false, false, []);
              if (target._autoCalculateRoute === true && calcs.length > 0) {
                startRouteWithChecklistRef.current(calcs[0]);
              }
            } else {
              setRoutes([]);
              setSelectedRoute(null);
            }
          }
        } catch {}
      };
      checkJumpLocation();
    }, [])
  );

  const requestLocationPermission = async () => {
    try {
      if (Platform.OS === 'ios') {
        let result = await request(PERMISSIONS.IOS.LOCATION_WHEN_IN_USE);
        if (result === RESULTS.GRANTED || result === RESULTS.LIMITED) {
          startRealtimeLocationTracking();
          await request(PERMISSIONS.IOS.LOCATION_ALWAYS);
        } else {
          // Aunque el usuario deniegue GPS en iOS, iniciar vigilancia segura para Demo 3D y alertas offline
          if (!checkIntervalId.current) {
            checkIntervalId.current = BackgroundTimer.setInterval(() => {
              const loc = currentLocationRef.current;
              if (loc) {
                const speedKmH = loc.speed * 3.6;
                if (isNavigatingRef.current || speedKmH >= 10 || isCruisingActiveRef.current) {
                  checkForAlerts(loc.latitude, loc.longitude, loc.speed);
                  checkForCommunityAlerts(loc.latitude, loc.longitude);
                }
              }
            }, CHECK_INTERVAL);
          }
        }
      } else {
        const fineResult = await request(PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION);
        if (fineResult === RESULTS.GRANTED) {
          startRealtimeLocationTracking();
        } else {
          // Si el usuario deniega o pospone, arrancar con ubicación inicial segura sin bloquear
          startRealtimeLocationTracking();
        }
      }
    } catch (error) {
      Logger.error('MapScreen', 'Error requesting location permission', error);
    }
  };

  const startRealtimeLocationTracking = () => {
    setGpsEnabled(true);

    Geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, speed } = position.coords;
        const initLoc = { latitude, longitude, speed: speed || 0 };
        currentLocationRef.current = initLoc;
        setCurrentLocation(initLoc);
        saveLastKnownLocation(latitude, longitude);
        if (!lastMarkerCalculationPos.current) {
          lastMarkerCalculationPos.current = { latitude, longitude };
          setMarkerAnchorLocation({ latitude, longitude });
        }

        // Mover cámara a posición real con zoom urbano/carretera (13.5)
        hasInitialCenteredRef.current = true;
        currentMapCenterRef.current = [longitude, latitude];
        setCameraZoom(13.5);
        cameraZoomRef.current = 13.5;
        cameraRef.current?.setCamera({
          centerCoordinate: [longitude, latitude],
          zoomLevel: 13.5,
          animationDuration: 700,
        });

        fetchLocations(latitude, longitude);
      },
      (error) => Logger.error('MapScreen', 'Error getting location', error),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );

    watchId.current = Geolocation.watchPosition(
      (position) => {
        // Pausar GPS real mientras la simulación demo 3D está activa
        if (isSimulationActiveRef.current) return;

        const { latitude, longitude, speed, heading } = position.coords;
        const now = Date.now();
        let effectiveSpeedMps = speed && speed > 0 ? speed : 0;
        let effectiveHeading = heading !== null && heading !== undefined && heading > 0 ? heading : -1;

        // Cálculo geométrico real de velocidad y rumbo entre muestras GPS consecutivas
        // Garantiza velocidad y rumbo exactos incluso en móviles Android cuyo chip GPS devuelve speed=0 o heading=0
        if (lastGpsFixRef.current) {
          const dtSec = (now - lastGpsFixRef.current.timestamp) / 1000;
          const distM = haversine(
            { latitude: lastGpsFixRef.current.latitude, longitude: lastGpsFixRef.current.longitude },
            { latitude, longitude }
          );
          if (dtSec >= 0.4 && distM >= 1.8) {
            if (effectiveSpeedMps <= 0.3) {
              effectiveSpeedMps = Math.min(45, distM / dtSec);
            }
            if (effectiveHeading < 0 && distM >= 2.2) {
              effectiveHeading = computeGpsBearing(
                lastGpsFixRef.current.latitude,
                lastGpsFixRef.current.longitude,
                latitude,
                longitude
              );
            }
            lastGpsFixRef.current = { latitude, longitude, timestamp: now };
          } else if (dtSec > 4.0) {
            lastGpsFixRef.current = { latitude, longitude, timestamp: now };
          }
        } else {
          lastGpsFixRef.current = { latitude, longitude, timestamp: now };
        }

        const currentSpeedKmH = effectiveSpeedMps * 3.6;
        CockpitNightModeService.updateLocation(latitude, longitude);

        // Filtro inteligente anti-peonza / anti-jitter:
        // Si el vehículo está en movimiento (>= 2.5 km/h), actualizar el rumbo estable de la calzada
        if (currentSpeedKmH >= 2.5 && effectiveHeading >= 0) {
          lastStableHeading.current = effectiveHeading;
        }

        const nextLoc = {
          latitude,
          longitude,
          speed: effectiveSpeedMps,
          heading: lastStableHeading.current,
        };
        currentLocationRef.current = nextLoc;
        const lastUi = lastUiLocationEmitRef.current;
        const uiDispM = lastUi
          ? haversine({ latitude: lastUi.lat, longitude: lastUi.lng }, { latitude, longitude })
          : Infinity;
        const uiSpeedDiff = lastUi ? Math.abs(lastUi.speed - effectiveSpeedMps) : Infinity;
        const uiAgeMs = lastUi ? now - lastUi.ts : Infinity;
        const isStationaryIdle = currentSpeedKmH < 1.5 && uiDispM < 2.5 && uiSpeedDiff < 0.5 && uiAgeMs < 2500;
        if (!isStationaryIdle) {
          lastUiLocationEmitRef.current = { lat: latitude, lng: longitude, speed: effectiveSpeedMps, ts: now };
          setCurrentLocation(nextLoc);
        }

        if (!hasInitialCenteredRef.current && !isNavigatingRef.current && !isAwayFromUserRef.current) {
          hasInitialCenteredRef.current = true;
          currentMapCenterRef.current = [longitude, latitude];
          setCameraZoom(13.5);
          cameraZoomRef.current = 13.5;
          cameraRef.current?.setCamera({
            centerCoordinate: [longitude, latitude],
            zoomLevel: 13.5,
            animationDuration: 700,
          });
        }

        // Throttle de recálculo de marcadores: solo recalcular si el vehículo se desplaza más de 200m
        if (!lastMarkerCalculationPos.current) {
          lastMarkerCalculationPos.current = { latitude, longitude };
          setMarkerAnchorLocation({ latitude, longitude });
        } else {
          const dispM = haversine(lastMarkerCalculationPos.current, { latitude, longitude });
          if (dispM >= 200) {
            lastMarkerCalculationPos.current = { latitude, longitude };
            setMarkerAnchorLocation({ latitude, longitude });
          }
        }

        // 1. Navegación Turn-by-Turn activa y Cámara 3D Dinámica con Look-Ahead
        if (isNavigatingRef.current) {
          const progress = navigationEngine.updateLocation(
            latitude,
            longitude,
            effectiveSpeedMps,
            lastStableHeading.current
          );
          navProgressRef.current = progress;
          setNavProgress(progress);

          if (progress.isDestinationReached) {
            arrivalReachedRef.current();
          } else if (!isAwayFromUserRef.current) {
            const adaptiveCam = calculateSpeedAdaptiveCamera(
              currentSpeedKmH,
              progress.distanceToTurnMeters
            );

            const safeHeading = progress.snappedPosition?.bearing ?? lastStableHeading.current;
            const is3D = camera3DModeRef.current;
            const targetCenter: [number, number] = is3D
              ? projectLookAhead(
                  progress.snappedPosition.latitude,
                  progress.snappedPosition.longitude,
                  safeHeading,
                  85
                )
              : [progress.snappedPosition.longitude, progress.snappedPosition.latitude];

            cameraRef.current?.setCamera({
              centerCoordinate: targetCenter,
              zoomLevel: is3D ? adaptiveCam.zoom : 15.5,
              pitch: is3D ? adaptiveCam.pitch : 0,
              heading: is3D ? safeHeading : 0,
              animationDuration: 450,
            });
          }
        } else {
          // 1B. MODO CRUCERO DE CONDUCCIÓN LIBRE 3D (> 10 km/h sin ruta configurada)
          if (currentSpeedKmH >= 10.0) {
            if (!isCruisingActiveRef.current) {
              isCruisingActiveRef.current = true;
              setIsCruisingActive(true);
              isAwayFromUserRef.current = false;
              setIsAwayFromUser(false);
              setCamera3DMode(true);
              camera3DModeRef.current = true;
            }
            cruisingInactiveCount.current = 0;

            if (!isAwayFromUserRef.current) {
              const adaptiveCam = calculateSpeedAdaptiveCamera(currentSpeedKmH);
              const lookAheadCenter = projectLookAhead(
                latitude,
                longitude,
                lastStableHeading.current,
                75
              );
              cameraRef.current?.setCamera({
                centerCoordinate: lookAheadCenter,
                zoomLevel: adaptiveCam.zoom,
                pitch: adaptiveCam.pitch,
                heading: lastStableHeading.current,
                animationDuration: 500,
              });
            }
          } else {
            if (isCruisingActiveRef.current) {
              cruisingInactiveCount.current += 1;
              if (cruisingInactiveCount.current > 15) {
                isCruisingActiveRef.current = false;
                setIsCruisingActive(false);
              }
            }
          }
        }

        // 2. Control y Seguimiento de Radares de Tramo DGT + Límite de velocidad real dinámico
        const secStatus = sectionRadarTracker.updatePosition(latitude, longitude, effectiveSpeedMps);
        const secActive = Boolean(secStatus && secStatus.isActive);
        if (secActive || lastSectionRadarActiveRef.current) {
          lastSectionRadarActiveRef.current = secActive;
          setSectionRadarStatus(secStatus);
        }
        updateSpeedLimitForPosition(latitude, longitude, secStatus);

        // 3. Alerta sonora inmediata de exceso de velocidad solo cuando existe límite conocido
        const activeLimit = currentSpeedLimitRef.current;
        if (activeLimit !== null && currentSpeedKmH > activeLimit) {
          AudioAlertService.playSpeedExceededAlert(currentSpeedKmH, activeLimit);
        }

        if (Math.random() < 0.033) {
          saveLastKnownLocation(latitude, longitude);
        }
      },
      (error) => {
        Logger.error('MapScreen', 'Watch position error', error);
        if (error.code === 2 || error.code === 3) {
          setGpsEnabled(false);
        }
      },
      {
        enableHighAccuracy: true,
        distanceFilter: 0,
        interval: GPS_UPDATE_INTERVAL,
        fastestInterval: 500,
        forceRequestLocation: true,
        showLocationDialog: true,
      },
    );

    checkIntervalId.current = BackgroundTimer.setInterval(() => {
      const loc = currentLocationRef.current;
      if (loc) {
        const speedKmH = loc.speed * 3.6;
        if (isNavigatingRef.current || speedKmH >= 10 || isCruisingActiveRef.current) {
          checkForAlerts(loc.latitude, loc.longitude, loc.speed);
          checkForCommunityAlerts(loc.latitude, loc.longitude);
        }
      }
    }, CHECK_INTERVAL);
  };

  const checkForAlerts = (lat: number, lng: number, speed: number) => {
    const prefs = drivingPrefsRef.current;
    const radarList = radarsRef.current;
    const alerted = alertedRadarsRef.current;
    const activeRoute = selectedRouteRef.current;
    const vehHeight = vehicleHeightRef.current;
    const radarDist = prefs.radarAlertDistance || 1000;
    const controlDist = prefs.controlAlertDistance || 5000;
    let nearAnyTunnel = false;
    let withinTunnelHysteresis = false;

    const vehHeading = currentLocationRef.current?.heading;
    const hasHeadingFilter = speed * 3.6 >= 10 && typeof vehHeading === 'number' && vehHeading >= 0;

    radarList.forEach((radar) => {
      const distance = haversine(
        { latitude: lat, longitude: lng },
        { latitude: radar.latitude, longitude: radar.longitude }
      );
      const desc = (radar.description || '').toLowerCase();
      if (desc.includes('túnel') || desc.includes('tunel')) {
        if (distance < 350) nearAnyTunnel = true;
        if (distance < 450) withinTunnelHysteresis = true;
      }

      if (hasHeadingFilter && distance > 90) {
        const dLngRad = ((radar.longitude - lng) * Math.PI) / 180;
        const lat1Rad = (lat * Math.PI) / 180;
        const lat2Rad = (radar.latitude * Math.PI) / 180;
        const y = Math.sin(dLngRad) * Math.cos(lat2Rad);
        const x =
          Math.cos(lat1Rad) * Math.sin(lat2Rad) -
          Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLngRad);
        const bearingToRadar = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
        const rawDiff = Math.abs(bearingToRadar - (vehHeading as number));
        const angleDiff = rawDiff > 180 ? 360 - rawDiff : rawDiff;
        if (angleDiff > 105) {
          return;
        }
      }

      const radarKey = `${radar.id}-alert-${radarDist}m`;
      if (radar.type === 'RADAR' && distance <= radarDist && distance > 50) {
        if (!alerted.has(radarKey)) {
          sendRadarAlert(radar, distance, speed, `${radarDist}m`);
          setAlertedRadars(prev => new Set(prev).add(radarKey));
        }
      }

      if (radar.type === 'RADAR' && distance <= 50 && distance > 10) {
        const reminderKey = `${radar.id}-reminder`;
        if (!alerted.has(reminderKey)) {
          sendRadarAlert(radar, distance, speed, '50m');
          setAlertedRadars(prev => new Set(prev).add(reminderKey));
        }
      }

      // Ventana ampliada a <= 80m para verificación no bloqueante tras pasar radar
      if (distance <= 80 && !alerted.has(`${radar.id}-passed`)) {
        setAlertedRadars(prev => new Set(prev).add(`${radar.id}-passed`));
        setRadarToVerify(radar);
        setRadarBanner({ radar });
        if (radarBannerTimerRef.current) clearTimeout(radarBannerTimerRef.current);
        radarBannerTimerRef.current = setTimeout(() => {
          setRadarBanner(null);
        }, 8000);
      }

      const controlKey = `${radar.id}-control-${controlDist}m`;
      if (radar.type === 'CONTROL' && distance <= controlDist && distance > 1000) {
        if (!alerted.has(controlKey)) {
          sendControlAlert(radar, distance, `${(controlDist / 1000).toFixed(0)}km`);
          setAlertedRadars(prev => new Set(prev).add(controlKey));
          offerAlternativeRoute(lat, lng);
        }
      }

      if (radar.type === 'CONTROL' && distance <= 1000 && distance > 100) {
        const reminderKey = `${radar.id}-control-reminder`;
        if (!alerted.has(reminderKey)) {
          sendControlAlert(radar, distance, '1km');
          setAlertedRadars(prev => new Set(prev).add(reminderKey));
        }
      }
    });

    if (nearAnyTunnel) {
      CockpitNightModeService.setTunnelState(true);
    } else if (!withinTunnelHysteresis) {
      CockpitNightModeService.setTunnelState(false);
    }

    // Detección en tiempo real de puentes bajos y gálibos por delante del vehículo
    if (activeRoute && activeRoute.coordinates.length > 0) {
      const clearanceConflicts = VehicleRoutingService.checkClearanceHazards(
        activeRoute.coordinates,
        KNOWN_CLEARANCE_HAZARDS,
        vehHeight,
        prefs.clearanceAlertDistance || 1000,
        { latitude: lat, longitude: lng }
      );
      if (clearanceConflicts.length > 0) {
        setActiveClearanceHazard(clearanceConflicts[0]);
        AudioAlertService.playClearanceDangerAlert(clearanceConflicts[0].hazard.maxAllowedHeight, vehHeight);
      } else {
        setActiveClearanceHazard(null);
      }
    } else if (isCruisingActiveRef.current || speed * 3.6 >= 10) {
      let nearbyHazard: { hazard: ClearanceHazard; distanceMeters: number } | null = null;
      for (const h of KNOWN_CLEARANCE_HAZARDS) {
        if (h.maxAllowedHeight < vehHeight + 0.10) {
          const d = haversine(
            { latitude: lat, longitude: lng },
            { latitude: h.latitude, longitude: h.longitude }
          );
          if (d <= (prefs.clearanceAlertDistance || 800)) {
            nearbyHazard = { hazard: h, distanceMeters: d };
            break;
          }
        }
      }
      if (nearbyHazard) {
        setActiveClearanceHazard(nearbyHazard);
        AudioAlertService.playClearanceDangerAlert(nearbyHazard.hazard.maxAllowedHeight, vehHeight);
      } else {
        setActiveClearanceHazard(null);
      }
    }

    // Actualización de tacógrafo solo si está explícitamente activado y en modo Camión
    if (profileModeRef.current === 'truck' && prefs.tachographWarningsEnabled && navStartTimeRef.current > 0) {
      const status = VehicleRoutingService.calculateTachographStatus(navStartTimeRef.current);
      setTachographStatus(status);
      if (status.isWarningActive) {
        AudioAlertService.playTachographRestAlert(status.maxContinuousMinutes - status.drivingMinutes);
      }
    } else if (!prefs.tachographWarningsEnabled && tachographStatus !== null) {
      setTachographStatus(null);
    }
  };

  const sendRadarAlert = (radar: Radar, distance: number, speed: number, stage: string) => {
    Logger.info('MapScreen', `RADAR ALERT: ${stage} - ${radar.speedLimit}km/h`);
    const desc = (radar.description || '').toLowerCase();
    let type: 'fixed' | 'section' | 'traffic_light' | 'mobile' | 'tunnel' = 'fixed';
    if (desc.includes('túnel') || desc.includes('tunel')) {
      type = 'tunnel';
      CockpitNightModeService.setTunnelState(distance < 350);
    } else if (desc.includes('tramo')) {
      type = 'section';
    } else if (desc.includes('semáforo') || desc.includes('semaforo') || desc.includes('foto-rojo')) {
      type = 'traffic_light';
    }
    AudioAlertService.playRadarApproachingAlert(radar.id, radar.speedLimit, distance, type);
  };

  const showNonBlockingControlBanner = (
    id: string,
    title: string,
    subtitle: string,
    altRoute?: Route | null
  ) => {
    setControlBanner({ id, title, subtitle, altRoute });
    if (controlBannerTimerRef.current) clearTimeout(controlBannerTimerRef.current);
    controlBannerTimerRef.current = setTimeout(() => {
      setControlBanner(null);
    }, 8000);
  };

  const sendControlAlert = (radar: Radar, distance: number, stage: string) => {
    const distanceKm = (distance / 1000).toFixed(1);
    Logger.info('MapScreen', `CONTROL ALERT: ${stage} - ${distanceKm}km`);
    AudioAlertService.playIncidentAlert(radar.id, 'Control policial', distance);

    showNonBlockingControlBanner(
      radar.id,
      stage === '5km' ? `Control policial a ${distanceKm} km` : `Control policial cercano (${distanceKm} km)`,
      'Toca para calcular o cambiar a ruta alternativa sin retenciones.'
    );
  };

  const offerAlternativeRoute = async (lat: number, lng: number) => {
    const dest = activeDestinationRef.current || selectedLocationRef.current;
    if (!dest) return;
    const freshRoutes = await calculateRoutes(
      lat,
      lng,
      dest.latitude,
      dest.longitude,
      true,
      false,
      waypointsRef.current
    );
    if (freshRoutes.length > 1) {
      showNonBlockingControlBanner(
        `alt_${Date.now()}`,
        'Ruta alternativa disponible',
        `Opción sin control: ${(freshRoutes[1].distance / 1000).toFixed(1)} km · ${Math.round(freshRoutes[1].duration / 60)} min`,
        freshRoutes[1]
      );
    }
  };

  const fetchLocations = async (lat?: number, lng?: number) => {
    try {
      const centerLat = lat || currentLocation?.latitude || 40.0;
      const centerLng = lng || currentLocation?.longitude || -3.5;
      const latDelta = 0.45;
      const lngDelta = 0.55;

      const extendedCols =
        'id, name, latitude, longitude, category, description, address, has_water, has_electricity, has_waste_dump, price, suitable_for_large_vehicles, max_length, rating';

      let { data, error } = await supabase
        .from('locations')
        .select(extendedCols)
        .gte('latitude', centerLat - latDelta)
        .lte('latitude', centerLat + latDelta)
        .gte('longitude', centerLng - lngDelta)
        .lte('longitude', centerLng + lngDelta)
        .limit(500);

      if (error) {
        const basicRes = await supabase
          .from('locations')
          .select('id, name, latitude, longitude, category, description, address')
          .gte('latitude', centerLat - latDelta)
          .lte('latitude', centerLat + latDelta)
          .gte('longitude', centerLng - lngDelta)
          .lte('longitude', centerLng + lngDelta)
          .limit(500);
        data = basicRes.data as any;
        error = basicRes.error;
      }

      const offlineSpots = offlineSpotVault.queryBounds(
        centerLat - latDelta,
        centerLat + latDelta,
        centerLng - lngDelta,
        centerLng + lngDelta
      );

      if (error) {
        Logger.error('MapScreen', 'Error fetching locations', error);
        if (offlineSpots.length > 0) {
          setLocations(offlineSpots as Location[]);
        }
        return;
      }

      const baseRows = Array.isArray(data) ? data : [];
      const seenIds = new Set(baseRows.map((d: any) => d.id));
      const merged = [
        ...baseRows,
        ...offlineSpots.filter((s) => !seenIds.has(s.id)),
      ];
      setLocations(merged as Location[]);
      lastFetchCenter.current = { lat: centerLat, lng: centerLng };
    } catch (error) {
      Logger.error('MapScreen', 'Error fetching locations', error);
      const centerLat = lat || currentLocation?.latitude || 40.0;
      const centerLng = lng || currentLocation?.longitude || -3.5;
      const fallback = offlineSpotVault.queryBounds(centerLat - 0.45, centerLat + 0.45, centerLng - 0.55, centerLng + 0.55);
      setLocations(fallback as Location[]);
    }
  };

  const fetchLocationsInBounds = async (
    minLat: number,
    maxLat: number,
    minLng: number,
    maxLng: number,
  ) => {
    try {
      const boundsKey = `${minLat.toFixed(2)}_${maxLat.toFixed(2)}_${minLng.toFixed(2)}_${maxLng.toFixed(2)}`;
      if (lastBoundsFetch.current === boundsKey) return;
      lastBoundsFetch.current = boundsKey;

      const extendedCols =
        'id, name, latitude, longitude, category, description, address, has_water, has_electricity, has_waste_dump, price, suitable_for_large_vehicles, max_length, rating';

      let { data, error } = await supabase
        .from('locations')
        .select(extendedCols)
        .gte('latitude', minLat)
        .lte('latitude', maxLat)
        .gte('longitude', minLng)
        .lte('longitude', maxLng)
        .limit(600);

      if (error) {
        const basicRes = await supabase
          .from('locations')
          .select('id, name, latitude, longitude, category, description, address')
          .gte('latitude', minLat)
          .lte('latitude', maxLat)
          .gte('longitude', minLng)
          .lte('longitude', maxLng)
          .limit(600);
        data = basicRes.data as any;
        error = basicRes.error;
      }

      if (error) {
        Logger.error('MapScreen', 'Error fetching locations in bounds', error);
        // Fallback inmediato a bóveda offline
        const offlineSpots = offlineSpotVault.queryBounds(minLat, maxLat, minLng, maxLng);
        if (offlineSpots.length > 0) {
          setLocations(offlineSpots as Location[]);
        }
        return;
      }
      if (data && data.length > 0) {
        // Enriquecer con spots de la bóveda offline si hay alguno descargado
        const offlineSpots = offlineSpotVault.queryBounds(minLat, maxLat, minLng, maxLng);
        const merged = offlineSpots.length > 0 ? [...data, ...offlineSpots] : data;
        setLocations(merged);
        const centerLat = (minLat + maxLat) / 2;
        const centerLng = (minLng + maxLng) / 2;
        lastFetchCenter.current = { lat: centerLat, lng: centerLng };
      } else {
        const offlineSpots = offlineSpotVault.queryBounds(minLat, maxLat, minLng, maxLng);
        if (offlineSpots.length > 0) {
          setLocations(offlineSpots as Location[]);
        }
      }
    } catch (error) {
      Logger.error('MapScreen', 'Error fetching locations in bounds', error);
    }
  };

  useEffect(() => {
    if (!currentLocation || !lastFetchCenter.current) return;
    const dist = haversine(
      { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
      { latitude: lastFetchCenter.current.lat, longitude: lastFetchCenter.current.lng },
    );
    if (dist > 15000) {
      fetchLocations(currentLocation.latitude, currentLocation.longitude);
    }
  }, [currentLocation]);

  const fetchRadars = async () => {
    try {
      const { data, error } = await supabase
        .from('radars')
        .select('id, latitude, longitude, type, speed_limit, verified, last_verified, active')
        .eq('active', true);

      if (error) { 
        Logger.error('MapScreen', 'Error fetching radars', error); 
        return; 
      }

      const mapped = (data || []).map(r => ({
        id: r.id,
        latitude: r.latitude,
        longitude: r.longitude,
        type: (r.type === 'FIJO' || r.type === 'RADAR') ? 'RADAR' as const : 'CONTROL' as const,
        speedLimit: r.speed_limit || 0,
        verified: r.verified || false,
        lastVerified: r.last_verified || undefined,
      }));
      setRadars(mapped);
    } catch (error) {
      Logger.error('MapScreen', 'Error fetching radars', error);
      setRadars([]);
    }
  };

  const fetchCommunityAlerts = useCallback(async (lat: number, lng: number) => {
    try {
      const items = await getNearbyAlerts(lat, lng, 25);
      setCommunityAlerts(items);
    } catch (e) {
      Logger.error('MapScreen', 'Error fetching community alerts', e);
    }
  }, []);

  const checkForCommunityAlerts = useCallback((lat: number, lng: number) => {
    const alerts = communityAlertsRef.current;
    if (alerts.length === 0) return;
    for (const a of alerts) {
      const dist = haversine(
        { latitude: lat, longitude: lng },
        { latitude: a.latitude, longitude: a.longitude }
      );
      // Radio de aviso y verificación interactiva estilo Waze (entre 30m y 350m)
      if (dist <= 350 && dist >= 30) {
        if (lastVerificationAlertId.current !== a.id) {
          lastVerificationAlertId.current = a.id;
          setActiveVerificationAlert({ alert: a, distanceMeters: dist });
          break;
        }
      }
    }
  }, []);

  const handleOffRouteRecalculate = useCallback((offLat?: number, offLng?: number) => {
    const dest = activeDestinationRef.current || selectedLocationRef.current;
    const curLoc = currentLocationRef.current;
    const originLat = offLat ?? curLoc?.latitude;
    const originLng = offLng ?? curLoc?.longitude;
    if (isRecalculating.current || !dest || originLat === undefined || originLng === undefined) return;
    isRecalculating.current = true;
    const remainingWaypoints = waypointsRef.current.filter(
      (wp) => haversine({ latitude: originLat, longitude: originLng }, wp) > 120
    );
    if (remainingWaypoints.length !== waypointsRef.current.length) {
      waypointsRef.current = remainingWaypoints;
      setWaypoints(remainingWaypoints);
    }
    Logger.info('MapScreen', `Recálculo automático por desvío hacia ${dest.name}...`);
    calculateRoutes(
      originLat,
      originLng,
      dest.latitude,
      dest.longitude,
      false,
      false,
      remainingWaypoints
    ).finally(() => {
      setTimeout(() => {
        isRecalculating.current = false;
      }, 6000);
    });
  }, []);

  const fetchOsrmWithTimeout = async (url: string, timeoutMs: number = 10000): Promise<any | null> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!response.ok) return null;
      return await response.json();
    } catch {
      clearTimeout(timeoutId);
      return null;
    }
  };

  const calculateRoutes = async (
    fromLat: number, fromLng: number,
    toLat: number, toLng: number,
    _avoidControls: boolean = false,
    _autoShowModal: boolean = false,
    waypointsOverride?: Array<{ latitude: number; longitude: number }>
  ): Promise<Route[]> => {
    setIsCalculatingRoute(true);
    setRouteErrorBanner(null);
    try {
      const activeWaypoints = waypointsOverride ?? waypointsRef.current;
      const allPoints = [
        { latitude: fromLat, longitude: fromLng },
        ...activeWaypoints,
        { latitude: toLat, longitude: toLng },
      ];
      const osrmCoordsStr = allPoints.map((p) => `${p.longitude},${p.latitude}`).join(';');

      const osrmFastestUrl = `https://router.project-osrm.org/route/v1/driving/${osrmCoordsStr}?overview=full&geometries=geojson&steps=true&annotations=true&alternatives=3`;
      const osrmNoTollsUrl = `https://router.project-osrm.org/route/v1/driving/${osrmCoordsStr}?overview=full&geometries=geojson&steps=true&annotations=true&exclude=toll`;

      const [
        valhallaAltRes,
        valhallaNoTollsRes,
        valhallaScenicRes,
        osrmFastestRes,
        osrmNoTollsRes,
      ] = await Promise.allSettled([
        CamperValhallaRoutingService.calculateTruckRoutesWithAlternates(
          { latitude: fromLat, longitude: fromLng },
          { latitude: toLat, longitude: toLng },
          undefined,
          activeWaypoints,
          2
        ),
        CamperValhallaRoutingService.calculateTruckRoute(
          { latitude: fromLat, longitude: fromLng },
          { latitude: toLat, longitude: toLng },
          { excludeTolls: true },
          activeWaypoints
        ),
        CamperValhallaRoutingService.calculateTruckRoute(
          { latitude: fromLat, longitude: fromLng },
          { latitude: toLat, longitude: toLng },
          { avoidHighways: true, excludeTolls: true },
          activeWaypoints
        ),
        fetchOsrmWithTimeout(osrmFastestUrl, 10000),
        fetchOsrmWithTimeout(osrmNoTollsUrl, 10000),
      ]);

      const calculatedRoutes: Route[] = [];

      const pushIfDistinct = (candidate: Route) => {
        if (!candidate.coordinates || candidate.coordinates.length < 2) return;
        const candMid = candidate.coordinates[Math.floor(candidate.coordinates.length / 2)];
        const duplicate = calculatedRoutes.find((r) => {
          const rMid = r.coordinates[Math.floor(r.coordinates.length / 2)];
          const midDiffM = haversine(candMid, rMid);
          const distDiffM = Math.abs(r.distance - candidate.distance);
          const timeDiffS = Math.abs(r.duration - candidate.duration);
          // Solo considerar duplicada si va por el mismo corredor físico y tiene longitud/tiempo casi idénticos
          return midDiffM < 350 && distDiffM < 400 && timeDiffS < 60;
        });
        if (!duplicate) {
          calculatedRoutes.push(candidate);
        }
      };

      // 1. Valhalla Truck Principal + Alternativas (Gálibo y dimensiones camper)
      if (valhallaAltRes.status === 'fulfilled' && Array.isArray(valhallaAltRes.value)) {
        valhallaAltRes.value.forEach((v, idx) => {
          if (v && v.coordinates.length > 0) {
            pushIfDistinct({
              id: idx === 0 ? 'route-valhalla-truck' : `route-valhalla-alt-${idx}`,
              name: idx === 0 ? '⚡ Rápida Camper (Gálibo OK)' : `🛣️ Alternativa ${idx + 1} (Gálibo OK)`,
              subtitle:
                idx === 0
                  ? 'Ruta principal verificada sin puentes bajos'
                  : 'Corredor alternativo verificado para autocaravana',
              badge: idx === 0 ? 'Más Rápida' : 'Alternativa',
              coordinates: v.coordinates,
              distance: v.distanceMeters,
              duration: v.durationSeconds,
              incidents: detectIncidents(v.coordinates.map((c) => [c.longitude, c.latitude])),
              type: idx === 0 ? 'fastest' : 'alternative',
              rawRoute: v,
            });
          }
        });
      }

      // 2. OSRM Rápida y alternativas reales
      if (osrmFastestRes.status === 'fulfilled' && osrmFastestRes.value?.routes?.length > 0) {
        osrmFastestRes.value.routes.forEach((route: any, idx: number) => {
          const isFirst = calculatedRoutes.length === 0 && idx === 0;
          pushIfDistinct({
            id: isFirst ? 'route-osrm-fastest' : `route-osrm-alt-${idx}`,
            name: isFirst ? '⚡ Más Rápida' : undefined,
            coordinates: route.geometry.coordinates.map((coord: number[]) => ({
              latitude: coord[1],
              longitude: coord[0],
            })),
            distance: route.distance,
            duration: route.duration,
            incidents: detectIncidents(route.geometry.coordinates),
            type: isFirst ? 'fastest' : 'alternative',
            rawRoute: route,
          });
        });
      }

      // 3. Ruta real Sin Peajes (Valhalla use_tolls: 0 u OSRM exclude=toll)
      if (valhallaNoTollsRes.status === 'fulfilled' && valhallaNoTollsRes.value && valhallaNoTollsRes.value.coordinates.length > 0) {
        const vt = valhallaNoTollsRes.value;
        pushIfDistinct({
          id: 'route-valhalla-no-tolls',
          name: '🛣️ Sin Peajes (Camper)',
          subtitle: 'Evita autopistas de peaje respetando gálibo',
          badge: 'Sin Peajes',
          coordinates: vt.coordinates,
          distance: vt.distanceMeters,
          duration: vt.durationSeconds,
          incidents: detectIncidents(vt.coordinates.map((c) => [c.longitude, c.latitude])),
          type: 'alternative',
          rawRoute: vt,
        });
      }

      if (osrmNoTollsRes.status === 'fulfilled' && osrmNoTollsRes.value?.routes?.length > 0) {
        const noToll = osrmNoTollsRes.value.routes[0];
        pushIfDistinct({
          id: 'route-osrm-no-tolls',
          name: '🛣️ Sin Peajes (Nacional)',
          subtitle: 'Carreteras nacionales evitando peajes',
          badge: 'Sin Peajes',
          coordinates: noToll.geometry.coordinates.map((coord: number[]) => ({
            latitude: coord[1],
            longitude: coord[0],
          })),
          distance: noToll.distance,
          duration: noToll.duration,
          incidents: detectIncidents(noToll.geometry.coordinates),
          type: 'alternative',
          rawRoute: noToll,
        });
      }

      // 4. Ruta Escénica / Carreteras Secundarias
      if (valhallaScenicRes.status === 'fulfilled' && valhallaScenicRes.value && valhallaScenicRes.value.coordinates.length > 0) {
        const vs = valhallaScenicRes.value;
        pushIfDistinct({
          id: 'route-valhalla-scenic',
          name: '🌲 Escénica (Sin Autovías)',
          subtitle: 'Carreteras secundarias y paisajes sin peajes',
          badge: 'Escénica',
          coordinates: vs.coordinates,
          distance: vs.distanceMeters,
          duration: vs.durationSeconds,
          incidents: detectIncidents(vs.coordinates.map((c) => [c.longitude, c.latitude])),
          type: 'alternative',
          rawRoute: vs,
        });
      }

      const topThreeRoutes = calculatedRoutes.slice(0, 3);

      // Si todos los motores de ruta fallan (offline / timeout), mostrar error claro en vez de línea recta sobre el mar
      if (topThreeRoutes.length === 0) {
        Logger.warn('MapScreen', 'Todos los motores de enrutamiento fallaron o sin conexión');
        setRoutes([]);
        setSelectedRoute(null);
        setRouteErrorBanner('No se pudo calcular la ruta. Comprueba tu conexión o intenta otro destino.');
        if (routeErrorTimerRef.current) clearTimeout(routeErrorTimerRef.current);
        routeErrorTimerRef.current = setTimeout(() => setRouteErrorBanner(null), 8000);
        return [];
      }

      // Etiquetar nombres, subtítulos y verificar gálibos/puentes bajos en las 3 rutas
      const activeVehHeight = vehicleHeightRef.current;
      topThreeRoutes.forEach((route, idx) => {
        if (!route.id) {
          route.id = `route-${route.type || 'calc'}-${idx}`;
        }
        const hazardsOnRoute = VehicleRoutingService.checkClearanceHazards(
          route.coordinates,
          KNOWN_CLEARANCE_HAZARDS,
          activeVehHeight,
          350
        );

        if (hazardsOnRoute.length > 0) {
          const topHazard = hazardsOnRoute[0];
          route.clearanceHazard = topHazard;
          const warningText = `⛔ Gálibo bajo: ${topHazard.hazard.maxAllowedHeight.toFixed(2)}m (${topHazard.hazard.description})`;
          if (!route.incidents.includes(warningText)) {
            route.incidents.unshift(warningText);
          }
        }

        if (!route.name) {
          if (idx === 0) {
            route.name = '⚡ Más Rápida';
            route.subtitle = 'Menor tiempo y vías principales';
            route.badge = 'Recomendada';
          } else if (idx === 1) {
            route.name = '🛣️ Alternativa 2';
            route.subtitle = 'Trayecto alternativo verificado';
            route.badge = 'Alternativa';
          } else {
            route.name = '🌲 Opción 3';
            route.subtitle = 'Vía alternativa en carretera';
            route.badge = 'Opción 3';
          }
        }

        if (route.clearanceHazard) {
          route.badge = `⚠️ Gálibo ${route.clearanceHazard.hazard.maxAllowedHeight.toFixed(2)}m`;
        }
      });

      // Si la ruta principal tiene peligro de gálibo pero hay otra segura, leer altura ANTES de reasignar
      let preferredRoute = topThreeRoutes[0];
      if (preferredRoute.clearanceHazard) {
        const blockedHeight = preferredRoute.clearanceHazard.hazard.maxAllowedHeight;
        const safeAlternative = topThreeRoutes.find((r) => !r.clearanceHazard);
        if (safeAlternative) {
          preferredRoute = safeAlternative;
          AudioAlertService.speak(
            `Atención: Ruta principal con gálibo bajo de ${blockedHeight.toFixed(2)} metros. Se ha seleccionado la alternativa segura.`,
            'clearance_alt_selected',
            5000,
            'safety',
            true
          );
        }
      }

      setRoutes(topThreeRoutes);
      setSelectedRoute(preferredRoute);
      selectedRouteRef.current = preferredRoute;

      // Encuadrar TODAS las rutas calculadas simultáneamente encima de la tarjeta inferior
      if (!isNavigatingRef.current) {
        let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
        let hasValidCoords = false;
        topThreeRoutes.forEach((rt) => {
          rt.coordinates?.forEach((c) => {
            hasValidCoords = true;
            if (c.latitude < minLat) minLat = c.latitude;
            if (c.latitude > maxLat) maxLat = c.latitude;
            if (c.longitude < minLng) minLng = c.longitude;
            if (c.longitude > maxLng) maxLng = c.longitude;
          });
        });
        if (hasValidCoords) {
          cameraRef.current?.setCamera({ pitch: 0, heading: 0, animationDuration: 250 });
          cameraRef.current?.fitBounds(
            [maxLng, maxLat],
            [minLng, minLat],
            [130, 55, 330, 55],
            900
          );
        }
      }

      // Si ya estábamos navegando (recálculo automático / nueva parada), actualizar sin interrumpir
      if (isNavigatingRef.current) {
        navigationEngine.initializeRoute(
          preferredRoute.rawRoute || preferredRoute,
          preferredRoute.coordinates,
          handleOffRouteRecalculate,
          true
        );
      }

      return topThreeRoutes;
    } catch (error) {
      Logger.error('MapScreen', 'Error calculating routes', error);
      return [];
    } finally {
      setIsCalculatingRoute(false);
    }
  };

  const detectIncidents = (coordinates: number[][]): string[] => {
    const seenRadarIds = new Set<string>();
    const incidents: string[] = [];
    const currentRadars = radarsRef.current;
    coordinates.forEach((coord) => {
      currentRadars.forEach((radar) => {
        if (seenRadarIds.has(radar.id)) return;
        const distance = haversine(
          { latitude: coord[1], longitude: coord[0] },
          { latitude: radar.latitude, longitude: radar.longitude }
        );
        if (distance < 100) {
          seenRadarIds.add(radar.id);
          if (radar.type === 'RADAR') {
            incidents.push(`⚠️ Radar ${radar.speedLimit} km/h`);
          } else {
            incidents.push(`🚔 Control policial`);
          }
        }
      });
    });
    return incidents;
  };

  const stopNavigation = useCallback((options?: { keepArrivalBanner?: boolean }) => {
    drivingSimulationService.stopSimulation();
    setIsSimulationActive(false);
    isSimulationActiveRef.current = false;
    setIsNavigating(false);
    isNavigatingRef.current = false;
    setIsRouteOverview(false);
    setCamera3DMode(false);
    camera3DModeRef.current = false;
    setSelectedLocation(null);
    setShowFullDetailSheet(false);
    setSelectedRoute(null);
    selectedRouteRef.current = null;
    setRoutes([]);
    setWaypoints([]);
    waypointsRef.current = [];
    activeDestinationRef.current = null;
    setNavProgress(null);
    navProgressRef.current = null;
    sectionRadarTracker.reset();
    setSectionRadarStatus(null);
    setAlertedRadars(new Set());
    setActiveClearanceHazard(null);
    setTachographStatus(null);
    setNavStartTime(0);
    setControlBanner(null);
    setRadarBanner(null);
    CockpitNightModeService.setTunnelState(false);
    setIsAwayFromUser(false);
    isAwayFromUserRef.current = false;
    currentSpeedLimitRef.current = null;
    setCurrentSpeedLimit(null);
    if (!options?.keepArrivalBanner) {
      setArrivedDestination(null);
    }

    // Restaurar perspectiva 2D aérea hacia el norte
    cameraRef.current?.setCamera({
      pitch: 0,
      heading: 0,
      zoomLevel: 14,
      animationDuration: 600,
    });
  }, []);

  const handleArrivalReached = useCallback(() => {
    if (!isNavigatingRef.current) return;
    const dest = activeDestinationRef.current || selectedLocationRef.current;
    const destName = dest?.name || 'tu destino';
    const destLocation =
      dest && 'location' in dest && dest.location
        ? dest.location
        : selectedLocationRef.current || null;
    setArrivedDestination({
      name: destName,
      location: destLocation,
    });
    stopNavigation({ keepArrivalBanner: true });
  }, [stopNavigation]);

  arrivalReachedRef.current = handleArrivalReached;

  const startNavigation = (route: Route) => {
    setArrivedDestination(null);
    setSelectedRoute(route);
    selectedRouteRef.current = route;
    setIsNavigating(true);
    isNavigatingRef.current = true;
    setIsRouteOverview(false);
    setShowFullDetailSheet(false);
    setAlertedRadars(new Set());
    const startTime = Date.now();
    setNavStartTime(startTime);
    navStartTimeRef.current = startTime;
    if (profileModeRef.current === 'truck' && drivingPrefsRef.current.tachographWarningsEnabled) {
      setTachographStatus(VehicleRoutingService.calculateTachographStatus(startTime));
    }

    const curLoc = currentLocationRef.current;
    const startLat = curLoc?.latitude || (route.coordinates[0]?.latitude ?? 40.0);
    const startLng = curLoc?.longitude || (route.coordinates[0]?.longitude ?? -3.5);

    const destCoord = route.coordinates[route.coordinates.length - 1];
    if (!activeDestinationRef.current) {
      const selLoc = selectedLocationRef.current;
      const mPt = markedPointRef.current;
      if (selLoc) {
        activeDestinationRef.current = {
          latitude: selLoc.latitude,
          longitude: selLoc.longitude,
          name: selLoc.name,
          category: selLoc.category,
          location: selLoc,
        };
      } else if (mPt) {
        activeDestinationRef.current = {
          latitude: mPt.latitude,
          longitude: mPt.longitude,
          name: mPt.name,
          category: mPt.category,
        };
      } else if (destCoord) {
        activeDestinationRef.current = {
          latitude: destCoord.latitude,
          longitude: destCoord.longitude,
          name: route.name || 'Destino en ruta',
        };
      }
    }

    // Inicializar motor turn-by-turn (OSRM o Valhalla) con pasos e instrucciones de voz
    navigationEngine.initializeRoute(
      route.rawRoute || route,
      route.coordinates,
      handleOffRouteRecalculate
    );

    const initialProg = navigationEngine.updateLocation(
      startLat,
      startLng,
      curLoc?.speed || 0,
      curLoc?.heading
    );
    navProgressRef.current = initialProg;
    setNavProgress(initialProg);

    const initialBearing = initialProg.snappedPosition?.bearing ?? curLoc?.heading ?? 0;
    const lookAheadCenter = projectLookAhead(
      initialProg.snappedPosition.latitude,
      initialProg.snappedPosition.longitude,
      initialBearing,
      85
    );

    // Activar modo cámara de cabina 3D (pitch: 60) con Look-Ahead
    setCamera3DMode(true);
    camera3DModeRef.current = true;
    setIsAwayFromUser(false);
    isAwayFromUserRef.current = false;
    cameraRef.current?.setCamera({
      centerCoordinate: lookAheadCenter,
      zoomLevel: 18.2,
      pitch: 60,
      heading: initialBearing,
      animationDuration: 800,
    });

    const activeDest = activeDestinationRef.current;
    routeHistoryService.recordRoute({
      destinationName: activeDest?.name || route.name || 'Ruta de Navegación',
      destinationCategory: activeDest?.category || 'RUTA',
      fromLat: startLat,
      fromLng: startLng,
      toLat: activeDest?.latitude ?? destCoord?.latitude ?? startLat,
      toLng: activeDest?.longitude ?? destCoord?.longitude ?? startLng,
      distanceMeters: route.distance || 0,
      durationSeconds: route.duration || 0,
      routeName: route.name,
      vehicleMode: profileModeRef.current,
      vehicleCursor: selectedCursor,
    });

    Logger.info('MapScreen', `NAV START: ${activeDest?.name || route.name}`);
  };

  const handleStartRouteWithChecklist = useCallback(async (targetRoute: Route) => {
    try {
      const skip = await AsyncStorage.getItem(SKIP_CHECKLIST_STORAGE_KEY);
      if (skip === 'true') {
        startNavigation(targetRoute);
        return;
      }
    } catch {}
    setPendingNavigationRoute(targetRoute);
    setShowPreDepartureChecklist(true);
  }, []);

  startRouteWithChecklistRef.current = handleStartRouteWithChecklist;

  const handleDownloadOfflineTripPack = useCallback(async () => {
    const selLoc = selectedLocationRef.current;
    const curLoc = currentLocationRef.current;
    if (!selLoc) return;
    setIsSavingOfflinePack(true);
    try {
      const fromLng = curLoc?.longitude;
      const fromLat = curLoc?.latitude;
      const res = await OfflineTripPackService.downloadTripPack({
        tripId: selLoc.id,
        name: selLoc.name,
        destinationCoords: [selLoc.longitude, selLoc.latitude],
        originCoords: fromLng && fromLat ? [fromLng, fromLat] : undefined,
      });
      setIsSavingOfflinePack(false);
      if (res.success) {
        setIsTripSavedOffline(true);
        Alert.alert(
          '💾 Pack Desconexión Listo',
          `Se han empaquetado y guardado en tu memoria local:\n\n• ${res.spotsCount} áreas y puntos de servicio\n• ${res.hazardsCount} alertas de gálibo crítico\n• Tamaño: ${res.sizeKb} KB\n\nPuedes navegar sin cobertura ni datos.`
        );
      } else {
        Alert.alert('Aviso', 'No se ha podido empaquetar el trayecto offline.');
      }
    } catch (err) {
      setIsSavingOfflinePack(false);
      Alert.alert('Error', 'Ocurrió un error guardando el pack offline.');
    }
  }, []);

  const handleAddQuickWaypoint = useCallback(async (point: { name: string; latitude: number; longitude: number; category: string }) => {
    setShowQuickWaypointModal(false);
    AudioAlertService.speak(`Añadiendo parada: ${point.name}`, 'add_waypoint', 2000, 'nav');
    const curLoc = currentLocationRef.current;
    const fromLat = curLoc?.latitude || DEFAULT_CENTER[1];
    const fromLng = curLoc?.longitude || DEFAULT_CENTER[0];
    const existingDest = activeDestinationRef.current || selectedLocationRef.current;

    if (existingDest) {
      const newWaypoint: RouteWaypoint = {
        id: `wp_${Date.now()}`,
        name: point.name,
        latitude: point.latitude,
        longitude: point.longitude,
        category: point.category,
      };
      const nextWaypoints = [...waypointsRef.current, newWaypoint];
      waypointsRef.current = nextWaypoints;
      setWaypoints(nextWaypoints);

      const calcs = await calculateRoutes(
        fromLat,
        fromLng,
        existingDest.latitude,
        existingDest.longitude,
        false,
        false,
        nextWaypoints
      );
      if (calcs && calcs.length > 0 && !isNavigatingRef.current) {
        startNavigation(calcs[0]);
      }
    } else {
      const destLoc: Location = {
        id: `quick_stop_${Date.now()}`,
        name: point.name,
        latitude: point.latitude,
        longitude: point.longitude,
        category: point.category,
        address: 'Parada añadida por Copiloto',
      };
      activeDestinationRef.current = {
        latitude: point.latitude,
        longitude: point.longitude,
        name: point.name,
        category: point.category,
        location: destLoc,
      };
      setSelectedLocation(destLoc);
      const calcs = await calculateRoutes(fromLat, fromLng, point.latitude, point.longitude, false, false, []);
      if (calcs && calcs.length > 0) {
        startNavigation(calcs[0]);
      }
    }
  }, []);

  const buildDemoFallbackRoute = (): Route => {
    const demoCoords = drivingSimulationService.getDefaultDemoRoute();
    let totalDist = 0;
    for (let i = 1; i < demoCoords.length; i++) {
      totalDist += haversine(demoCoords[i - 1], demoCoords[i]);
    }
    const estDur = Math.round(totalDist / (72 / 3.6));
    const midIdx = Math.floor(demoCoords.length / 2);
    const lastIdx = demoCoords.length - 1;
    return {
      id: 'route-demo-cabo-de-gata',
      name: '🏕️ Demo Costa Cabo de Gata',
      subtitle: 'Ruta escénica costera 3D',
      badge: 'Demo 3D',
      coordinates: demoCoords,
      distance: totalDist,
      duration: estDur,
      incidents: [],
      type: 'fastest',
      rawRoute: {
        distance: totalDist,
        duration: estDur,
        coordinates: demoCoords,
        legs: [
          {
            steps: [
              {
                name: 'Carretera Parque Natural Cabo de Gata',
                distance: totalDist * 0.5,
                duration: estDur * 0.5,
                maneuver: {
                  type: 'depart',
                  modifier: 'straight',
                  location: [demoCoords[0].longitude, demoCoords[0].latitude],
                  bearing_before: 45,
                  bearing_after: 45,
                },
              },
              {
                name: 'AL-3115 hacia Mirador Costero',
                distance: totalDist * 0.5,
                duration: estDur * 0.5,
                maneuver: {
                  type: 'turn',
                  modifier: 'slight right',
                  location: [demoCoords[midIdx].longitude, demoCoords[midIdx].latitude],
                  bearing_before: 45,
                  bearing_after: 55,
                },
              },
              {
                name: 'Cala de Enmedio',
                distance: 0,
                duration: 0,
                maneuver: {
                  type: 'arrive',
                  modifier: 'straight',
                  location: [demoCoords[lastIdx].longitude, demoCoords[lastIdx].latitude],
                  bearing_before: 55,
                  bearing_after: 55,
                },
              },
            ],
          },
        ],
      },
    };
  };

  const handleStartDemoSimulation = useCallback(async (route?: Route) => {
    setShowFullDetailSheet(false);
    setArrivedDestination(null);

    let activeDemoRoute = route;
    if (!activeDemoRoute || activeDemoRoute.coordinates.length < 2) {
      const demoCoords = drivingSimulationService.getDefaultDemoRoute();
      const startPt = demoCoords[0];
      const endPt = demoCoords[demoCoords.length - 1];
      activeDestinationRef.current = {
        latitude: endPt.latitude,
        longitude: endPt.longitude,
        name: 'Cala Salvaje • Cabo de Gata',
      };
      // Intentar calcular ruta real de carretera para la demo; si falla, usar polilínea escénica
      const calculated = await calculateRoutes(
        startPt.latitude,
        startPt.longitude,
        endPt.latitude,
        endPt.longitude,
        false,
        false,
        []
      );
      activeDemoRoute = calculated && calculated.length > 0 ? calculated[0] : buildDemoFallbackRoute();
    }

    setRoutes([activeDemoRoute]);
    setSelectedRoute(activeDemoRoute);
    selectedRouteRef.current = activeDemoRoute;
    setIsSimulationActive(true);
    isSimulationActiveRef.current = true;
    setIsNavigating(true);
    isNavigatingRef.current = true;
    setIsRouteOverview(false);
    setCamera3DMode(true);
    camera3DModeRef.current = true;
    setIsAwayFromUser(false);
    isAwayFromUserRef.current = false;

    const endCoord = activeDemoRoute.coordinates[activeDemoRoute.coordinates.length - 1];
    if (!activeDestinationRef.current && endCoord) {
      activeDestinationRef.current = {
        latitude: endCoord.latitude,
        longitude: endCoord.longitude,
        name: activeDemoRoute.name || 'Destino Demo 3D',
      };
    }

    navigationEngine.initializeRoute(
      activeDemoRoute.rawRoute || activeDemoRoute,
      activeDemoRoute.coordinates,
      handleOffRouteRecalculate
    );

    AudioAlertService.speak('Iniciando simulación de conducción 3D', 'sim_start', 2000, 'nav');

    let lastDemoAlertCheck = 0;
    drivingSimulationService.startSimulation(
      activeDemoRoute.coordinates,
      (simPos) => {
        const speedKmH = simPos.speed * 3.6;
        lastStableHeading.current = simPos.heading;
        const simLoc = {
          latitude: simPos.latitude,
          longitude: simPos.longitude,
          speed: simPos.speed,
          heading: simPos.heading,
        };
        currentLocationRef.current = simLoc;
        setCurrentLocation(simLoc);

        const nowMs = Date.now();
        if (nowMs - lastDemoAlertCheck >= 1500) {
          lastDemoAlertCheck = nowMs;
          checkForAlerts(simPos.latitude, simPos.longitude, simPos.speed);
          checkForCommunityAlerts(simPos.latitude, simPos.longitude);
        }

        const prog = navigationEngine.updateLocation(
          simPos.latitude,
          simPos.longitude,
          simPos.speed,
          simPos.heading
        );
        navProgressRef.current = prog;
        setNavProgress(prog);

        const sStatus = sectionRadarTracker.updatePosition(
          simPos.latitude,
          simPos.longitude,
          simPos.speed
        );
        setSectionRadarStatus(sStatus);
        updateSpeedLimitForPosition(simPos.latitude, simPos.longitude, sStatus);

        if (prog.isDestinationReached) {
          arrivalReachedRef.current();
          return;
        }

        const activeDistanceToTurn = prog.distanceToTurnMeters;
        const activeBearing = prog.snappedPosition.bearing;
        const activeLat = prog.snappedPosition.latitude;
        const activeLng = prog.snappedPosition.longitude;

        if (!isAwayFromUserRef.current) {
          const is3D = camera3DModeRef.current;
          const adaptiveCam = calculateSpeedAdaptiveCamera(speedKmH, activeDistanceToTurn);
          const targetCenter: [number, number] = is3D
            ? projectLookAhead(activeLat, activeLng, activeBearing, 85)
            : [activeLng, activeLat];

          cameraRef.current?.setCamera({
            centerCoordinate: targetCenter,
            zoomLevel: is3D ? adaptiveCam.zoom : 15.5,
            pitch: is3D ? adaptiveCam.pitch : 0,
            heading: is3D ? activeBearing : 0,
            animationDuration: 340,
          });
        }
      },
      () => {
        if (isNavigatingRef.current) {
          arrivalReachedRef.current();
        } else {
          setIsSimulationActive(false);
          isSimulationActiveRef.current = false;
        }
      }
    );
  }, [handleOffRouteRecalculate, updateSpeedLimitForPosition]);

  const handleStopDemoSimulation = useCallback(() => {
    stopNavigation();
    AudioAlertService.speak('Simulación detenida');
  }, [stopNavigation]);

  // Interceptar pulsación larga libre en cualquier lugar del mapa
  const handleMapLongPress = useCallback(async (feature: any) => {
    try {
      const coords = feature?.geometry?.coordinates || feature?.coordinates;
      if (!coords || coords.length < 2) return;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (isNaN(lng) || isNaN(lat)) return;

      try {
        Vibration.vibrate([0, 50, 40, 50]);
      } catch {}

      const pointId = `custom_pt_${Date.now()}`;
      const defaultName = `Punto GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

      const newPoint: MarkedPointItem = {
        id: pointId,
        latitude: lat,
        longitude: lng,
        name: defaultName,
        address: `Coordenadas: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        category: 'PUNTO_PERSONALIZADO',
      };

      setMarkedPoint(newPoint);
      setSelectedLocation(null);
      setArrivedDestination(null);
      waypointsRef.current = [];
      setWaypoints([]);
      activeDestinationRef.current = {
        latitude: lat,
        longitude: lng,
        name: defaultName,
        category: 'PUNTO_PERSONALIZADO',
      };

      const favStored = await AsyncStorage.getItem('@campersites_favorites');
      if (favStored) {
        const favIds: string[] = JSON.parse(favStored);
        setIsMarkedPointFavorite(favIds.includes(newPoint.id));
      } else {
        setIsMarkedPointFavorite(false);
      }

      cameraRef.current?.setCamera({
        centerCoordinate: [lng, lat],
        animationDuration: 450,
      });

      AudioAlertService.speak('Punto marcado en el mapa');

      const curLoc = currentLocationRef.current;
      const fromLat = curLoc?.latitude || DEFAULT_CENTER[1];
      const fromLng = curLoc?.longitude || DEFAULT_CENTER[0];
      calculateRoutes(fromLat, fromLng, lat, lng, false, false, []);
    } catch (err) {
      Logger.error('MapScreen', 'Error en handleMapLongPress', err);
    }
  }, []);

  // Guardar o retirar punto marcado de favoritos
  const handleToggleMarkedPointFavorite = useCallback(async (point: MarkedPointItem) => {
    try {
      const favStored = await AsyncStorage.getItem('@campersites_favorites');
      let favIds: string[] = favStored ? JSON.parse(favStored) : [];

      const customStored = await AsyncStorage.getItem('@campersites_custom_locations');
      let customLocs: any[] = customStored ? JSON.parse(customStored) : [];

      const isFav = favIds.includes(point.id);

      if (isFav) {
        favIds = favIds.filter(id => id !== point.id);
        customLocs = customLocs.filter(c => c.id !== point.id);
        setIsMarkedPointFavorite(false);
        AudioAlertService.speak('Punto quitado de favoritos');
      } else {
        favIds.push(point.id);
        const customObj = {
          id: point.id,
          name: point.name,
          latitude: point.latitude,
          longitude: point.longitude,
          category: 'PUNTO_PERSONALIZADO',
          city: 'Coordenadas GPS',
          province: 'Ubicación Propia',
          has_water: false,
          has_electricity: false,
          price: 0,
          description: `Punto personalizado en mapa (${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)})`,
        };
        customLocs = customLocs.filter(c => c.id !== point.id);
        customLocs.push(customObj);
        setIsMarkedPointFavorite(true);
        try {
          Vibration.vibrate([0, 80]);
        } catch {}
        AudioAlertService.speak('Punto guardado en tus favoritos');
        Alert.alert('⭐ Guardado en Favoritos', `"${point.name}" se ha añadido a tu lista de favoritos.`);
      }

      await AsyncStorage.setItem('@campersites_favorites', JSON.stringify(favIds));
      await AsyncStorage.setItem('@campersites_custom_locations', JSON.stringify(customLocs));
      setSavedCustomPoints(customLocs);
    } catch (err) {
      Logger.error('MapScreen', 'Error toggling marked point favorite', err);
    }
  }, []);

  // Calcular varias rutas alternativas hacia el punto marcado
  const handleCalculateRoutesForMarkedPoint = useCallback(async (point: MarkedPointItem) => {
    const curLoc = currentLocationRef.current;
    const fromLat = curLoc?.latitude || DEFAULT_CENTER[1];
    const fromLng = curLoc?.longitude || DEFAULT_CENTER[0];
    activeDestinationRef.current = {
      latitude: point.latitude,
      longitude: point.longitude,
      name: point.name,
      category: point.category,
    };

    AudioAlertService.speak(`Calculando varias rutas hacia ${point.name}`, 'calc_marked', 2000, 'nav');
    await calculateRoutes(
      fromLat,
      fromLng,
      point.latitude,
      point.longitude,
      false,
      false,
      []
    );
  }, []);

  // Iniciar navegación directa inmediata hacia el punto marcado
  const handleStartDirectRouteForMarkedPoint = useCallback(async (point: MarkedPointItem) => {
    const curLoc = currentLocationRef.current;
    const fromLat = curLoc?.latitude || DEFAULT_CENTER[1];
    const fromLng = curLoc?.longitude || DEFAULT_CENTER[0];
    activeDestinationRef.current = {
      latitude: point.latitude,
      longitude: point.longitude,
      name: point.name,
      category: point.category,
    };
    waypointsRef.current = [];
    setWaypoints([]);

    AudioAlertService.speak(`Iniciando ruta hacia ${point.name}`, 'start_marked', 2000, 'nav');
    const calcRoutes = await calculateRoutes(
      fromLat,
      fromLng,
      point.latitude,
      point.longitude,
      false,
      false,
      []
    );

    if (calcRoutes && calcRoutes.length > 0) {
      startNavigation(calcRoutes[0]);
      setMarkedPoint(null);
    }
  }, []);

  // Renombrar punto marcado
  const handleUpdatePointName = useCallback(async (point: MarkedPointItem, newName: string) => {
    const updated = { ...point, name: newName };
    setMarkedPoint(updated);

    try {
      const customStored = await AsyncStorage.getItem('@campersites_custom_locations');
      if (customStored) {
        const customLocs: any[] = JSON.parse(customStored);
        const idx = customLocs.findIndex(c => c.id === point.id);
        if (idx !== -1) {
          customLocs[idx].name = newName;
          await AsyncStorage.setItem('@campersites_custom_locations', JSON.stringify(customLocs));
          setSavedCustomPoints(customLocs);
        }
      }
    } catch {}
  }, []);

  const toggleCameraMode = () => {
    const nextMode = !camera3DMode;
    const curLoc = currentLocationRef.current;
    setCamera3DMode(nextMode);
    camera3DModeRef.current = nextMode;
    setIsRouteOverview(false);
    if (nextMode) {
      const activeBearing = navProgressRef.current?.snappedPosition.bearing || curLoc?.heading || 0;
      const targetCenter = curLoc
        ? projectLookAhead(curLoc.latitude, curLoc.longitude, activeBearing, 85)
        : DEFAULT_CENTER;
      cameraRef.current?.setCamera({
        pitch: 60,
        zoomLevel: 17.8,
        heading: activeBearing,
        centerCoordinate: targetCenter,
        animationDuration: 600,
      });
    } else {
      cameraRef.current?.setCamera({
        pitch: 0,
        heading: 0,
        zoomLevel: 15,
        centerCoordinate: curLoc
          ? [curLoc.longitude, curLoc.latitude]
          : DEFAULT_CENTER,
        animationDuration: 600,
      });
    }
  };

  const verifyRadar = async (stillThere: boolean) => {
    const targetRadar = radarBanner?.radar || radarToVerify;
    if (!targetRadar) return;
    try {
      const curLoc = currentLocationRef.current;
      const { data, error } = await supabase.rpc('submit_radar_report', {
        p_radar_id: targetRadar.id,
        p_still_there: stillThere,
        p_latitude: curLoc?.latitude ?? null,
        p_longitude: curLoc?.longitude ?? null,
      });

      if (error) throw error;

      const result = data as {
        ok: boolean;
        error?: string;
        geo_verified?: boolean;
        distance_m?: number;
      };

      if (!result.ok) {
        const msgs: Record<string, string> = {
          AUTH_REQUIRED: 'Inicia sesión para reportar radares.',
          RATE_LIMIT_EXCEEDED: 'Límite diario alcanzado (20/día).',
          ALREADY_VOTED_TODAY: 'Ya votaste este radar hoy.',
          RADAR_NOT_FOUND: 'Radar no encontrado.',
        };
        setRadarBanner({ radar: targetRadar, feedback: msgs[result.error || ''] || 'No se pudo enviar.' });
      } else {
        if (!stillThere) {
          setRadars(prev => prev.filter(r => r.id !== targetRadar.id));
        }
        setRadarBanner({
          radar: targetRadar,
          feedback: stillThere
            ? '✓ Gracias, radar confirmado'
            : '✓ Reportado como retirado',
        });
      }
    } catch {
      setRadarBanner({ radar: targetRadar, feedback: 'Sin conexión para enviar voto' });
    }
    setShowRadarVerification(false);
    setRadarToVerify(null);
    if (radarBannerTimerRef.current) clearTimeout(radarBannerTimerRef.current);
    radarBannerTimerRef.current = setTimeout(() => {
      setRadarBanner(null);
    }, 2500);
  };

  // Manejar movimiento del mapa para recargar locations según el encuadre (viewport)
  const handleRegionDidChange = useCallback(async (feature: any) => {
    const isUserGesture = feature?.properties?.isUserInteraction === true;
    const center = feature?.geometry?.coordinates;
    const curLoc = currentLocationRef.current;
    if (center && Array.isArray(center) && center.length === 2) {
      currentMapCenterRef.current = [center[0], center[1]];
      // Bajar umbral de desvío manual a 45m para detectar paneo a nivel de calle
      if (isUserGesture && curLoc) {
        const distFromUser = haversine(
          { latitude: center[1], longitude: center[0] },
          { latitude: curLoc.latitude, longitude: curLoc.longitude }
        );
        if (distFromUser > 45) {
          setIsAwayFromUser(true);
          isAwayFromUserRef.current = true;
        }
      }
    }

    if (isNavigatingRef.current) return;

    try {
      let bounds = feature?.properties?.visibleBounds;
      if (!bounds && mapRef.current?.getVisibleBounds) {
        bounds = await mapRef.current.getVisibleBounds();
      }

      if (bounds && Array.isArray(bounds) && bounds.length === 2) {
        const lng1 = bounds[0][0];
        const lat1 = bounds[0][1];
        const lng2 = bounds[1][0];
        const lat2 = bounds[1][1];
        const minLat = Math.min(lat1, lat2);
        const maxLat = Math.max(lat1, lat2);
        const minLng = Math.min(lng1, lng2);
        const maxLng = Math.max(lng1, lng2);

        if (maxLat - minLat <= 6.0 && maxLng - minLng <= 7.0) {
          fetchLocationsInBounds(minLat, maxLat, minLng, maxLng);
          return;
        }
      }
    } catch (e) {}

    if (lastFetchCenter.current && center) {
      const dist = haversine(
        { latitude: center[1], longitude: center[0] },
        { latitude: lastFetchCenter.current.lat, longitude: lastFetchCenter.current.lng },
      );
      if (dist > 15000) {
        fetchLocations(center[1], center[0]);
      }
    }
  }, []);

  // Generar GeoJSON memoizado para la ruta seleccionada con metadatos de gálibo
  const routeGeoJSON = useMemo(() => {
    if (!selectedRoute) return null;
    return {
      type: 'FeatureCollection' as const,
      features: [{
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: selectedRoute.coordinates.map(c => [c.longitude, c.latitude]),
        },
        properties: {
          id: selectedRoute.id || 'selected-route',
          hasClearanceHazard: !!selectedRoute.clearanceHazard,
        },
      }],
    };
  }, [selectedRoute]);

  // GeoJSON para rutas alternativas con identificadores para selección táctil en mapa
  const altRoutesGeoJSON = useMemo(() => {
    const alts = routes.filter(r => r !== selectedRoute);
    if (alts.length === 0) return null;

    return {
      type: 'FeatureCollection' as const,
      features: alts.map((route, index) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: route.coordinates.map(c => [c.longitude, c.latitude]),
        },
        properties: {
          routeId: route.id || `alt-route-${index}`,
          routeIndex: routes.indexOf(route),
        },
      })),
    };
  }, [routes, selectedRoute]);

  // Manejador de selección táctil directa sobre el trazado de rutas alternativas en el mapa
  const handleAltRoutePress = useCallback((event: any) => {
    const clickedFeature = event?.features?.[0];
    if (!clickedFeature) return;

    const rId = clickedFeature.properties?.routeId;
    const rIdx = clickedFeature.properties?.routeIndex;

    const matchedRoute = routes.find(r => r.id && r.id === rId) ??
      (typeof rIdx === 'number' && routes[rIdx] ? routes[rIdx] : null);

    if (matchedRoute && matchedRoute !== selectedRoute) {
      setSelectedRoute(matchedRoute);
    }
  }, [routes, selectedRoute]);

  // Badges flotantes para TODAS las rutas (hasta 3) en puntos divergentes sin solapamiento
  const routeMapBadges = useMemo(() => {
    if (isNavigating || !selectedRoute || routes.length === 0) return [];

    const activeDuration = selectedRoute.duration || 0;
    const pickDivergentPoint = (targetRoute: Route, others: Route[]) => {
      const coords = targetRoute.coordinates;
      if (!coords || coords.length < 2) return null;
      if (others.length === 0) {
        const mid = coords[Math.floor(coords.length * 0.5)];
        return [mid.longitude, mid.latitude] as [number, number];
      }

      const startIdx = Math.max(1, Math.floor(coords.length * 0.2));
      const endIdx = Math.min(coords.length - 2, Math.floor(coords.length * 0.8));
      const step = Math.max(1, Math.floor((endIdx - startIdx) / 14));

      let bestCoord = coords[Math.floor(coords.length * 0.5)];
      let bestScore = -1;

      for (let i = startIdx; i <= endIdx; i += step) {
        const pt = coords[i];
        let minDistToOthers = Infinity;

        for (const other of others) {
          if (!other.coordinates || other.coordinates.length === 0) continue;
          const oStep = Math.max(1, Math.floor(other.coordinates.length / 24));
          for (let j = 0; j < other.coordinates.length; j += oStep) {
            const d = haversine(pt, other.coordinates[j]);
            if (d < minDistToOthers) minDistToOthers = d;
          }
        }

        if (minDistToOthers > bestScore) {
          bestScore = minDistToOthers;
          bestCoord = pt;
        }
      }

      return [bestCoord.longitude, bestCoord.latitude] as [number, number];
    };

    return routes
      .filter((r) => r.coordinates && r.coordinates.length > 1)
      .map((route, index) => {
        const isSelected = route === selectedRoute;
        const others = routes.filter((r) => r !== route);
        const coordinate = pickDivergentPoint(route, others);
        if (!coordinate) return null;

        const mins = Math.max(1, Math.round(route.duration / 60));
        const diffMin = Math.round((route.duration - activeDuration) / 60);

        let label = `${mins} min`;
        if (!isSelected) {
          if (diffMin > 0) label = `+${diffMin} min`;
          else if (diffMin < 0) label = `${diffMin} min`;
          else label = 'Mismo tiempo';
        }

        return {
          id: route.id || `route-badge-${index}`,
          route,
          isSelected,
          coordinate,
          label,
          hasClearanceHazard: !!route.clearanceHazard,
          hazardHeight: route.clearanceHazard?.hazard.maxAllowedHeight,
        };
      })
      .filter(Boolean) as Array<{
      id: string;
      route: Route;
      isSelected: boolean;
      coordinate: [number, number];
      label: string;
      hasClearanceHazard: boolean;
      hazardHeight?: number;
    }>;
  }, [routes, selectedRoute, isNavigating]);

  // Detección de peligro de gálibo activo en la ruta actual o en proximidad
  const displayedClearanceHazard = useMemo(() => {
    return selectedRoute?.clearanceHazard?.hazard || activeClearanceHazard?.hazard || null;
  }, [selectedRoute?.clearanceHazard, activeClearanceHazard]);

  const hasActiveAdvancedFilters = useMemo(
    () =>
      advancedFilterCriteria.categories.length > 0 ||
      advancedFilterCriteria.requireWater ||
      advancedFilterCriteria.requireElectricity ||
      advancedFilterCriteria.requireWasteDump ||
      advancedFilterCriteria.onlyFree ||
      advancedFilterCriteria.onlyLargeVehicles ||
      advancedFilterCriteria.minRating > 0,
    [advancedFilterCriteria]
  );

  // Carga bajo demanda de servicios reales OSM (Fuentes/Agua, Gasolineras, Supermercados, Campers) solo al activar un filtro
  useEffect(() => {
    if (activeFilterId === 'clean' || activeFilterId === 'radars' || !OverpassPoiService.isSupportedFilter(activeFilterId)) {
      setOnDemandServicePois([]);
      setIsLoadingFilterPois(false);
      return;
    }

    let cancelled = false;
    const centerLat =
      currentMapCenterRef.current?.[1] ||
      currentLocationRef.current?.latitude ||
      DEFAULT_CENTER[1];
    const centerLng =
      currentMapCenterRef.current?.[0] ||
      currentLocationRef.current?.longitude ||
      DEFAULT_CENTER[0];

    setIsLoadingFilterPois(true);
    OverpassPoiService.fetchServicePois(activeFilterId, centerLat, centerLng)
      .then((pois) => {
        if (!cancelled) {
          setOnDemandServicePois(pois as Location[]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingFilterPois(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeFilterId]);

  // Filtrar ubicaciones: mapa limpio por defecto salvo filtro activo o criterios avanzados
  const filteredLocations = useMemo(() => {
    if (activeFilterId === 'clean' && !hasActiveAdvancedFilters) {
      return [];
    }

    // En modo foco Radares DGT, ocultar spots para destacar los radares claramente
    if (activeFilterId === 'radars') {
      return [];
    }

    // Combinar base local/Supabase con POIs bajo demanda de OSM sin duplicados cercanos
    const merged: Location[] = [...locations];
    if (onDemandServicePois.length > 0) {
      for (const poi of onDemandServicePois) {
        const alreadyExists = merged.some(
          (existing) =>
            existing.id === poi.id ||
            (Math.abs(existing.latitude - poi.latitude) < 0.00025 &&
              Math.abs(existing.longitude - poi.longitude) < 0.00025)
        );
        if (!alreadyExists) {
          merged.push(poi);
        }
      }
    }

    let result = merged;

    // 1. Filtros avanzados tipo Park4Night
    if (advancedFilterCriteria.categories.length > 0) {
      result = result.filter(loc => advancedFilterCriteria.categories.includes(loc.category));
    }
    if (advancedFilterCriteria.requireWater) {
      result = result.filter(
        loc =>
          (loc as any).has_water === true ||
          loc.category === 'LLENADO_AGUA' ||
          loc.category === 'FUENTE_AGUA' ||
          loc.category === 'AREA_SERVICIOS'
      );
    }
    if (advancedFilterCriteria.requireElectricity) {
      result = result.filter(loc => (loc as any).has_electricity === true);
    }
    if (advancedFilterCriteria.requireWasteDump) {
      result = result.filter(
        loc =>
          (loc as any).has_waste_dump === true ||
          loc.category === 'VACIADO_AGUAS' ||
          loc.category === 'AREA_SERVICIOS'
      );
    }
    if (advancedFilterCriteria.onlyFree) {
      result = result.filter(loc => {
        const price = (loc as any).price;
        if (typeof price === 'number') return price === 0;
        return (
          loc.category === 'PERNOCTA_LIBRE' ||
          loc.category === 'PARKING_PERMITIDO' ||
          loc.category === 'FUENTE_AGUA' ||
          loc.category === 'LLENADO_AGUA' ||
          loc.category === 'MIRADOR' ||
          loc.category === 'PLAYA'
        );
      });
    }
    if (advancedFilterCriteria.onlyLargeVehicles) {
      result = result.filter(loc =>
        (loc as any).suitable_for_large_vehicles === true ||
        Number((loc as any).max_length || 0) >= 7.5 ||
        loc.category === 'AREA_SERVICIOS' ||
        loc.category === 'GASOLINERA_GLP'
      );
    }
    if (advancedFilterCriteria.minRating > 0) {
      result = result.filter(loc => Number((loc as any).rating || 0) >= advancedFilterCriteria.minRating);
    }

    // 2. Filtro rápido de cabina explícito
    if (advancedFilterCriteria.categories.length === 0 && activeFilterId !== 'all' && activeFilterId !== 'clean') {
      const qFilter = QUICK_FILTERS.find(f => f.id === activeFilterId);
      if (qFilter && qFilter.categories.length > 0) {
        result = result.filter(loc => {
          if (qFilter.categories.includes(loc.category)) return true;
          if (activeFilterId === 'water' && (loc as any).has_water === true) return true;
          return false;
        });
      }
      return result;
    }

    // 3. Perfil de vehículo solo al mostrar "Ver Todos"
    const allowed = VehicleRoutingService.getCategoriesForMode(profileMode);
    if (!allowed || allowed.length === 0) return result;
    return result.filter(loc => allowed.includes(loc.category));
  }, [locations, onDemandServicePois, activeFilterId, hasActiveAdvancedFilters, profileMode, advancedFilterCriteria]);

  const activePoiCircleColor = useMemo(() => {
    if (activeFilterId === 'clean' || activeFilterId === 'all') {
      return '#0284C7';
    }
    return QUICK_FILTERS.find((f) => f.id === activeFilterId)?.color || '#0284C7';
  }, [activeFilterId]);

  // GeoJSON agrupado en GPU (Clustering nativo MapLibre) para evitar apelotonamiento de pines
  const locationsGeoJSON = useMemo(() => {
    return {
      type: 'FeatureCollection' as const,
      features: filteredLocations.map((loc) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [loc.longitude, loc.latitude],
        },
        properties: {
          id: loc.id,
          name: loc.name,
          category: loc.category,
          color: getMarkerConfig(loc.category).color,
        },
      })),
    };
  }, [filteredLocations]);

  const handleLocationFeaturePress = useCallback(
    async (event: any) => {
      const feature = event?.features?.[0];
      if (!feature) return;

      if (feature.properties?.point_count) {
        const coords = feature.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length === 2) {
          let baseZoom = cameraZoomRef.current;
          try {
            const z = await mapRef.current?.getZoom?.();
            if (typeof z === 'number' && !isNaN(z)) baseZoom = z;
          } catch {}
          const nextZoom = Math.min(16, baseZoom + 2.5);
          cameraZoomRef.current = nextZoom;
          setCameraZoom(nextZoom);
          cameraRef.current?.setCamera({
            centerCoordinate: [coords[0], coords[1]],
            zoomLevel: nextZoom,
            animationDuration: 450,
          });
        }
        return;
      }

      const locId = feature.properties?.id;
      const location =
        filteredLocations.find((l) => l.id === locId) ||
        locations.find((l) => l.id === locId);
      if (!location) return;

      setSelectedLocation(location);
      setMarkedPoint(null);
      setArrivedDestination(null);
      waypointsRef.current = [];
      setWaypoints([]);
      activeDestinationRef.current = {
        latitude: location.latitude,
        longitude: location.longitude,
        name: location.name,
        category: location.category,
        location,
      };
      setDestinationSheetMode('standard');
      const curLoc = currentLocationRef.current;
      const fromLat = curLoc?.latitude || DEFAULT_CENTER[1];
      const fromLng = curLoc?.longitude || DEFAULT_CENTER[0];
      calculateRoutes(fromLat, fromLng, location.latitude, location.longitude, false, false, []);
    },
    [filteredLocations, locations]
  );

  // Radares visibles solo en navegación/crucero activo o cuando el usuario selecciona "Radares DGT"
  const visibleRadars = useMemo(() => {
    if (!isNavigating && !isCruisingActive && activeFilterId !== 'radars') {
      return [];
    }
    const centerLat = markerAnchorLocation?.latitude || currentMapCenterRef.current[1] || DEFAULT_CENTER[1];
    const centerLng = markerAnchorLocation?.longitude || currentMapCenterRef.current[0] || DEFAULT_CENTER[0];
    const maxRadiusM = activeFilterId === 'radars' ? 100000 : 45000;
    const maxCount = activeFilterId === 'radars' ? 60 : 25;

    return radars
      .filter(radar => {
        const d = haversine({ latitude: centerLat, longitude: centerLng }, { latitude: radar.latitude, longitude: radar.longitude });
        return d <= maxRadiusM;
      })
      .slice(0, maxCount);
  }, [radars, markerAnchorLocation, activeFilterId, isNavigating, isCruisingActive]);

  const searchBarCoords = useMemo(
    () =>
      currentLocation
        ? { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
        : null,
    [currentLocation?.latitude, currentLocation?.longitude]
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2E7D32" />
        <Text style={styles.loadingText}>Cargando mapa...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <MapLibreGL.MapView
        ref={mapRef}
        style={styles.map}
        mapStyle={MAP_STYLES[currentMapStyle] || MAP_STYLES.day}
        logoEnabled={false}
        attributionEnabled={false}
        onLongPress={handleMapLongPress}
        onRegionDidChange={handleRegionDidChange}>

        <MapLibreGL.Camera
          ref={cameraRef}
          defaultSettings={{
            centerCoordinate: cameraCenter,
            zoomLevel: cameraZoom,
          }}
        />

        {/* Marcadores de Paradas Intermedias (Waypoints) */}
        {waypoints.map((wp, idx) => (
          <MapLibreGL.PointAnnotation
            key={wp.id}
            id={`wp-${wp.id}`}
            coordinate={[wp.longitude, wp.latitude]}>
            <View style={styles.waypointPin}>
              <Text style={styles.waypointPinText}>{idx + 1}</Text>
            </View>
          </MapLibreGL.PointAnnotation>
        ))}

        {/* Marcador del Punto Seleccionado con Pulsación Larga */}
        {markedPoint && (
          <MapLibreGL.PointAnnotation
            key={`marked-pin-${markedPoint.id}`}
            id={`marked-pin-${markedPoint.id}`}
            coordinate={[markedPoint.longitude, markedPoint.latitude]}>
            <View style={styles.markedPinWrapper}>
              <View style={styles.markedPinPulseRing} />
              <View style={styles.markedPinHead}>
                <Icon name="crosshairs-gps" size={20} color="#FFFFFF" />
              </View>
              <View style={styles.markedPinArrow} />
            </View>
          </MapLibreGL.PointAnnotation>
        )}

        {/* Puntos Personalizados Guardados en Favoritos */}
        {savedCustomPoints.map((cp) => (
          <MapLibreGL.PointAnnotation
            key={`saved-cp-${cp.id}`}
            id={`saved-cp-${cp.id}`}
            coordinate={[cp.longitude, cp.latitude]}
            onSelected={() => {
              setMarkedPoint(cp);
              setIsMarkedPointFavorite(true);
              setSelectedLocation(null);
              activeDestinationRef.current = {
                latitude: cp.latitude,
                longitude: cp.longitude,
                name: cp.name,
                category: cp.category,
              };
            }}>
            <View style={styles.savedCustomPin}>
              <Icon name="star" size={15} color="#FBBF24" />
            </View>
          </MapLibreGL.PointAnnotation>
        ))}

        {/* Usuario - marcador con vehículo personalizado y orientación 360° con Snap-to-Road */}
        {currentLocation && (
          <MapLibreGL.PointAnnotation
            id="user-location"
            coordinate={
              isNavigating && navProgress?.snappedPosition
                ? [
                    navProgress.snappedPosition.longitude,
                    navProgress.snappedPosition.latitude,
                  ]
                : [currentLocation.longitude, currentLocation.latitude]
            }
            onSelected={() => setShowCursorModal(true)}>
            <VehicleMapCursor
              cursorType={selectedCursor}
              heading={
                camera3DMode && !isAwayFromUser
                  ? 0
                  : isNavigating && navProgress?.snappedPosition
                  ? navProgress.snappedPosition.bearing
                  : (currentLocation.heading || 0)
              }
              isMoving={(currentLocation.speed || 0) > 0.8}
            />
          </MapLibreGL.PointAnnotation>
        )}

        {/* Ubicaciones agrupadas con Clustering Nativo GPU (solo montado cuando hay filtro activo) */}
        {filteredLocations.length > 0 && (
          <MapLibreGL.ShapeSource
            id="locations-source"
            shape={locationsGeoJSON}
            cluster={true}
            clusterRadius={44}
            clusterMaxZoomLevel={11}
            onPress={handleLocationFeaturePress}
          >
            <MapLibreGL.CircleLayer
              id="locations-clusters"
              filter={['has', 'point_count']}
              style={{
                circleColor: activePoiCircleColor,
                circleRadius: [
                  'step',
                  ['get', 'point_count'],
                  18,
                  15,
                  22,
                  50,
                  26,
                ],
                circleStrokeWidth: 2.5,
                circleStrokeColor: '#FFFFFF',
                circleOpacity: routes.length > 0 || isNavigating ? 0.45 : 0.92,
              }}
            />
            <MapLibreGL.SymbolLayer
              id="locations-cluster-count"
              filter={['has', 'point_count']}
              style={{
                textField: ['get', 'point_count_abbreviated'],
                textFont: ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular'],
                textSize: 13,
                textColor: '#FFFFFF',
                textIgnorePlacement: true,
                textAllowOverlap: true,
              }}
            />
            <MapLibreGL.CircleLayer
              id="locations-unclustered"
              filter={['!', ['has', 'point_count']]}
              style={{
                circleColor: activePoiCircleColor,
                circleRadius: 10,
                circleStrokeWidth: 2.5,
                circleStrokeColor: '#FFFFFF',
                circleOpacity: routes.length > 0 || isNavigating ? 0.45 : 0.95,
              }}
            />
          </MapLibreGL.ShapeSource>
        )}

        {/* Radares relevantes */}
        {visibleRadars.map((radar) => (
          <MapLibreGL.PointAnnotation
            key={radar.id}
            id={`radar-${radar.id}`}
            coordinate={[radar.longitude, radar.latitude]}>
            <View style={styles.radarBadge}>
              <Icon
                name={radar.type === 'RADAR' ? 'speedometer' : 'shield-alert'}
                size={16}
                color="#FFFFFF"
              />
            </View>
            <MapLibreGL.Callout title={radar.type === 'RADAR' ? 'Radar' : 'Control'}>
              <View style={styles.callout}>
                <Text style={styles.calloutTitle}>
                  {radar.type === 'RADAR' ? 'Radar' : 'Control'} - {radar.speedLimit} km/h
                </Text>
              </View>
            </MapLibreGL.Callout>
          </MapLibreGL.PointAnnotation>
        ))}

        {/* Alertas Comunitarias en Tiempo Real (Solo en conducción o filtro activo para mapa limpio) */}
        {(isNavigating || isCruisingActive || activeFilterId === 'radars' || activeFilterId === 'all') &&
          communityAlerts.map((ca) => {
          const cfg = COMMUNITY_ALERT_CONFIG[ca.alert_type] || {
            icon: 'alert-circle',
            color: '#F59E0B',
            label: 'Incidencia',
          };
          return (
            <MapLibreGL.PointAnnotation
              key={`comm-${ca.id}`}
              id={`comm-${ca.id}`}
              coordinate={[ca.longitude, ca.latitude]}
              onSelected={() => {
                const curLoc = currentLocationRef.current;
                setActiveVerificationAlert({
                  alert: ca,
                  distanceMeters: curLoc
                    ? haversine(
                        { latitude: curLoc.latitude, longitude: curLoc.longitude },
                        { latitude: ca.latitude, longitude: ca.longitude }
                      )
                    : 100,
                });
              }}>
              <View style={[styles.communityAlertBadge, { backgroundColor: cfg.color }]}>
                <Icon name={cfg.icon} size={15} color="#FFFFFF" />
              </View>
            </MapLibreGL.PointAnnotation>
          );
        })}

        {/* Rutas alternativas (Orden estricto sin belowLayerID para renderizado fiable en MapLibre) */}
        {altRoutesGeoJSON && (
          <MapLibreGL.ShapeSource
            id="alt-routes-source"
            shape={altRoutesGeoJSON}
            hitbox={{ width: 48, height: 48 }}
            onPress={handleAltRoutePress}
          >
            <MapLibreGL.LineLayer
              id="alt-routes-casing"
              style={{
                lineColor: '#0F172A',
                lineWidth: 10,
                lineCap: 'round',
                lineJoin: 'round',
                lineOpacity: 0.85,
              }}
            />
            <MapLibreGL.LineLayer
              id="alt-routes-core"
              style={{
                lineColor: '#7DD3FC',
                lineWidth: 5.5,
                lineCap: 'round',
                lineJoin: 'round',
                lineOpacity: 0.92,
              }}
            />
          </MapLibreGL.ShapeSource>
        )}

        {/* Ruta seleccionada (Encima de las alternativas: Casing marino/carmesí + Core azul/rojo gálibo) */}
        {routeGeoJSON && (
          <MapLibreGL.ShapeSource id="route-source" shape={routeGeoJSON}>
            <MapLibreGL.LineLayer
              id="route-casing"
              style={{
                lineColor: selectedRoute?.clearanceHazard ? '#7F1D1D' : '#1E3A8A',
                lineWidth: 12,
                lineCap: 'round',
                lineJoin: 'round',
                lineOpacity: 0.95,
              }}
            />
            <MapLibreGL.LineLayer
              id="route-core"
              style={{
                lineColor: selectedRoute?.clearanceHazard ? '#EF4444' : '#2563EB',
                lineWidth: 7,
                lineCap: 'round',
                lineJoin: 'round',
                lineOpacity: 1.0,
              }}
            />
          </MapLibreGL.ShapeSource>
        )}

        {/* Pin claro de Destino en vista previa de ruta */}
        {selectedRoute && selectedRoute.coordinates.length > 1 && !isNavigating && (
          <MapLibreGL.PointAnnotation
            id="route-destination-pin"
            coordinate={[
              selectedRoute.coordinates[selectedRoute.coordinates.length - 1].longitude,
              selectedRoute.coordinates[selectedRoute.coordinates.length - 1].latitude,
            ]}
          >
            <View style={styles.destinationFlagPin}>
              <Icon name="flag-checkered" size={16} color="#FFFFFF" />
            </View>
          </MapLibreGL.PointAnnotation>
        )}

        {/* Badges interactivos flotando POR ENCIMA de las rutas (MarkerView para evitar cortes por LineLayer) */}
        {routeMapBadges.map((badge) => (
          <MapLibreGL.MarkerView
            key={`route-badge-${badge.id}`}
            coordinate={badge.coordinate}
            anchor={{ x: 0.5, y: 0.5 }}
            allowOverlap={true}
          >
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setSelectedRoute(badge.route);
                selectedRouteRef.current = badge.route;
              }}
              style={[
                styles.altRouteEtaBadge,
                {
                  width: badge.hasClearanceHazard ? 122 : 78,
                  height: 28,
                  justifyContent: 'center',
                  alignItems: 'center',
                  paddingHorizontal: 6,
                  paddingVertical: 0,
                },
                badge.isSelected && styles.activeRouteEtaBadge,
                badge.hasClearanceHazard && styles.altRouteEtaBadgeHazard,
              ]}
            >
              {badge.hasClearanceHazard ? (
                <>
                  <Icon name="alert-octagon" size={12} color="#FCA5A5" style={{ marginRight: 3 }} />
                  <Text style={styles.altRouteEtaHazardText} numberOfLines={1}>
                    {badge.hazardHeight ? `${badge.hazardHeight.toFixed(1)}m · ` : 'Gálibo · '}
                    {badge.label}
                  </Text>
                </>
              ) : (
                <>
                  <Icon
                    name={badge.isSelected ? 'navigation-variant' : 'clock-outline'}
                    size={12}
                    color={badge.isSelected ? '#FFFFFF' : '#94A3B8'}
                    style={{ marginRight: 3 }}
                  />
                  <Text style={[styles.altRouteEtaText, badge.isSelected && { color: '#FFFFFF' }]} numberOfLines={1}>
                    {badge.label}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </MapLibreGL.MarkerView>
        ))}

        {/* Marcador de Gálibo Crítico en ruta (Pórtico / Barrera / Puente bajo) */}
        {displayedClearanceHazard && (
          <MapLibreGL.PointAnnotation
            key={`hazard-${displayedClearanceHazard.id}`}
            id={`hazard-${displayedClearanceHazard.id}`}
            coordinate={[displayedClearanceHazard.longitude, displayedClearanceHazard.latitude]}
          >
            <View style={styles.clearanceHazardPin}>
              <View style={styles.clearanceHazardPinBadge}>
                <Icon name="alert-octagon" size={14} color="#FFFFFF" style={{ marginRight: 3 }} />
                <Text style={styles.clearanceHazardPinText}>
                  ⛔ {displayedClearanceHazard.maxAllowedHeight.toFixed(1)}m
                </Text>
              </View>
              <View style={styles.clearanceHazardPinNeedle} />
            </View>
            <MapLibreGL.Callout title={`⛔ Gálibo ${displayedClearanceHazard.maxAllowedHeight.toFixed(2)}m`}>
              <View style={styles.clearanceHazardCallout}>
                <View style={styles.clearanceHazardCalloutHeader}>
                  <Icon name="alert-octagon" size={16} color="#EF4444" style={{ marginRight: 5 }} />
                  <Text style={styles.clearanceHazardCalloutTitle}>
                    Peligro Gálibo: {displayedClearanceHazard.maxAllowedHeight.toFixed(2)}m
                  </Text>
                </View>
                <Text style={styles.clearanceHazardCalloutDesc}>
                  {displayedClearanceHazard.description}
                </Text>
                {displayedClearanceHazard.roadName && (
                  <Text style={styles.clearanceHazardCalloutMeta}>
                    Vía: {displayedClearanceHazard.roadName}
                  </Text>
                )}
                {displayedClearanceHazard.spotName && (
                  <Text style={styles.clearanceHazardCalloutMeta}>
                    Punto: {displayedClearanceHazard.spotName}
                  </Text>
                )}
              </View>
            </MapLibreGL.Callout>
          </MapLibreGL.PointAnnotation>
        )}
      </MapLibreGL.MapView>

      {/* Pila Vertical Secuencial de HUDs Superiores (Cero solapamientos en cualquier pantalla) */}
      <View style={[styles.topHudStack, { top: insets.top + 8 }]} pointerEvents="box-none">
        {!isNavigating && !isFullScreen && (
          <CockpitSearchBar
            currentCoords={searchBarCoords}
            activeFilterId={activeFilterId}
            hasActiveAdvancedFilters={hasActiveAdvancedFilters}
            onSelectFilter={(filter) => setActiveFilterId(filter.id)}
            onOpenAdvancedFilters={() => setShowAdvancedFilterModal(true)}
            onSelectSearchResult={async (result) => {
              const locItem = result as Location;
              setSelectedLocation(locItem);
              setMarkedPoint(null);
              setArrivedDestination(null);
              waypointsRef.current = [];
              setWaypoints([]);
              activeDestinationRef.current = {
                latitude: locItem.latitude,
                longitude: locItem.longitude,
                name: locItem.name,
                category: locItem.category,
                location: locItem,
              };
              setDestinationSheetMode('standard');
              currentMapCenterRef.current = [result.longitude, result.latitude];
              cameraRef.current?.setCamera({
                centerCoordinate: [result.longitude, result.latitude],
                zoomLevel: 15.5,
                animationDuration: 1000,
              });
              setIsAwayFromUser(true);

              const curLoc = currentLocationRef.current;
              const fromLat = curLoc?.latitude || DEFAULT_CENTER[1];
              const fromLng = curLoc?.longitude || DEFAULT_CENTER[0];
              await calculateRoutes(fromLat, fromLng, locItem.latitude, locItem.longitude, false, false, []);
            }}
          />
        )}

        {!isNavigating &&
          !isFullScreen &&
          !selectedLocation &&
          (activeFilterId !== 'clean' || hasActiveAdvancedFilters) && (
            <View style={styles.activeFilterSummaryPill}>
              {isLoadingFilterPois ? (
                <ActivityIndicator size="small" color="#38BDF8" style={{ marginRight: 8 }} />
              ) : (
                <Icon name="map-search-outline" size={15} color="#38BDF8" style={{ marginRight: 6 }} />
              )}
              <Text style={styles.activeFilterSummaryText} numberOfLines={1}>
                {activeFilterId === 'radars'
                  ? `⚠️ Radares DGT (${visibleRadars.length} en zona)`
                  : activeFilterId !== 'clean'
                  ? `${QUICK_FILTERS.find((f) => f.id === activeFilterId)?.label || 'Filtro activo'} (${filteredLocations.length} en zona)`
                  : `Filtros Pro (${filteredLocations.length} en zona)`}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setActiveFilterId('clean');
                  setAdvancedFilterCriteria(DEFAULT_FILTER_CRITERIA);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Icon name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          )}

        {isNavigating && selectedRoute && (
          <CockpitTurnByTurnHUD
            instruction={
              navProgress?.instruction ||
              (selectedRoute.incidents.length > 0
                ? selectedRoute.incidents[0]
                : 'Siga la ruta segura hacia destino')
            }
            roadName={navProgress?.roadName}
            distanceToTurnMeters={navProgress?.distanceToTurnMeters ?? 400}
            maneuverType={navProgress?.maneuverType ?? 'straight'}
            nextStep={
              navProgress?.nextStep
                ? {
                    instruction: navProgress.nextStep.instruction,
                    maneuverType: navProgress.nextStep.maneuverType,
                  }
                : null
            }
            speedLimitKmH={currentSpeedLimit}
            currentSpeedKmH={currentLocation ? currentLocation.speed * 3.6 : 0}
            remainingDistanceKm={
              navProgress?.remainingDistanceKm ?? selectedRoute.distance / 1000
            }
            remainingMinutes={
              navProgress?.remainingMinutes ?? Math.round(selectedRoute.duration / 60)
            }
            etaString={
              navProgress?.etaString ??
              new Date(Date.now() + selectedRoute.duration * 1000).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            }
            isOffRoute={navProgress?.isOffRoute ?? false}
            camera3DMode={camera3DMode}
            audioMode={drivingPrefs.audioMode}
            nightMode={nightModeState.mode}
            isNightActive={nightModeState.isNight}
            tachographStatus={tachographStatus}
            activeHazard={
              activeClearanceHazard
                ? {
                    maxAllowedHeight: activeClearanceHazard.hazard.maxAllowedHeight,
                    distanceMeters: activeClearanceHazard.distanceMeters,
                  }
                : null
            }
            onStopNavigation={() => stopNavigation()}
            onToggleCameraMode={toggleCameraMode}
            onToggleNightMode={() => {
              const nextMode =
                nightModeState.mode === 'auto'
                  ? 'night'
                  : nightModeState.mode === 'night'
                  ? 'day'
                  : 'auto';
              CockpitNightModeService.setMode(nextMode);
            }}
            onToggleAudioMode={() => {
              const nextMode: AudioAlertMode =
                drivingPrefs.audioMode === 'multimedia'
                  ? 'bluetooth_hfp'
                  : drivingPrefs.audioMode === 'bluetooth_hfp'
                  ? 'silent_visual'
                  : 'multimedia';
              const updated = { ...drivingPrefs, audioMode: nextMode };
              setDrivingPrefs(updated);
              AudioAlertService.setAudioMode(nextMode);
              AsyncStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(updated));
            }}
            onOpenTachographDetails={() => {
              if (tachographStatus) {
                Alert.alert(
                  'Tacógrafo Digital (Reglamento UE)',
                  `Conducción continua: ${VehicleRoutingService.formatTachographTime(
                    tachographStatus.drivingMinutes
                  )}\nLímite legal: 4h 30m.\n\n${
                    tachographStatus.isWarningActive
                      ? '⚠️ ¡Atención! Te quedan menos de 45 minutos. Debes estacionar en un área de servicio para camiones.'
                      : 'Estado normal de conducción.'
                  }`
                );
              }
            }}
          />
        )}

        {isNavigating && navProgress?.activeLanes && navProgress.activeLanes.length > 0 && (
          <View style={styles.laneGuidanceWrapper}>
            <LaneGuidanceHUD
              lanes={navProgress.activeLanes}
              distanceToManeuverMeters={navProgress.distanceToTurnMeters}
            />
          </View>
        )}

        {sectionRadarStatus && sectionRadarStatus.isActive && (
          <View style={styles.sectionRadarWrapper}>
            <CockpitSectionRadarHUD status={sectionRadarStatus} />
          </View>
        )}

        {isSimulationActive && (
          <View style={styles.simBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <View style={styles.simPulseDot} />
              <View style={{ flex: 1 }}>
                <Text style={styles.simBannerTitle}>DEMO CABINA 3D ACTIVA</Text>
                <Text style={styles.simBannerSub} numberOfLines={1}>
                  Simulando ruta interpolada, velocímetro y radares
                </Text>
              </View>
            </View>
            <TouchableOpacity style={styles.simStopBtn} onPress={handleStopDemoSimulation}>
              <Icon name="stop" size={14} color="#FFFFFF" style={{ marginRight: 4 }} />
              <Text style={styles.simStopBtnText}>Detener</Text>
            </TouchableOpacity>
          </View>
        )}

        {isCruisingActive && !isNavigating && (
          <View style={styles.cruisingModePill}>
            <View style={styles.cruisingPulseDot} />
            <Text style={styles.cruisingModeText}>
              🏎️ MODO CRUCERO 3D • {Math.round((currentLocation?.speed || 0) * 3.6)} km/h • Vista Carretera
            </Text>
          </View>
        )}

        {isCalculatingRoute && (
          <View style={styles.calculatingRoutePill}>
            <ActivityIndicator size="small" color="#38BDF8" style={{ marginRight: 8 }} />
            <Text style={styles.calculatingRouteText}>Calculando ruta segura...</Text>
          </View>
        )}

        {routeErrorBanner && (
          <View style={styles.nonBlockingErrorBanner}>
            <Icon name="wifi-off" size={16} color="#FCA5A5" style={{ marginRight: 8 }} />
            <Text style={styles.nonBlockingBannerText}>{routeErrorBanner}</Text>
            <TouchableOpacity
              style={[styles.bannerActionBtn, { backgroundColor: '#EF4444', marginRight: 6 }]}
              activeOpacity={0.85}
              onPress={() => {
                const dest = activeDestinationRef.current || selectedLocationRef.current;
                const cur = currentLocationRef.current;
                if (dest) {
                  const fromLat = cur?.latitude || DEFAULT_CENTER[1];
                  const fromLng = cur?.longitude || DEFAULT_CENTER[0];
                  calculateRoutes(fromLat, fromLng, dest.latitude, dest.longitude, false, false, waypointsRef.current);
                }
              }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name="refresh" size={12} color="#FFFFFF" />
                <Text style={styles.bannerActionBtnText}>Reintentar</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setRouteErrorBanner(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Icon name="close" size={16} color="#FCA5A5" />
            </TouchableOpacity>
          </View>
        )}

        {controlBanner && (
          <View style={styles.nonBlockingControlBanner}>
            <Icon name="shield-alert" size={18} color="#FBBF24" style={{ marginRight: 8 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.nonBlockingControlTitle} numberOfLines={1}>{controlBanner.title}</Text>
              <Text style={styles.nonBlockingControlSub} numberOfLines={2}>{controlBanner.subtitle}</Text>
            </View>
            <TouchableOpacity
              style={styles.bannerActionBtn}
              onPress={() => {
                if (controlBanner.altRoute) {
                  setSelectedRoute(controlBanner.altRoute);
                  selectedRouteRef.current = controlBanner.altRoute;
                  if (isNavigatingRef.current) {
                    navigationEngine.initializeRoute(
                      controlBanner.altRoute.rawRoute || controlBanner.altRoute,
                      controlBanner.altRoute.coordinates,
                      handleOffRouteRecalculate
                    );
                  }
                } else {
                  const dest = activeDestinationRef.current || selectedLocationRef.current;
                  const cur = currentLocationRef.current;
                  if (dest && cur) {
                    calculateRoutes(cur.latitude, cur.longitude, dest.latitude, dest.longitude, true, false, waypointsRef.current);
                  }
                }
                setControlBanner(null);
              }}>
              <Text style={styles.bannerActionBtnText}>
                {controlBanner.altRoute ? 'Cambiar' : 'Ruta Alt.'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setControlBanner(null)} style={{ marginLeft: 6 }}>
              <Icon name="close" size={16} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        )}

        {radarBanner && (
          <View style={styles.nonBlockingRadarBanner}>
            <Icon name="speedometer" size={18} color="#38BDF8" style={{ marginRight: 8 }} />
            <View style={{ flex: 1 }}>
              <Text style={styles.nonBlockingControlTitle} numberOfLines={1}>
                {radarBanner.feedback || `¿Sigue el radar de ${radarBanner.radar.speedLimit} km/h?`}
              </Text>
            </View>
            {!radarBanner.feedback && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  style={[styles.radarBannerBtn, { backgroundColor: '#10B981' }]}
                  onPress={() => verifyRadar(true)}>
                  <Text style={styles.radarBannerBtnText}>Sí</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.radarBannerBtn, { backgroundColor: '#EF4444' }]}
                  onPress={() => verifyRadar(false)}>
                  <Text style={styles.radarBannerBtnText}>No</Text>
                </TouchableOpacity>
              </View>
            )}
            <TouchableOpacity onPress={() => setRadarBanner(null)} style={{ marginLeft: 6 }}>
              <Icon name="close" size={16} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        )}

        {!gpsEnabled && !loading && (
          <View style={styles.noGpsBanner}>
            <Icon name="map-marker-off" size={16} color="#FFF" />
            <Text style={styles.noGpsText}>Sin GPS - Explora moviendo el mapa</Text>
          </View>
        )}
      </View>

      {/* Indicadores automotrices en esquina inferior izquierda: Señal DGT real + Velocímetro */}
      {(isNavigating || isCruisingActive || (!selectedLocation && !markedPoint && !arrivedDestination)) && (
        <SpeedGaugesHUD
          currentSpeedKmH={currentLocation ? (currentLocation.speed * 3.6) : 0}
          speedLimit={currentSpeedLimit}
          bottomOffset={isNavigating ? Math.max(insets.bottom, 12) + 74 : Math.max(insets.bottom, 12) + 84}
        />
      )}

      {/* Dock agrupado en el lado inferior derecho: Capas desplegables + 3D/2D + Recentrador GPS + Reporte sutil */}
      <MapControlDock
        currentMapStyle={currentMapStyle}
        gpsEnabled={gpsEnabled}
        isFullScreen={isFullScreen}
        isSimulating={isSimulationActive}
        camera3DMode={camera3DMode}
        bottomOffset={
          (selectedLocation || markedPoint) && !isNavigating && !isDestinationCardMinimized
            ? Math.max(insets.bottom, 16) + 270
            : isNavigating
            ? Math.max(insets.bottom, 12) + 86
            : Math.max(insets.bottom, 16) + 92
        }
        onToggleCamera3D={toggleCameraMode}
        onSelectMapStyle={handleSelectMapStyle}
        onToggleFullScreen={handleToggleFullScreen}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onRecenterGPS={handleRecenter}
        onOpenReportIncident={() => setIsReportModalOpen(true)}
        onOpenFuelComparator={() => setShowFuelModal(true)}
        onOpenLeveler={() => setShowLevelerModal(true)}
        onOpenSleepMode={() => setShowSleepModal(true)}
        onOpenTelemetry={() => setShowTelemetryModal(true)}
        onOpenCopilot={() => setShowTravelPlannerModal(true)}
        onOpenDimensions={() => setShowDimensionsModal(true)}
        onOpenQuickWaypoints={() => setShowQuickWaypointModal(true)}
        onToggleSimulation={() =>
          isSimulationActive ? handleStopDemoSimulation() : handleStartDemoSimulation(selectedRoute || routes[0])
        }
      />

      {/* Barra de Acciones Compacta Inferior durante Navegación (Parada · Vista Ruta · Voz On/Off) */}
      {isNavigating && selectedRoute && (
        <View style={[styles.navBottomActionBar, { bottom: Math.max(insets.bottom, 12) + 8 }]}>
          <TouchableOpacity
            style={styles.navBottomActionBtn}
            activeOpacity={0.8}
            onPress={() => setShowQuickWaypointModal(true)}>
            <Icon name="gas-station-outline" size={16} color="#38BDF8" />
            <Text style={styles.navBottomActionText}>Parada</Text>
          </TouchableOpacity>

          <View style={styles.navBottomDivider} />

          <TouchableOpacity
            style={[styles.navBottomActionBtn, isRouteOverview && styles.navBottomActionBtnActive]}
            activeOpacity={0.8}
            onPress={handleToggleRouteOverview}>
            <Icon name={isRouteOverview ? 'navigation-variant' : 'map-search-outline'} size={16} color={isRouteOverview ? '#10B981' : '#F8FAFC'} />
            <Text style={[styles.navBottomActionText, isRouteOverview && { color: '#10B981' }]}>
              {isRouteOverview ? 'Seguir 3D' : 'Vista Ruta'}
            </Text>
          </TouchableOpacity>

          <View style={styles.navBottomDivider} />

          <TouchableOpacity
            style={styles.navBottomActionBtn}
            activeOpacity={0.8}
            onPress={() => {
              const nextMode: AudioAlertMode =
                drivingPrefs.audioMode === 'silent_visual' ? 'multimedia' : 'silent_visual';
              const updated = { ...drivingPrefs, audioMode: nextMode };
              setDrivingPrefs(updated);
              AudioAlertService.setAudioMode(nextMode);
              AsyncStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(updated));
            }}>
            <Icon
              name={drivingPrefs.audioMode === 'silent_visual' ? 'volume-off' : 'volume-high'}
              size={16}
              color={drivingPrefs.audioMode === 'silent_visual' ? '#EF4444' : '#10B981'}
            />
            <Text
              style={[
                styles.navBottomActionText,
                { color: drivingPrefs.audioMode === 'silent_visual' ? '#EF4444' : '#10B981' },
              ]}>
              {drivingPrefs.audioMode === 'silent_visual' ? 'Voz Off' : 'Voz On'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Botón Flotante de Recentrado Rápido en Vehículo (Solo sin destino/ficha abierta) */}
      {isAwayFromUser && !isNavigating && !selectedLocation && !markedPoint && !arrivedDestination && (
        <TouchableOpacity
          style={[styles.floatingRecenterBtn, { bottom: Math.max(insets.bottom, 12) + 84 }]}
          onPress={handleRecenter}
          activeOpacity={0.85}>
          <Icon name="navigation-variant" size={18} color="#38BDF8" style={{ marginRight: 6 }} />
          <Text style={styles.floatingRecenterText}>Modo Conducción 3D</Text>
        </TouchableOpacity>
      )}

      {/* HUD de Verificación Comunitaria en zona inferior centrada (encima de barra nav) */}
      <CockpitHazardVerificationHUD
        alert={activeVerificationAlert?.alert || null}
        distanceMeters={activeVerificationAlert?.distanceMeters || 0}
        bottomOffset={isNavigating ? Math.max(insets.bottom, 12) + 74 : Math.max(insets.bottom, 12) + 88}
        voterLocation={currentLocation}
        onDismiss={() => setActiveVerificationAlert(null)}
        onVoted={() => {
          setActiveVerificationAlert(null);
          if (currentLocationRef.current) {
            fetchCommunityAlerts(currentLocationRef.current.latitude, currentLocationRef.current.longitude);
          }
        }}
      />

      {/* Tarjeta de Llegada a Destino Completado */}
      {arrivedDestination && !isNavigating && (
        <View style={[styles.arrivalCard, { bottom: Math.max(insets.bottom, 12) + 10 }]}>
          <View style={styles.arrivalHeader}>
            <View style={styles.arrivalIconPod}>
              <Icon name="flag-checkered" size={24} color="#10B981" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.arrivalTitle}>Has llegado a {arrivedDestination.name}</Text>
              <Text style={styles.arrivalSubtitle}>Viaje completado con seguridad</Text>
            </View>
          </View>
          <View style={styles.arrivalActions}>
            <TouchableOpacity
              style={styles.arrivalFinishBtn}
              activeOpacity={0.85}
              onPress={() => {
                setArrivedDestination(null);
                stopNavigation();
              }}>
              <Icon name="check" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.arrivalBtnText}>Finalizar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.arrivalRateBtn}
              activeOpacity={0.85}
              onPress={() => {
                const loc = arrivedDestination.location;
                setReviewsLocation(
                  loc || {
                    id: `dest_${Date.now()}`,
                    name: arrivedDestination.name,
                    latitude: currentLocationRef.current?.latitude || DEFAULT_CENTER[1],
                    longitude: currentLocationRef.current?.longitude || DEFAULT_CENTER[0],
                    category: 'PUNTO_PERSONALIZADO',
                  }
                );
                setArrivedDestination(null);
                setReviewsModalVisible(true);
              }}>
              <Icon name="star" size={16} color="#0F172A" style={{ marginRight: 6 }} />
              <Text style={[styles.arrivalBtnText, { color: '#0F172A' }]}>Valorar</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Modal ergonómico de reporte de incidencias con margen automático de 100m */}
      <ReportAlertButton
        userLatitude={currentLocation?.latitude || DEFAULT_CENTER[1]}
        userLongitude={currentLocation?.longitude || DEFAULT_CENTER[0]}
        isLoggedIn={isLoggedIn}
        isEmbedded={true}
        isOpenExternal={isReportModalOpen}
        onCloseExternal={() => setIsReportModalOpen(false)}
        onAlertCreated={() => {
          fetchRadars();
          if (currentLocationRef.current) {
            fetchCommunityAlerts(currentLocationRef.current.latitude, currentLocationRef.current.longitude);
          }
        }}
      />

      {/* Ficha Deslizable Completa (Solo si el usuario pulsa en detalles/info) */}
      {selectedLocation && !isNavigating && showFullDetailSheet && (
        <CockpitLocationDetailSheet
          location={selectedLocation}
          vehicleHeight={vehicleHeight}
          distanceKm={
            currentLocation
              ? Math.round(
                  (haversine(
                    { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
                    { latitude: selectedLocation.latitude, longitude: selectedLocation.longitude }
                  ) / 1000) * 10
                ) / 10
              : undefined
          }
          routes={routes}
          selectedRoute={selectedRoute}
          isCalculatingRoute={isCalculatingRoute}
          onSelectRoute={(rt) => setSelectedRoute(rt)}
          onStartDirectNavigation={async (rt) => {
            if (rt) {
              handleStartRouteWithChecklist(rt);
            } else {
              const cur = currentLocationRef.current;
              const fromLat = cur?.latitude || DEFAULT_CENTER[1];
              const fromLng = cur?.longitude || DEFAULT_CENTER[0];
              const calc = await calculateRoutes(fromLat, fromLng, selectedLocation.latitude, selectedLocation.longitude, false, false, []);
              if (calc && calc.length > 0) {
                handleStartRouteWithChecklist(calc[0]);
              }
            }
          }}
          onStartSimulation3D={async (rt) => {
            if (rt) {
              setSelectedLocation(null);
              setShowFullDetailSheet(false);
              handleStartDemoSimulation(rt);
            } else {
              const cur = currentLocationRef.current;
              const fromLat = cur?.latitude || DEFAULT_CENTER[1];
              const fromLng = cur?.longitude || DEFAULT_CENTER[0];
              const calc = await calculateRoutes(fromLat, fromLng, selectedLocation.latitude, selectedLocation.longitude, false, false, []);
              setSelectedLocation(null);
              setShowFullDetailSheet(false);
              handleStartDemoSimulation(calc?.[0]);
            }
          }}
          onCollapseToStandard={() => {
            setShowFullDetailSheet(false);
            setDestinationSheetMode('standard');
          }}
          onMinimizeToBar={() => {
            setShowFullDetailSheet(false);
            setIsDestinationCardMinimized(true);
          }}
          onClose={() => {
            setSelectedLocation(null);
            setShowFullDetailSheet(false);
          }}
          onStartRoute={async (loc) => {
            const cur = currentLocationRef.current;
            const fromLat = cur?.latitude || DEFAULT_CENTER[1];
            const fromLng = cur?.longitude || DEFAULT_CENTER[0];
            AudioAlertService.speak(`Calculando ruta hacia ${loc.name}`, 'calc_loc', 2000, 'nav');
            await calculateRoutes(
              fromLat,
              fromLng,
              loc.latitude,
              loc.longitude,
              false,
              false,
              []
            );
          }}
          onOpenReviews={(loc) => {
            setReviewsLocation(loc);
            setReviewsModalVisible(true);
          }}
        />
      )}

      {/* HUD Minimalista GPS de Destino Seleccionado (Arrastrable y Minimizable estilo Google Maps / Waze) */}
      {selectedLocation && !isNavigating && !showFullDetailSheet && (
        <Animated.View
          style={[
            styles.cleanDestinationCard,
            {
              bottom: Math.max(insets.bottom, 12) + 8,
              transform: [{ translateY: cardDragY }],
            },
            isDestinationCardMinimized && styles.cleanDestinationCardMinimized,
          ]}>
          {/* Zona superior táctil para arrastrar, mover o minimizar/expandir */}
          <View
            style={styles.sheetDragZone}
            {...destinationCardPanResponder.panHandlers}>
            <View style={styles.sheetDragPill} />
            {isDestinationCardMinimized && (
              <Text style={styles.sheetDragHintText}>Arrastra para mover</Text>
            )}
          </View>

          {isDestinationCardMinimized ? (
            /* Modo Píldora Flotante Minimizada: deja ~90% del mapa y las 3 rutas visibles */
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TouchableOpacity
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', marginRight: 6 }}
                activeOpacity={0.85}
                onPress={() => setIsDestinationCardMinimized(false)}>
                <View style={[styles.destinationIconPod, { width: 32, height: 32, marginRight: 8 }]}>
                  <Icon
                    name={getDestinationCategoryIcon(selectedLocation.category)}
                    size={16}
                    color="#38BDF8"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.destinationTitle, { fontSize: 13 }]} numberOfLines={1}>
                    {selectedLocation.name}
                  </Text>
                  {(selectedRoute || routes.length > 0) ? (
                    <Text style={{ fontSize: 11, color: '#38BDF8', fontWeight: '700' }} numberOfLines={1}>
                      {(((selectedRoute || routes[0]).distance) / 1000).toFixed(1)} km · {Math.round(((selectedRoute || routes[0]).duration) / 60)} min
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 11, color: '#94A3B8', fontWeight: '600' }} numberOfLines={1}>
                      Toca para ver detalles
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
              {(selectedRoute || routes.length > 0) && (
                <TouchableOpacity
                  style={styles.minNavGoBtn}
                  activeOpacity={0.85}
                  onPress={() => handleStartRouteWithChecklist(selectedRoute || routes[0])}>
                  <Icon name="navigation-variant" size={14} color="#FFFFFF" style={{ marginRight: 4 }} />
                  <Text style={styles.minNavGoText}>Ir</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={{ padding: 6, marginRight: 2 }}
                accessibilityLabel="Expandir destino"
                onPress={() => setIsDestinationCardMinimized(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Icon name="chevron-up" size={20} color="#F8FAFC" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.destinationCloseBtn}
                onPress={() => {
                  setSelectedLocation(null);
                  setRoutes([]);
                  setSelectedRoute(null);
                  setShowFullDetailSheet(false);
                  activeDestinationRef.current = null;
                }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <Icon name="close" size={16} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Cabecera: Icono, Nombre del Destino, Minimizar, Compartir y Cerrar */}
              <View style={styles.destinationHeaderRow}>
                <View style={styles.destinationIconPod}>
                  <Icon
                    name={getDestinationCategoryIcon(selectedLocation.category)}
                    size={20}
                    color="#38BDF8"
                  />
                </View>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <Text style={styles.destinationTitle} numberOfLines={1}>
                    {selectedLocation.name}
                  </Text>
                  <Text style={styles.destinationSubtitle} numberOfLines={1}>
                    {selectedLocation.address || selectedLocation.description || 'Punto de destino en ruta'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={{ padding: 6, marginRight: 2 }}
                  onPress={() => handleShareLocation(selectedLocation)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Icon name="share-variant" size={18} color="#38BDF8" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ padding: 6, marginRight: 2 }}
                  accessibilityLabel="Minimizar ventana"
                  onPress={() => setIsDestinationCardMinimized(true)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Icon name="chevron-down" size={22} color="#38BDF8" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.destinationCloseBtn}
                  onPress={() => {
                    setSelectedLocation(null);
                    setRoutes([]);
                    setSelectedRoute(null);
                    setShowFullDetailSheet(false);
                    activeDestinationRef.current = null;
                  }}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                  <Icon name="close" size={18} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              {/* Métricas de Ruta: Distancia, Tiempo, ETA */}
              {isCalculatingRoute ? (
                <View style={styles.destinationLoadingRow}>
                  <ActivityIndicator size="small" color="#38BDF8" style={{ marginRight: 8 }} />
                  <Text style={styles.destinationLoadingText}>Calculando trayecto óptimo...</Text>
                </View>
              ) : (selectedRoute || routes.length > 0) ? (
                <>
                  {/* Selector visual de las rutas disponibles (hasta 3 corredores con duración, km y gálibo) */}
                  {routes.length >= 1 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={styles.destinationRoutesScroll}
                      contentContainerStyle={{ paddingVertical: 2 }}>
                      {routes.map((rt, idx) => {
                        const activeRt = selectedRoute || routes[0];
                        const isSelected = activeRt === rt;
                        const mins = Math.max(1, Math.round(rt.duration / 60));
                        const km = (rt.distance / 1000).toFixed(1);
                        return (
                          <TouchableOpacity
                            key={rt.id || idx}
                            style={[
                              styles.destinationRouteChip,
                              isSelected && styles.destinationRouteChipActive,
                              rt.clearanceHazard && styles.destinationRouteChipHazard,
                            ]}
                            onPress={() => {
                              setSelectedRoute(rt);
                              selectedRouteRef.current = rt;
                            }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
                              <Icon
                                name={
                                  rt.clearanceHazard
                                    ? 'alert-octagon'
                                    : isSelected
                                    ? 'check-circle'
                                    : 'circle-outline'
                                }
                                size={13}
                                color={
                                  rt.clearanceHazard
                                    ? '#EF4444'
                                    : isSelected
                                    ? '#38BDF8'
                                    : '#64748B'
                                }
                                style={{ marginRight: 4 }}
                              />
                              <Text
                                style={[
                                  styles.destinationRouteChipText,
                                  isSelected && styles.destinationRouteChipTextActive,
                                ]}
                                numberOfLines={1}>
                                {rt.name || (idx === 0 ? '⚡ Más Rápida' : `Ruta ${idx + 1}`)}
                              </Text>
                            </View>
                            <Text
                              style={[
                                styles.destinationRouteChipMeta,
                                isSelected && { color: '#E0F2FE' },
                              ]}>
                              {mins} min • {km} km{rt.badge ? ` · ${rt.badge}` : ''}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  )}

                  <View style={styles.destinationMetricsRow}>
                    <View style={styles.metricItem}>
                      <Icon name="map-marker-distance" size={15} color="#38BDF8" style={{ marginRight: 4 }} />
                      <Text style={styles.metricVal}>
                        {(((selectedRoute || routes[0]).distance) / 1000).toFixed(1)} km
                      </Text>
                    </View>
                    <View style={[styles.metricItem, { marginLeft: 16 }]}>
                      <Icon name="clock-outline" size={15} color="#10B981" style={{ marginRight: 4 }} />
                      <Text style={styles.metricVal}>
                        {Math.round(((selectedRoute || routes[0]).duration) / 60)} min
                      </Text>
                    </View>
                    <View style={[styles.metricItem, { marginLeft: 16 }]}>
                      <Icon name="flag-checkered" size={15} color="#FBBF24" style={{ marginRight: 4 }} />
                      <Text style={styles.metricVal}>
                        ETA {new Date(Date.now() + ((selectedRoute || routes[0]).duration) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    </View>
                  </View>

                  {/* Presupuesto Estimado & Ahorro Repsol */}
                  {tripCostEstimate && (
                    <View style={styles.destinationBudgetPill}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                        <Icon name="gas-station" size={13} color="#10B981" style={{ marginRight: 5 }} />
                        <Text style={styles.destinationBudgetText} numberOfLines={1}>
                          ~{tripCostEstimate.fuelCostEur.toFixed(2)}€ {tripCostEstimate.fuelType.toUpperCase()} ({tripCostEstimate.avgConsumptionL100km} L/100km)
                        </Text>
                      </View>
                      <View style={styles.destinationWayletTag}>
                        <Icon name="tag-outline" size={10} color="#F59E0B" style={{ marginRight: 3 }} />
                        <Text style={styles.destinationWayletTagText}>
                          -10cts/L Repsol
                        </Text>
                      </View>
                    </View>
                  )}
                </>
              ) : null}

              {/* Botones de Acción: Iniciar Ruta (Principal), Pack Offline, Simular 3D y Ver Ficha */}
              <View style={styles.destinationActionsRow}>
                <TouchableOpacity
                  style={styles.destinationStartBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    const target = selectedRoute || (routes.length > 0 ? routes[0] : null);
                    if (target) {
                      handleStartRouteWithChecklist(target);
                    } else {
                      const fromLat = currentLocation?.latitude || DEFAULT_CENTER[1];
                      const fromLng = currentLocation?.longitude || DEFAULT_CENTER[0];
                      calculateRoutes(fromLat, fromLng, selectedLocation.latitude, selectedLocation.longitude, false, false).then((calcs) => {
                        if (calcs && calcs.length > 0) {
                          handleStartRouteWithChecklist(calcs[0]);
                        }
                      });
                    }
                  }}>
                  <Icon name="navigation-variant" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={styles.destinationStartBtnText}>🚀 Iniciar</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.destinationOfflineBtn, isTripSavedOffline && styles.destinationOfflineBtnActive]}
                  activeOpacity={0.85}
                  disabled={isSavingOfflinePack}
                  onPress={handleDownloadOfflineTripPack}>
                  {isSavingOfflinePack ? (
                    <ActivityIndicator size="small" color="#38BDF8" />
                  ) : (
                    <>
                      <Icon
                        name={isTripSavedOffline ? 'check-circle' : 'cloud-download-outline'}
                        size={17}
                        color={isTripSavedOffline ? '#10B981' : '#38BDF8'}
                        style={{ marginRight: 4 }}
                      />
                      <Text
                        style={[
                          styles.destinationOfflineBtnText,
                          isTripSavedOffline && styles.destinationOfflineBtnTextActive,
                        ]}>
                        {isTripSavedOffline ? 'Listo' : 'Offline'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.destinationSimBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    const target = selectedRoute || (routes.length > 0 ? routes[0] : undefined);
                    handleStartDemoSimulation(target);
                  }}>
                  <Icon name="gamepad-variant" size={17} color="#38BDF8" style={{ marginRight: 4 }} />
                  <Text style={styles.destinationSimBtnText}>Demo</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.destinationDetailBtn}
                  activeOpacity={0.85}
                  onPress={() => setShowFullDetailSheet(true)}>
                  <Icon name="information-outline" size={18} color="#94A3B8" />
                </TouchableOpacity>
              </View>
            </>
          )}
        </Animated.View>
      )}

      {/* Ficha Deslizable de Punto Marcado en el Mapa (Pulsación Larga) */}
      {markedPoint && !isNavigating && (
        <MarkedPointDetailSheet
          point={markedPoint}
          vehicleHeight={vehicleHeight}
          distanceKm={
            currentLocation
              ? Math.round(
                  (haversine(
                    { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
                    { latitude: markedPoint.latitude, longitude: markedPoint.longitude }
                  ) / 1000) * 10
                ) / 10
              : undefined
          }
          isFavorite={isMarkedPointFavorite}
          routes={routes}
          selectedRoute={selectedRoute}
          onSelectRoute={(rt) => setSelectedRoute(rt)}
          onStartSimulation3D={(rt) => {
            setMarkedPoint(null);
            handleStartDemoSimulation(rt || selectedRoute || routes[0]);
          }}
          onUpdatePointCategory={(pt, category) => {
            setMarkedPoint({ ...pt, category });
          }}
          onClose={() => setMarkedPoint(null)}
          onSaveFavorite={handleToggleMarkedPointFavorite}
          onCalculateRoutes={handleCalculateRoutesForMarkedPoint}
          onStartDirectRoute={handleStartDirectRouteForMarkedPoint}
          onUpdatePointName={handleUpdatePointName}
        />
      )}

      {/* Modal de Reseñas de la Comunidad (Pilar 4) */}
      {reviewsModalVisible && (
        <LocationReviewsModal
          visible={true}
          locationId={reviewsLocation?.id || ''}
          locationName={reviewsLocation?.name || ''}
          onClose={() => setReviewsModalVisible(false)}
        />
      )}

      {/* Modal de Filtro Multicriterio Profesional (Park4Night / iOverlander) */}
      {showAdvancedFilterModal && (
        <AdvancedSpotFilterModal
          visible={true}
          initialCriteria={advancedFilterCriteria}
          onApply={(crit) => setAdvancedFilterCriteria(crit)}
          onClose={() => setShowAdvancedFilterModal(false)}
        />
      )}

      {/* Modal Comparador de Precios de Diésel y GLP (MITECO) */}
      {showFuelModal && (
        <FuelPriceComparatorModal
          visible={true}
          userLatitude={currentLocation?.latitude || DEFAULT_CENTER[1]}
          userLongitude={currentLocation?.longitude || DEFAULT_CENTER[0]}
          onClose={() => setShowFuelModal(false)}
          onSelectStation={async (station) => {
            setShowFuelModal(false);
            const cur = currentLocationRef.current;
            const fromLat = cur?.latitude || DEFAULT_CENTER[1];
            const fromLng = cur?.longitude || DEFAULT_CENTER[0];
            activeDestinationRef.current = {
              latitude: station.latitude,
              longitude: station.longitude,
              name: station.name,
              category: 'GASOLINERA_GLP',
            };
            waypointsRef.current = [];
            setWaypoints([]);
            AudioAlertService.speak(`Calculando ruta hacia gasolinera ${station.name}`, 'calc_fuel', 2000, 'nav');
            const calc = await calculateRoutes(fromLat, fromLng, station.latitude, station.longitude, false, false, []);
            if (calc && calc.length > 0) {
              startNavigation(calc[0]);
            }
          }}
        />
      )}

      {/* Modal Nivelador de Cabina 3D e Inclinómetro de Calzos */}
      {showLevelerModal && (
        <CamperLevelerModal
          visible={true}
          onClose={() => setShowLevelerModal(false)}
        />
      )}

      {/* Modal de Modo Pernocta Segura y Vigilancia Nocturna de Toldo */}
      {showSleepModal && (
        <OvernightSleepModeModal
          visible={true}
          latitude={currentLocation?.latitude || DEFAULT_CENTER[1]}
          longitude={currentLocation?.longitude || DEFAULT_CENTER[0]}
          onClose={() => setShowSleepModal(false)}
        />
      )}

      {/* Modal de Telemetría del Vehículo, Neumáticos TPMS, Mantenimiento y Android Auto */}
      {showTelemetryModal && (
        <VehicleTelemetryModal
          visible={true}
          currentSpeedKmH={currentLocation ? (currentLocation.speed * 3.6) : 0}
          destinationCoord={selectedLocation ? { latitude: selectedLocation.latitude, longitude: selectedLocation.longitude, name: selectedLocation.name } : null}
          onClose={() => setShowTelemetryModal(false)}
        />
      )}

      {/* Modal de Planificador de Viajes e Itinerarios con Copiloto IA */}
      {showTravelPlannerModal && (
        <CamperTravelPlannerModal
          visible={true}
          onClose={() => setShowTravelPlannerModal(false)}
          onStartNavigation={(startCity, endCity, coordinates) => {
            const locItem: Location = {
              id: `plan_dest_${Date.now()}`,
              name: `${endCity} (Itinerario)`,
              latitude: coordinates[1],
              longitude: coordinates[0],
              category: 'AREA_SERVICIOS',
              address: `Ruta desde ${startCity} hacia ${endCity}`,
              description: `Destino de etapa generado por el Copiloto IA de CamperSites Pro`,
            };
            setSelectedLocation(locItem);
            setMarkedPoint(null);
            setArrivedDestination(null);
            waypointsRef.current = [];
            setWaypoints([]);
            activeDestinationRef.current = {
              latitude: locItem.latitude,
              longitude: locItem.longitude,
              name: locItem.name,
              category: locItem.category,
              location: locItem,
            };
            setDestinationSheetMode('standard');
            const targetCoord: [number, number] = [coordinates[0], coordinates[1]];
            currentMapCenterRef.current = targetCoord;
            setCameraCenter(targetCoord);
            setCameraZoom(16.5);
            cameraZoomRef.current = 16.5;
            cameraRef.current?.setCamera({
              centerCoordinate: targetCoord,
              zoomLevel: 16.5,
              animationDuration: 1000,
            });
            AudioAlertService.speak(`Etapa seleccionada: ${endCity}`);
            setShowTravelPlannerModal(false);
            const cur = currentLocationRef.current;
            const fromLat = cur?.latitude || DEFAULT_CENTER[1];
            const fromLng = cur?.longitude || DEFAULT_CENTER[0];
            calculateRoutes(fromLat, fromLng, locItem.latitude, locItem.longitude, false, false, []);
          }}
        />
      )}

      {/* Modal de Gálibo y Medidas Camper (Valhalla Truck Routing & Descarga Offline) */}
      {showDimensionsModal && (
        <CamperVehicleDimensionsModal
          visible={true}
          onClose={() => setShowDimensionsModal(false)}
          currentLocation={currentLocation ? { latitude: currentLocation.latitude, longitude: currentLocation.longitude } : null}
          onDimensionsSaved={(dims) => {
            setVehicleHeight(dims.height);
            vehicleHeightRef.current = dims.height;
            const dest = activeDestinationRef.current || selectedLocationRef.current;
            const cur = currentLocationRef.current;
            if (dest && cur) {
              calculateRoutes(cur.latitude, cur.longitude, dest.latitude, dest.longitude, false, false, waypointsRef.current);
            }
          }}
        />
      )}

      {/* Modal de Checklist de Seguridad Antes de Arrancar + Presupuesto Financiero */}
      {showPreDepartureChecklist && pendingNavigationRoute && (
        <PreDepartureChecklistModal
          visible={true}
          destinationName={selectedLocation?.name || 'Destino de Ruta'}
          distanceMeters={pendingNavigationRoute.distance}
          durationSeconds={pendingNavigationRoute.duration}
          onConfirmStartNavigation={() => {
            setShowPreDepartureChecklist(false);
            if (pendingNavigationRoute) {
              startNavigation(pendingNavigationRoute);
              setPendingNavigationRoute(null);
            }
          }}
          onCancel={() => {
            setShowPreDepartureChecklist(false);
            setPendingNavigationRoute(null);
          }}
        />
      )}

      {/* Modal de Asistente de Paradas Rápidas en Ruta para Copiloto (GLP, aguas, descanso) */}
      {showQuickWaypointModal && (
        <CockpitQuickWaypointModal
          visible={true}
          currentCoords={[
            currentLocation?.longitude || DEFAULT_CENTER[0],
            currentLocation?.latitude || DEFAULT_CENTER[1],
          ]}
          onSelectWaypoint={handleAddQuickWaypoint}
          onClose={() => setShowQuickWaypointModal(false)}
        />
      )}

      {/* Modal de personalización de icono de vehículo en el mapa */}
      {showCursorModal && (
        <VehicleCursorSelectorModal
          visible={true}
          selectedCursor={selectedCursor}
          onSelectCursor={(cursor) => {
            setSelectedCursor(cursor);
            AsyncStorage.setItem('@camper_cursor_type', cursor);
          }}
          onClose={() => setShowCursorModal(false)}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFF',
  },
  loadingText: { marginTop: 10, fontSize: 16, color: '#666' },
  userMarker: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#1976D2',
  },
  markerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  markerBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#0F172A',
    borderWidth: 2,
    borderColor: '#38BDF8',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 5,
    elevation: 8,
  },
  radarBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#DC2626',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 5,
    elevation: 8,
  },
  floatingRecenterBtn: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 115 : 100,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 12,
    zIndex: 92,
  },
  floatingRecenterText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  calculatingRoutePill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 10,
  },
  topHudStack: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 130,
    gap: 8,
  },
  simBanner: {
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 10,
  },
  simPulseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    marginRight: 10,
  },
  simBannerTitle: {
    color: '#38BDF8',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.4,
  },
  simBannerSub: {
    color: '#94A3B8',
    fontSize: 11,
  },
  simStopBtn: {
    backgroundColor: '#EF4444',
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  simStopBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
  },
  nonBlockingErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(127, 29, 29, 0.95)',
    borderWidth: 1.5,
    borderColor: '#F87171',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  nonBlockingBannerText: {
    color: '#FEE2E2',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  nonBlockingControlBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    elevation: 10,
  },
  nonBlockingRadarBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    elevation: 10,
  },
  nonBlockingControlTitle: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '800',
  },
  nonBlockingControlSub: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 1,
  },
  bannerActionBtn: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    marginLeft: 8,
  },
  bannerActionBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  radarBannerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  radarBannerBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  navBottomActionBar: {
    position: 'absolute',
    left: 14,
    right: 64,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    paddingVertical: 8,
    paddingHorizontal: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 14,
    zIndex: 120,
  },
  navBottomActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 12,
    gap: 5,
  },
  navBottomActionBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  navBottomActionText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '800',
  },
  navBottomDivider: {
    width: 1,
    height: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  arrivalCard: {
    position: 'absolute',
    left: 14,
    right: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.97)',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#10B981',
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 14,
    elevation: 18,
    zIndex: 950,
  },
  arrivalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  arrivalIconPod: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  arrivalTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
  },
  arrivalSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  arrivalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  arrivalFinishBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#10B981',
    borderRadius: 12,
    paddingVertical: 11,
  },
  arrivalRateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FBBF24',
    borderRadius: 12,
    paddingVertical: 11,
  },
  arrivalBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  waypointPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#0284C7',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
  },
  waypointPinText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
  },
  calculatingRouteText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
  },
  callout: {
    padding: 8,
    minWidth: 150,
  },
  calloutTitle: {
    fontWeight: 'bold',
    fontSize: 14,
    color: '#000',
  },
  calloutDesc: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  centerButton: {
    position: 'absolute',
    bottom: 115,
    right: 20,
    backgroundColor: '#FFF',
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
  },
  locationQuickCard: {
    position: 'absolute',
    bottom: 100,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 12,
  },
  locationQuickHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  quickCardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  quickCardCategory: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
    marginTop: 2,
    textTransform: 'capitalize',
  },
  quickCardClose: {
    padding: 4,
  },
  quickCardActions: {
    flexDirection: 'row',
    gap: 10,
  },
  quickRouteBtn: {
    flex: 1.4,
    backgroundColor: '#2E7D32',
    borderRadius: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  quickRouteBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  quickReviewsBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  quickReviewsBtnText: {
    color: '#0F172A',
    fontWeight: '700',
    fontSize: 13,
  },
  navPanel: {
    position: 'absolute',
    top: 50,
    left: 20,
    right: 20,
    backgroundColor: '#FFF',
    borderRadius: 15,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 10,
  },
  navInfo: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  navText: { marginLeft: 10, flex: 1 },
  navTitle: { fontSize: 16, fontWeight: 'bold', color: '#000' },
  navStats: { fontSize: 14, color: '#666', marginTop: 2 },
  navSpeed: { fontSize: 20, fontWeight: 'bold', color: '#2E7D32', marginTop: 5 },
  stopBtn: {
    backgroundColor: '#D32F2F',
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
    maxHeight: '85%',
  },
  routeModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  closeModalBtn: {
    padding: 4,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#F8FAFC' },
  modalSubtitle: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  routeOption: {
    backgroundColor: 'rgba(30, 41, 59, 0.7)',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 12,
    marginBottom: 8,
  },
  routeOptionSelected: {
    backgroundColor: 'rgba(2, 132, 199, 0.15)',
    borderColor: '#38BDF8',
  },
  routeRadioDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#64748B',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  routeRadioDotActive: {
    borderColor: '#38BDF8',
  },
  routeRadioInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#38BDF8',
  },
  routeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  routeType: { fontSize: 14, fontWeight: '700', color: '#E2E8F0' },
  routeTypeActive: { color: '#38BDF8', fontWeight: '800' },
  routeBadgePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  routeBadgePillActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.2)',
  },
  routeBadgeText: { fontSize: 10, fontWeight: '700', color: '#94A3B8' },
  routeBadgeTextActive: { color: '#38BDF8' },
  routeSubtitleText: { fontSize: 11, color: '#94A3B8', marginTop: 2, marginLeft: 26 },
  routeMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginLeft: 26,
  },
  routeStats: { fontSize: 12, fontWeight: '700', color: '#38BDF8' },
  routeDurationText: { fontSize: 12, fontWeight: '700', color: '#10B981' },
  routeEtaText: { fontSize: 11, fontWeight: '600', color: '#FBBF24' },
  incidents: { marginTop: 6, marginLeft: 26 },
  incidentsTitle: { fontSize: 11, fontWeight: '700', color: '#EF4444' },
  incident: { fontSize: 11, color: '#F87171', marginTop: 1 },
  startNavigationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#10B981',
    borderRadius: 14,
    paddingVertical: 12,
    marginTop: 8,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  startNavigationBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.3,
  },
  recommendedRoute: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 2,
    borderColor: '#10B981',
  },
  cancelBtn: { marginTop: 10, padding: 15, alignItems: 'center' },
  cancelText: { fontSize: 16, color: '#666' },
  cleanDestinationCard: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 24 : 12,
    left: 12,
    right: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 12,
    zIndex: 900,
  },
  cleanDestinationCardMinimized: {
    paddingTop: 4,
    paddingBottom: 10,
    paddingHorizontal: 12,
    borderRadius: 18,
  },
  sheetDragZone: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 6,
    paddingBottom: 8,
  },
  sheetDragPill: {
    width: 44,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: 'rgba(148, 163, 184, 0.55)',
  },
  sheetDragHintText: {
    fontSize: 9,
    color: '#64748B',
    fontWeight: '700',
    marginTop: 2,
    letterSpacing: 0.3,
  },
  minNavGoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 4,
  },
  minNavGoText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  activeFilterSummaryPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderWidth: 1.2,
    borderColor: 'rgba(56, 189, 248, 0.45)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 6,
    elevation: 8,
  },
  activeFilterSummaryText: {
    color: '#E0F2FE',
    fontSize: 12,
    fontWeight: '700',
    maxWidth: 230,
  },
  destinationHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  destinationIconPod: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  destinationTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  destinationSubtitle: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },
  destinationCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(51, 65, 85, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  destinationLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  destinationLoadingText: {
    fontSize: 12,
    color: '#38BDF8',
    fontWeight: '600',
  },
  destinationRoutesScroll: {
    marginBottom: 6,
  },
  destinationRouteChip: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    backgroundColor: 'rgba(30, 41, 59, 0.85)',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    marginRight: 8,
    minWidth: 130,
  },
  destinationRouteChipActive: {
    backgroundColor: 'rgba(2, 132, 199, 0.28)',
    borderColor: '#38BDF8',
  },
  destinationRouteChipHazard: {
    borderColor: 'rgba(239, 68, 68, 0.65)',
  },
  destinationRouteChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  destinationRouteChipTextActive: {
    color: '#38BDF8',
    fontWeight: '800',
  },
  destinationRouteChipMeta: {
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 1,
  },
  destinationMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(51, 65, 85, 0.5)',
    marginBottom: 10,
  },
  metricItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metricVal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F1F5F9',
  },
  destinationActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  destinationStartBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#10B981',
    borderRadius: 14,
    paddingVertical: 12,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  destinationStartBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
  },
  destinationSimBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(2, 132, 199, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  destinationSimBtnText: {
    color: '#38BDF8',
    fontWeight: '700',
    fontSize: 12,
  },
  destinationDetailBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(30, 41, 59, 0.8)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  destinationBudgetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.3)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginBottom: 10,
  },
  destinationBudgetText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#34D399',
  },
  destinationWayletTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  destinationWayletTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FBBF24',
  },
  destinationOfflineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.8)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  destinationOfflineBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    borderColor: 'rgba(16, 185, 129, 0.5)',
  },
  destinationOfflineBtnText: {
    color: '#38BDF8',
    fontWeight: '700',
    fontSize: 12,
  },
  destinationOfflineBtnTextActive: {
    color: '#34D399',
  },
  noGpsBanner: {
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  noGpsText: { color: '#FFF', fontSize: 13, fontWeight: '500' },
  laneGuidanceWrapper: {
    alignSelf: 'center',
  },
  sectionRadarWrapper: {
    width: '100%',
  },
  markedPinWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 48,
    height: 56,
  },
  markedPinPulseRing: {
    position: 'absolute',
    top: 4,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(245, 158, 11, 0.35)',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
  },
  markedPinHead: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#D97706',
    borderWidth: 2.5,
    borderColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 6,
    elevation: 10,
    zIndex: 2,
  },
  markedPinArrow: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#D97706',
    marginTop: -2,
    zIndex: 1,
  },
  savedCustomPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    borderWidth: 2,
    borderColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 4,
    elevation: 8,
  },
  communityAlertBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.5,
    shadowRadius: 5,
    elevation: 9,
  },
  cruisingModePill: {
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#38BDF8',
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 10,
  },
  cruisingPulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#38BDF8',
    marginRight: 8,
  },
  cruisingModeText: {
    color: '#F0F9FF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  quickReportFloatingBtn: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 146 : 130,
    right: 14,
    zIndex: 9998,
    backgroundColor: '#F59E0B',
    borderRadius: 22,
    paddingVertical: 8,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 6,
    elevation: 10,
    borderWidth: 1.5,
    borderColor: '#FEF3C7',
  },
  quickReportFloatingText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  floatingModeSelector: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 194 : 178,
    right: 14,
    zIndex: 9998,
    flexDirection: 'column',
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderRadius: 22,
    padding: 3,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 8,
  },
  modeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 2,
  },
  modeBtnActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.35)',
    borderWidth: 1.5,
    borderColor: '#38BDF8',
  },
  modeIcon: {
    fontSize: 16,
  },
  altRouteEtaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#7DD3FC',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 4,
    elevation: 7,
  },
  activeRouteEtaBadge: {
    backgroundColor: '#2563EB',
    borderColor: '#DBEAFE',
    elevation: 9,
  },
  destinationFlagPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EF4444',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 5,
    elevation: 9,
  },
  altRouteEtaBadgeHazard: {
    borderColor: '#EF4444',
    backgroundColor: 'rgba(127, 29, 29, 0.92)',
  },
  altRouteEtaText: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '800',
  },
  altRouteEtaHazardText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontWeight: '800',
  },
  clearanceHazardPin: {
    alignItems: 'center',
  },
  clearanceHazardPinBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DC2626',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#FEE2E2',
    elevation: 8,
  },
  clearanceHazardPinText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  clearanceHazardPinNeedle: {
    width: 0,
    height: 0,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 6,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#DC2626',
  },
  clearanceHazardCallout: {
    backgroundColor: '#0F172A',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#DC2626',
    maxWidth: 220,
  },
  clearanceHazardCalloutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  clearanceHazardCalloutTitle: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '800',
  },
  clearanceHazardCalloutDesc: {
    color: '#E2E8F0',
    fontSize: 11,
    lineHeight: 15,
  },
  clearanceHazardCalloutMeta: {
    color: '#94A3B8',
    fontSize: 10,
    marginTop: 3,
  },
});

export default MapScreen;
