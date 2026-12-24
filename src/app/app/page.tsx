import { PhoneApp } from '@/components/phone/phone-app';

/**
 * The phone app. This page is the same for everybody and holds nothing private: a phone keeps it to open without a
 * signal. What belongs to the studio comes from /api/app, which only answers its owner.
 */
export const dynamic = 'force-static';

export default function AppPage() {
  return <PhoneApp />;
}
