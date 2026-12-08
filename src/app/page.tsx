import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getDefaultRouteForRole, normalizeRole } from '@/lib/rbac';
import { getBusinessTypeCookieName } from '@/lib/business-profile';

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: memberships } = await supabase
    .from('store_members')
    .select('store_id, role, is_active')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (!memberships || memberships.length === 0) {
    redirect('/onboarding');
  }

  const activeMembership = memberships.find((m) => m.is_active !== false);
  if (!activeMembership) {
    redirect('/account-disabled');
  }

  let storeBusinessType: string | null = null;
  if (normalizeRole(activeMembership.role) === 'produksi') {
    const { data: storeRow } = await supabase
      .from('stores')
      .select('business_type')
      .eq('id', activeMembership.store_id)
      .maybeSingle();
    storeBusinessType = storeRow?.business_type ?? null;
    if (!storeBusinessType) {
      const cookieStore = await cookies();
      storeBusinessType =
        cookieStore.get(getBusinessTypeCookieName(activeMembership.store_id))?.value ?? null;
    }
  }

  redirect(getDefaultRouteForRole(activeMembership.role, storeBusinessType));
}
