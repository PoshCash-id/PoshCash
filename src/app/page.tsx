import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getDefaultRouteForRole } from '@/lib/rbac';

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

  redirect(getDefaultRouteForRole(activeMembership.role));
}
