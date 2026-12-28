import fs from 'fs';
import path from 'path';
import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: jest.fn(),
    },
    from: jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
    })),
  },
}));

import { AppConfig } from '../src/config/AppConfig';
import { subscriptionService } from '../src/services/SubscriptionService';
import { supabase } from '../src/lib/supabase';

const ROOT = path.resolve(__dirname, '..');

describe('SubscriptionService & Fail-Closed Freemium Flow (ADR-0004)', () => {
  beforeEach(async () => {
    subscriptionService.clearCache();
    await AsyncStorage.clear();
    jest.restoreAllMocks();
  });

  it('uses live PayPal Payment Links for Plan Pro and Coffee support', () => {
    expect(AppConfig.PAYMENTS.PAYPAL_PRO_URL).toBe(
      'https://www.paypal.com/ncp/payment/PLB-X6QRMJUUEGNX'
    );
    expect(AppConfig.PAYMENTS.PAYPAL_COFFEE_URL).toBe(
      'https://www.paypal.com/ncp/payment/PLB-ALAYKCUSJDRK'
    );
  });

  it('fails closed (isPro: false) when user is unauthenticated', async () => {
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: null },
      error: null,
    } as any);

    const status = await subscriptionService.getVerifiedSubscription(true);
    expect(status.isPro).toBe(false);
    expect(status.plan).toBe('free');
  });

  it('fails closed when ONLY client-writable user_metadata.plan or AsyncStorage is set', async () => {
    await AsyncStorage.setItem('@camper_user_plan', 'premium');
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: {
        user: {
          id: 'user-123',
          user_metadata: { plan: 'premium' },
          app_metadata: {},
        },
      },
      error: null,
    } as any);

    const status = await subscriptionService.getVerifiedSubscription(true);
    expect(status.isPro).toBe(false);
    expect(status.plan).toBe('free');
    expect(await AsyncStorage.getItem('@camper_user_plan')).toBe('free');
  });

  it('grants Pro when server-controlled app_metadata has active non-expired plan', async () => {
    const futureExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: {
        user: {
          id: 'user-pro',
          app_metadata: { plan: 'pro_annual', plan_expires_at: futureExpiry },
        },
      },
      error: null,
    } as any);

    const status = await subscriptionService.getVerifiedSubscription(true);
    expect(status.isPro).toBe(true);
    expect(status.plan).toBe('pro_annual');
    expect(status.source).toBe('supabase_app_metadata');
  });

  it('revokes Pro when server-controlled app_metadata.plan_expires_at is in the past', async () => {
    const pastExpiry = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    jest.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: {
        user: {
          id: 'user-expired',
          app_metadata: { plan: 'pro_monthly', plan_expires_at: pastExpiry },
        },
      },
      error: null,
    } as any);

    const status = await subscriptionService.getVerifiedSubscription(true);
    expect(status.isPro).toBe(false);
    expect(status.plan).toBe('free');
  });

  it('opens the live PayPal checkout URLs via Linking.openURL', async () => {
    const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);

    expect(await subscriptionService.openProCheckout()).toBe(true);
    expect(openSpy).toHaveBeenCalledWith('https://www.paypal.com/ncp/payment/PLB-X6QRMJUUEGNX');

    expect(await subscriptionService.openCoffeeCheckout()).toBe(true);
    expect(openSpy).toHaveBeenCalledWith('https://www.paypal.com/ncp/payment/PLB-ALAYKCUSJDRK');
  });

  it('PlanSelectionScreen never self-grants premium in AsyncStorage or supabase.auth.updateUser', () => {
    const source = fs.readFileSync(
      path.join(ROOT, 'src/screens/PlanSelectionScreen.tsx'),
      'utf8'
    );
    expect(source).not.toContain('updateUser');
    expect(source).not.toMatch(/setItem\(\s*['"]@camper_user_plan['"]\s*,\s*selectedPlan/);
    expect(source).not.toMatch(/setItem\(\s*['"]@camper_user_plan['"]\s*,\s*['"]premium['"]/);
  });
});
