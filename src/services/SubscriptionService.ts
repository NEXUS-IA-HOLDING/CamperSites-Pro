/**
 * SubscriptionService.ts — Gestión Freemium fail-closed (ADR-0004)
 * CamperSites Pro - NEXUS AI HOLDING
 *
 * REGLA DE SEGURIDAD:
 * - El cliente NUNCA se auto-otorga el plan Pro ni confía en `user_metadata.plan`
 *   ni en un valor plano de AsyncStorage escrito desde la UI.
 * - El acceso Pro solo se concede cuando existe una verificación controlada por
 *   el servidor (`user.app_metadata.plan` o fila activa en `user_subscriptions`),
 *   con fecha de caducidad válida en el futuro.
 * - Los pagos reales se procesan mediante enlaces oficiales de PayPal.
 */

import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppConfig } from '../config/AppConfig';
import { supabase } from '../lib/supabase';

export type SubscriptionPlanId = 'free' | 'pro_monthly' | 'pro_annual' | 'lifetime';

export type SubscriptionVerificationSource =
  | 'supabase_app_metadata'
  | 'supabase_table'
  | 'offline_cache'
  | 'none';

export interface SubscriptionStatus {
  plan: SubscriptionPlanId;
  isPro: boolean;
  source: SubscriptionVerificationSource;
  expiresAt?: string;
  verifiedAt: string;
}

const VERIFIED_SUBSCRIPTION_KEY = '@camper_verified_subscription';
const LEGACY_PLAN_KEY = '@camper_user_plan';
const MEMORY_CACHE_TTL_MS = 5 * 60 * 1000;
const OFFLINE_CACHE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const SERVER_PRO_PLANS = new Set<string>([
  'pro',
  'premium',
  'pro_monthly',
  'pro_annual',
  'lifetime',
  'lifetime_vip',
]);

function normalizePlan(rawPlan: unknown): SubscriptionPlanId {
  const val = typeof rawPlan === 'string' ? rawPlan.trim().toLowerCase() : '';
  if (val === 'pro_annual' || val === 'annual' || val === 'premium_annual') {
    return 'pro_annual';
  }
  if (val === 'lifetime' || val === 'lifetime_vip') {
    return 'lifetime';
  }
  if (SERVER_PRO_PLANS.has(val)) {
    return 'pro_monthly';
  }
  return 'free';
}

function isFutureOrNoExpiry(expiresAt?: unknown): boolean {
  if (expiresAt === undefined || expiresAt === null || expiresAt === '') {
    return true;
  }
  if (typeof expiresAt !== 'string') {
    return false;
  }
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) {
    return false;
  }
  return parsed > Date.now();
}

export class SubscriptionService {
  private memoryCache: { status: SubscriptionStatus; fetchedAt: number } | null = null;

  public clearCache(): void {
    this.memoryCache = null;
  }

  private async persistStatus(status: SubscriptionStatus): Promise<void> {
    this.memoryCache = { status, fetchedAt: Date.now() };
    try {
      if (status.isPro) {
        await AsyncStorage.setItem(VERIFIED_SUBSCRIPTION_KEY, JSON.stringify(status));
        await AsyncStorage.setItem(LEGACY_PLAN_KEY, status.plan);
      } else {
        await AsyncStorage.removeItem(VERIFIED_SUBSCRIPTION_KEY);
        await AsyncStorage.setItem(LEGACY_PLAN_KEY, 'free');
      }
    } catch {
      // No bloquear la UX si AsyncStorage no está disponible temporalmente
    }
  }

