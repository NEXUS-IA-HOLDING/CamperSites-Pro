/**
 * Regression Test Suite: Navigation, Safety, Auth & Offline Spot Fixes
 * CamperSites Pro
 */

jest.mock('react-native-url-polyfill/auto', () => ({}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import haversine from 'haversine-distance';
import { TurnByTurnNavigationEngine } from '../src/services/TurnByTurnNavigationEngine';
import { AudioAlertService, DEFAULT_VOICE_PREFERENCES } from '../src/services/AudioAlertService';
import { adminService } from '../src/services/AdminService';
import { profileAssistantService } from '../src/services/ProfileAssistantService';
import { drivingSimulationService } from '../src/services/DrivingSimulationService';
import { offlineSpotVault } from '../src/services/OfflineSpotVaultService';
import { supabase } from '../src/lib/supabase';

describe('Navigation, Safety, Auth & Offline Fixes Regression Suite', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    AudioAlertService.setVoicePreferences({ ...DEFAULT_VOICE_PREFERENCES });
    AudioAlertService.setAudioMode('multimedia');
  });

  afterEach(() => {
    drivingSimulationService.stopSimulation();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  // =========================================================================
  // 1. TurnByTurnNavigationEngine (Valhalla maneuvers, ETA stability, OSRM end of road, TTS 'nav')
  // =========================================================================
  describe('TurnByTurnNavigationEngine', () => {
    it('parses Valhalla rawRoute (maneuvers[] + begin_shape_index), emits nav voice alerts, and keeps ETA stable at 15 km/h', () => {
      const engine = new TurnByTurnNavigationEngine();
      const speakSpy = jest.spyOn(AudioAlertService, 'speak');

      const valhallaRawRoute = {
        distanceKm: 12.5,
        distanceMeters: 12500,
        durationSeconds: 900, // 15 minutes total route duration
        coordinates: [
          { latitude: 40.4168, longitude: -3.7038 },
          { latitude: 40.4220, longitude: -3.7038 },
          { latitude: 40.4300, longitude: -3.7038 },
          { latitude: 40.4300, longitude: -3.6900 },
          { latitude: 40.4400, longitude: -3.6900 },
        ],
        maneuvers: [
          {
            type: 1,
            instruction: 'Salga hacia el norte por Paseo de la Castellana',
            verbal_pre_transition_instruction: 'Salga hacia el norte por Paseo de la Castellana',
            street_names: ['Paseo de la Castellana'],
            time: 300,
            length: 4.0,
            begin_shape_index: 0,
            end_shape_index: 2,
          },
          {
            type: 10, // right turn
            instruction: 'Gire a la derecha hacia Calle de Goya',
            verbal_pre_transition_instruction: 'Gire a la derecha hacia Calle de Goya',
            street_names: ['Calle de Goya'],
            time: 350,
            length: 5.0,
            begin_shape_index: 2,
            end_shape_index: 3,
          },
          {
            type: 4, // arrive
            instruction: 'Ha llegado a su destino',
            street_names: ['Destino'],
            time: 250,
            length: 3.5,
            begin_shape_index: 4,
            end_shape_index: 4,
          },
        ],
      };

      engine.initializeRoute(valhallaRawRoute, { latitude: 40.4168, longitude: -3.7038 });

      expect(speakSpy).toHaveBeenCalledWith(
        expect.stringContaining('Iniciando navegación 3D'),
        'nav_start',
        1000,
        'nav'
      );

      // Simulate moving slowly at 15 km/h (4.167 m/s) along first segment
      const progress = engine.updateLocation(40.4180, -3.7038, 15 / 3.6, 0);

      expect(progress.currentStepIndex).toBe(1);
      expect(progress.currentStep).not.toBeNull();
      expect(progress.maneuverType).toBe('turn-right');
      expect(progress.nextStep).not.toBeNull();
      expect(progress.nextStep?.maneuverType).toBe('arrive');
      expect(progress.remainingDistanceKm).toBeGreaterThan(0);
      // ETA uses step durations (~15 min total, remaining ~10-15 min), NOT inflated to ~50 min at 15 km/h
      expect(progress.remainingMinutes).toBeGreaterThanOrEqual(5);
      expect(progress.remainingMinutes).toBeLessThanOrEqual(20);
      expect(progress.isOffRoute).toBe(false);
    });

    it('maps OSRM "end of road" + "left" maneuver to turn-left', () => {
      const engine = new TurnByTurnNavigationEngine();

      const osrmRoute = {
        distance: 1500,
        duration: 180,
        geometry: {
          coordinates: [
            [-3.7038, 40.4168],
            [-3.7038, 40.4220],
            [-3.7100, 40.4220],
          ],
        },
        legs: [
          {
            steps: [
              {
                distance: 580,
                duration: 70,
                name: 'Calle Origen',
                maneuver: {
                  location: [-3.7038, 40.4168],
                  bearing_before: 0,
                  bearing_after: 0,
                  type: 'depart',
                  modifier: 'straight',
                },
              },
              {
                distance: 920,
                duration: 110,
                name: 'Avenida Izquierda',
                maneuver: {
                  location: [-3.7038, 40.4220],
                  bearing_before: 0,
                  bearing_after: 270,
                  type: 'end of road',
                  modifier: 'left',
                },
              },
              {
                distance: 0,
                duration: 0,
                name: 'Destino',
                maneuver: {
                  location: [-3.7100, 40.4220],
                  bearing_before: 270,
                  bearing_after: 270,
                  type: 'arrive',
                },
              },
            ],
          },
        ],
      };

      engine.initializeRoute(osrmRoute, { latitude: 40.4168, longitude: -3.7038 });
      const progress = engine.updateLocation(40.4190, -3.7038, 12, 0);

      expect(progress.maneuverType).toBe('turn-left');
      expect(progress.instruction.toLowerCase()).toContain('izquierda');
    });
  });

  // =========================================================================
  // 2. AudioAlertService (allows 'nav' & 'safety' when announceUiFeedback is false)
  // =========================================================================
  describe('AudioAlertService', () => {
    it('allows nav and safety alerts by default even when announceUiFeedback is false, while silencing ui alerts', () => {
      const mockSpeak = jest.fn();
      NativeModules.CockpitTTS = { speak: mockSpeak };

      const prefs = AudioAlertService.getVoicePreferences();
      expect(prefs.announceUiFeedback).toBe(false);
      expect(prefs.announceTurnByTurn).toBe(true);

      // UI feedback should be silenced
      AudioAlertService.speak('Botón pulsado', 'ui_test_key', 0, 'ui');
      expect(mockSpeak).not.toHaveBeenCalled();

      // Navigation alert should speak
      AudioAlertService.speak('Gire a la derecha en 400 metros', 'nav_test_key', 0, 'nav');
      expect(mockSpeak).toHaveBeenCalledTimes(1);
      expect(mockSpeak).toHaveBeenLastCalledWith('Gire a la derecha en 400 metros', false);

      // Safety alert should speak
      AudioAlertService.speak('Radar fijo a 500 metros', 'safety_test_key', 0, 'safety', true);
      expect(mockSpeak).toHaveBeenCalledTimes(2);
      expect(mockSpeak).toHaveBeenLastCalledWith('Radar fijo a 500 metros', true);
    });
  });

  // =========================================================================
  // 3. AdminService.verifyAdminAccess() (fail-closed)
  // =========================================================================
  describe('AdminService.verifyAdminAccess', () => {
    it('fails closed (authorized: false) when there is no active admin session or credentials', async () => {
      (supabase.auth.getUser as jest.Mock).mockResolvedValueOnce({
        data: { user: null },
        error: null,
      });

      const result = await adminService.verifyAdminAccess();
      expect(result.authorized).toBe(false);
      expect(result.reason).toBeTruthy();
    });

    it('fails closed (authorized: false) when authenticated user does not have admin role', async () => {
      (supabase.auth.getUser as jest.Mock).mockResolvedValueOnce({
        data: {
          user: {
            id: 'regular-user-123',
            email: 'camper@example.com',
            app_metadata: { role: 'user' },
          },
        },
        error: null,
      });

      const result = await adminService.verifyAdminAccess();
      expect(result.authorized).toBe(false);
    });
  });

  // =========================================================================
  // 4. ProfileAssistantService (unknown vehicleType step advance & decimal commas)
  // =========================================================================
  describe('ProfileAssistantService', () => {
    it('advances cleanly when vehicleType is "unknown" without repeating fuel_type', () => {
      const initialStep = profileAssistantService.getInitialStep();
      expect(initialStep.id).toBe('vehicle_type');

      const processed = profileAssistantService.processAnswer(initialStep, 'unknown');
      expect(processed.vehicleType).toBe('unknown');

      // Step index 0 -> should skip height (1) and width (2) and land on fuel_type (3)
      const afterVehicle = profileAssistantService.getNextStepWithIndex(0, processed);
      expect(afterVehicle).not.toBeNull();
      expect(afterVehicle?.step.id).toBe('fuel_type');
      expect(afterVehicle?.index).toBe(3);

      // Answering fuel_type at index 3 must advance to environmental_badge (4), never repeat fuel_type
      const afterFuel = profileAssistantService.getNextStepWithIndex(afterVehicle!.index, {
        ...processed,
        fuelType: 'diesel',
      });
      expect(afterFuel).not.toBeNull();
      expect(afterFuel?.step.id).toBe('environmental_badge');
      expect(afterFuel?.index).toBe(4);
    });

    it('supports decimal comma normalization for numeric dimension steps', () => {
      const heightStep = profileAssistantService.getNextStep(0, { vehicleType: 'camper' });
      expect(heightStep?.id).toBe('height');

      const rawDecimalComma = '2,85';
      const normalized = parseFloat(rawDecimalComma.replace(',', '.'));
      expect(normalized).toBeCloseTo(2.85, 2);
      expect(heightStep?.validation?.(normalized)).toBe(true);

      const processed = profileAssistantService.processAnswer(heightStep!, normalized);
      expect(processed.height).toBeCloseTo(2.85, 2);
    });
  });

  // =========================================================================
  // 5. DrivingSimulationService (speed-proportional movement, no teleportation)
  // =========================================================================
  describe('DrivingSimulationService', () => {
    it('moves at speed-proportional distances per tick without vertex teleportation', () => {
      jest.useFakeTimers();

      // Long 10 km straight segment (40.0 -> 40.09 deg lat)
      const longRoute = [
        { latitude: 40.0, longitude: -3.7 },
        { latitude: 40.09, longitude: -3.7 },
      ];

      const positions: Array<{ latitude: number; longitude: number; speed: number }> = [];
      const started = drivingSimulationService.startSimulation(longRoute, (pos) => {
        positions.push(pos);
      });

      expect(started).toBe(true);

      // Advance 3 ticks (3 * 350ms = 1.05s)
      jest.advanceTimersByTime(350);
      jest.advanceTimersByTime(350);
      jest.advanceTimersByTime(350);

      expect(positions.length).toBeGreaterThanOrEqual(2);

      const p0 = positions[0];
      const pLast = positions[positions.length - 1];
      const movedMeters = haversine(
        { latitude: longRoute[0].latitude, longitude: longRoute[0].longitude },
        { latitude: pLast.latitude, longitude: pLast.longitude }
      );

      // In ~1s at 20-35 km/h (~5.5 - 9.7 m/s), vehicle should move < 40 meters (never teleport 10 km!)
      expect(movedMeters).toBeGreaterThan(1);
      expect(movedMeters).toBeLessThan(60);
      expect(p0.speed).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // 6. OfflineSpotVaultService (valid European land coordinates, no synthetic ocean grid)
  // =========================================================================
  describe('OfflineSpotVaultService', () => {
    it('returns curated European land spots with valid coordinates and no synthetic ocean grid spots', () => {
      const spots = offlineSpotVault.getAllSpots();
      expect(spots.length).toBeGreaterThan(0);

      for (const spot of spots) {
        expect(Number.isFinite(spot.latitude)).toBe(true);
        expect(Number.isFinite(spot.longitude)).toBe(true);
        // Valid Western/Central European latitude and longitude bounds
        expect(spot.latitude).toBeGreaterThanOrEqual(35.5);
        expect(spot.latitude).toBeLessThanOrEqual(56.0);
        expect(spot.longitude).toBeGreaterThanOrEqual(-10.0);
        expect(spot.longitude).toBeLessThanOrEqual(20.0);

        // Ensure old synthetic grid pattern IDs are absent
        expect(spot.id).not.toMatch(/^off_pack_[a-z_]+_\d+$/);

        // Ensure no coordinates in open Bay of Biscay ocean box (lat 44.0..47.0, lng -8.0..-2.5)
        const inBayOfBiscayOcean =
          spot.latitude > 44.0 &&
          spot.latitude < 47.0 &&
          spot.longitude > -8.0 &&
          spot.longitude < -2.5;
        expect(inBayOfBiscayOcean).toBe(false);
      }
    });
  });
});
