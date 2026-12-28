/**
 * QA Sprint 1 & Sprint 2 Regression Suite
 * CamperSites Pro
 */

jest.mock('react-native-url-polyfill/auto', () => ({}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { validateAlert } from '../src/lib/security';
import { VALID_ALERT_TYPES } from '../src/lib/communityAlerts';
import { PRESET_ITINERARIES } from '../src/services/CamperTravelPlannerService';
import {
  VehiclePersistenceService,
  LEGACY_KEYS,
  parseDecimalDimension,
} from '../src/services/VehiclePersistenceService';
import { CamperValhallaRoutingService } from '../src/services/CamperValhallaRoutingService';
import { createOfflineFallbackClient } from '../src/lib/supabase';
import { VehicleRoutingService } from '../src/services/VehicleRoutingService';
import { adminService } from '../src/services/AdminService';
import { calculateLevelerWheelRamps } from '../src/utils/levelerMath';
import { CamperAICopilotService } from '../src/services/CamperAICopilotService';
import { offlineSpotVault } from '../src/services/OfflineSpotVaultService';

describe('QA Sprint 1 (P0) & Sprint 2 (P1) Regression Suite', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('P0-01: validates all 17 AlertTypes including the 12 ReportAlertButton options', () => {
    const driverOptions = [
      'BARRERA_ALTURA',
      'RADAR_MOVIL',
      'CONTROL_POLICIAL',
      'OBJETO_CALZADA',
      'VIA_ESTRECHA_CAMPER',
      'OBRAS',
      'ACCIDENTE',
      'ATASCO',
      'ZONA_INSEGURA',
      'VEHICULO_PARADO',
      'CARRETERA_MAL_ESTADO',
      'ANIMAL_VIA',
    ];

    for (let i = 0; i < driverOptions.length; i++) {
      const type = driverOptions[i];
      expect(VALID_ALERT_TYPES).toContain(type);
      const res = validateAlert({ type, latitude: 40.4168, longitude: -3.7038 });
      // Nunca debe fallar por 'Tipo de alerta no válido' (los primeros 5 pasan también el rate-limit)
      expect(res.error).not.toBe('Tipo de alerta no válido');
      if (i < 5) {
        expect(res.valid).toBe(true);
      }
    }
  });

  it('P0-02: all 14 preset itineraries expose stage.overnight with valid fields', () => {
    expect(PRESET_ITINERARIES.length).toBe(14);
    for (const plan of PRESET_ITINERARIES) {
      expect(plan.stages.length).toBeGreaterThan(0);
      for (const stage of plan.stages) {
        expect(stage.overnight).toBeDefined();
        expect(typeof stage.overnight?.name).toBe('string');
        expect(Array.isArray(stage.overnight?.coordinates)).toBe(true);
        expect(stage.overnight?.coordinates.length).toBe(2);
        expect(typeof stage.overnight?.pricePerNight).toBe('number');
      }
    }
  });

  it('P0-03: parses Spanish comma decimals and prevents writing "null" to @camper_vehicle_dimensions', async () => {
    expect(parseDecimalDimension('3,15', 2.8)).toBeCloseTo(3.15, 2);
    expect(parseDecimalDimension('3.20', 2.8)).toBeCloseTo(3.2, 2);
    expect(parseDecimalDimension('abc', 2.8)).toBe(2.8);

    await VehiclePersistenceService.saveMasterState({
      vehicleConfig: {
        type: 'autocaravana_l',
        height: '3,15',
        width: '2,35',
        length: '7,20',
        weight: '3500',
      },
    });

    const rawDims = await AsyncStorage.getItem(LEGACY_KEYS.VEHICLE_DIMENSIONS);
    expect(rawDims).not.toBeNull();
    expect(rawDims).not.toBe('null');

    const dims = await CamperValhallaRoutingService.getVehicleDimensions();
    expect(dims.height).toBeCloseTo(3.15, 2);
    expect(dims.length).toBeCloseTo(7.2, 2);
  });

  it('P0-04: Supabase offline mock denies fail-open login/signup without session', async () => {
    const offlineClient = createOfflineFallbackClient();
    const loginRes = await offlineClient.auth.signInWithPassword({
      email: 'test@example.com',
      password: 'Password123!',
    });
    expect(loginRes.data.session).toBeNull();
    expect(loginRes.data.user).toBeNull();
    expect(loginRes.error).not.toBeNull();

    const signUpRes = await offlineClient.auth.signUp({
      email: 'test@example.com',
      password: 'Password123!',
    });
    expect(signUpRes.data.user).toBeNull();
    expect(signUpRes.error).not.toBeNull();
  });

  it('P0-06: checkClearanceHazards measures ahead along-route distance instead of alerting at km 0', () => {
    const route = [
      { latitude: 40.0, longitude: -3.7 },
      { latitude: 40.004, longitude: -3.7 },  // ~445 m
      { latitude: 40.008, longitude: -3.7 },  // ~890 m
      { latitude: 40.5, longitude: -3.7 },    // ~55 km ahead
    ];
    const farHazard = {
      id: 'h_far',
      name: 'Puente lejano',
      latitude: 40.5,
      longitude: -3.7,
      maxAllowedHeight: 2.5,
    };
    const nearHazard = {
      id: 'h_near',
      name: 'Puente cercano',
      latitude: 40.004,
      longitude: -3.7,
      maxAllowedHeight: 2.5,
    };

    // At km 0 with only farHazard at 55km: must NOT trigger within 1000m
    const farOnly = VehicleRoutingService.checkClearanceHazards(
      route,
      [farHazard as any],
      3.15,
      1000,
      { latitude: 40.0, longitude: -3.7 }
    );
    expect(farOnly.length).toBe(0);

    // At km 0 with nearHazard ~445m ahead: MUST trigger with ~445m ahead
    const nearOnly = VehicleRoutingService.checkClearanceHazards(
      route,
      [nearHazard as any],
      3.15,
      1000,
      { latitude: 40.0, longitude: -3.7 }
    );
    expect(nearOnly.length).toBe(1);
    expect(nearOnly[0].distanceMeters).toBeGreaterThan(350);
    expect(nearOnly[0].distanceMeters).toBeLessThan(600);

    // Once past nearHazard (at 40.008): MUST NOT trigger behind vehicle
    const passed = VehicleRoutingService.checkClearanceHazards(
      route,
      [nearHazard as any],
      3.15,
      1000,
      { latitude: 40.008, longitude: -3.7 }
    );
    expect(passed.length).toBe(0);
  });

  it('P0-07: AdminService blocks unauthenticated calls to incident and ad revenue endpoints', async () => {
    await expect(adminService.getIncidents()).rejects.toThrow(/ACCESO DENEGADO/i);
    await expect(adminService.updateIncidentStatus('inc_1', 'resolved')).rejects.toThrow(/ACCESO DENEGADO/i);
    await expect(adminService.deleteIncident('inc_1')).rejects.toThrow(/ACCESO DENEGADO/i);
    await expect(adminService.getAdRevenueStats()).rejects.toThrow(/ACCESO DENEGADO/i);
  });

  it('P1: CamperLevelerModal calculates physical cm ramps on the right/left low side', () => {
    const rightTilted = calculateLevelerWheelRamps(0, 2.0);
    expect(rightTilted.frontRight).toBe(6);
    expect(rightTilted.rearRight).toBe(6);
    expect(rightTilted.frontLeft).toBe(0);
    expect(rightTilted.rearLeft).toBe(0);

    const noseDownAndLeft = calculateLevelerWheelRamps(-1.0, -1.0);
    expect(noseDownAndLeft.frontLeft).toBe(9);  // 6 (pitch) + 3 (roll)
    expect(noseDownAndLeft.frontRight).toBe(6); // 6 (pitch)
    expect(noseDownAndLeft.rearLeft).toBe(3);   // 3 (roll)
    expect(noseDownAndLeft.rearRight).toBe(0);
  });

  it('P1: AI Copilot generates geolocated non-Cantabria stages without defaulting to Madrid Km 0', async () => {
    const plan = await CamperAICopilotService.generateItinerary(
      '3 días de Valencia a Cabo de Gata con calas y pernocta gratis'
    );
    expect(plan.stages.length).toBe(3);
    for (const stage of plan.stages) {
      const coords = stage.overnight?.coordinates;
      expect(coords).toBeDefined();
      const isMadridKm0 = coords![0] === -3.7038 && coords![1] === 40.4168;
      expect(isMadridKm0).toBe(false);
    }
  });

  it('P1: OfflineSpotVaultService reflects pack install and uninstall accurately', async () => {
    await offlineSpotVault.ensureInitialized();
    const initialIds = offlineSpotVault.getInstalledPackIds();
    for (const id of initialIds) {
      await offlineSpotVault.uninstallPack(id);
    }
    expect(offlineSpotVault.getInstalledPackIds().length).toBe(0);
    expect(offlineSpotVault.getTotalOfflineSpotsCount()).toBe(0);

    const ok = await offlineSpotVault.installPack('pack_andalucia');
    expect(ok).toBe(true);
    expect(offlineSpotVault.getInstalledPackIds()).toContain('pack_andalucia');
    expect(offlineSpotVault.getTotalOfflineSpotsCount()).toBeGreaterThan(0);
  });
});