  private async readOfflineVerifiedCache(): Promise<SubscriptionStatus | null> {
    try {
      const raw = await AsyncStorage.getItem(VERIFIED_SUBSCRIPTION_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<SubscriptionStatus>;
      if (
        parsed.isPro !== true ||
        (parsed.source !== 'supabase_app_metadata' && parsed.source !== 'supabase_table') ||
        !parsed.verifiedAt ||
        !isFutureOrNoExpiry(parsed.expiresAt)
      ) {
        return null;
      }
      const verifiedMs = Date.parse(parsed.verifiedAt);
      if (Number.isNaN(verifiedMs) || Date.now() - verifiedMs > OFFLINE_CACHE_MAX_AGE_MS) {
        return null;
      }
      return {
        plan: normalizePlan(parsed.plan),
        isPro: true,
        source: 'offline_cache',
        expiresAt: parsed.expiresAt,
        verifiedAt: parsed.verifiedAt,
      };
    } catch {
      return null;
    }
  }

  /**
   * Obtiene el estado real y verificado de suscripción (fail-closed por defecto).
   */
  public async getVerifiedSubscription(forceRefresh = false): Promise<SubscriptionStatus> {
    if (
      !forceRefresh &&
      this.memoryCache &&
      Date.now() - this.memoryCache.fetchedAt < MEMORY_CACHE_TTL_MS &&
      isFutureOrNoExpiry(this.memoryCache.status.expiresAt)
    ) {
      return this.memoryCache.status;
    }

    const nowIso = new Date().toISOString();
    const freeStatus: SubscriptionStatus = {
      plan: 'free',
      isPro: false,
      source: 'none',
      verifiedAt: nowIso,
    };

    try {
      const { data, error } = await supabase.auth.getUser();
      if (error) {
        throw error;
      }

      const user = data?.user;
      if (!user) {
        await this.persistStatus(freeStatus);
        return freeStatus;
      }

      // 1) Únicamente `app_metadata` (controlado por servidor; nunca `user_metadata`)
      const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
      const rawAppPlan = appMeta.plan;
      const appExpiresAt = typeof appMeta.plan_expires_at === 'string' ? appMeta.plan_expires_at : undefined;
      if (
        typeof rawAppPlan === 'string' &&
        SERVER_PRO_PLANS.has(rawAppPlan.trim().toLowerCase()) &&
        isFutureOrNoExpiry(appExpiresAt)
      ) {
        const verified: SubscriptionStatus = {
          plan: normalizePlan(rawAppPlan),
          isPro: true,
          source: 'supabase_app_metadata',
          ...(appExpiresAt ? { expiresAt: appExpiresAt } : {}),
          verifiedAt: nowIso,
        };
        await this.persistStatus(verified);
        return verified;
      }

      // 2) Tabla opcional `user_subscriptions` (si está desplegada con RLS)
      try {
        const subResult = await supabase
          .from('user_subscriptions')
          .select('plan,status,expires_at')
          .eq('user_id', user.id)
          .eq('status', 'active')
          .maybeSingle();

        const row = subResult?.data as { plan?: string; status?: string; expires_at?: string | null } | null;
        if (
          !subResult?.error &&
          row &&
          row.status === 'active' &&
          typeof row.plan === 'string' &&
          SERVER_PRO_PLANS.has(row.plan.trim().toLowerCase()) &&
          isFutureOrNoExpiry(row.expires_at)
        ) {
          const verified: SubscriptionStatus = {
            plan: normalizePlan(row.plan),
            isPro: true,
            source: 'supabase_table',
            ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
            verifiedAt: nowIso,
          };
          await this.persistStatus(verified);
          return verified;
        }
      } catch {
        // Tabla aún no disponible o sin permisos: continuar fail-closed
      }

      // Usuario autenticado y verificado en servidor sin suscripción activa
      await this.persistStatus(freeStatus);
      return freeStatus;
    } catch {
      // Solo ante fallo de red/offline se consulta la caché previamente verificada
      const cached = await this.readOfflineVerifiedCache();
      if (cached) {
        this.memoryCache = { status: cached, fetchedAt: Date.now() };
        return cached;
      }
      this.memoryCache = { status: freeStatus, fetchedAt: Date.now() };
      return freeStatus;
    }
  }

  public async isProUser(forceRefresh = false): Promise<boolean> {
    const status = await this.getVerifiedSubscription(forceRefresh);
    return status.isPro;
  }

  public async openProCheckout(): Promise<boolean> {
    try {
      await Linking.openURL(AppConfig.PAYMENTS.PAYPAL_PRO_URL);
      return true;
    } catch {
      return false;
    }
  }

  public async openCoffeeCheckout(): Promise<boolean> {
    try {
      await Linking.openURL(AppConfig.PAYMENTS.PAYPAL_COFFEE_URL);
      return true;
    } catch {
      return false;
    }
  }
}

export const subscriptionService = new SubscriptionService();
export default subscriptionService;
