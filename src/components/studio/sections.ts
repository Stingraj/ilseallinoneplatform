import {
  Building2,
  FileStack,
  Globe,
  Images,
  KeyRound,
  LayoutDashboard,
  Mail,
  Palette,
  Search,
  Settings2,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface StudioSection {
  key: string;
  name: string;
  href: string;
  icon: LucideIcon;
  /** Section accent, used for the active nav pill, page header band and highlights. */
  accent: string;
  /** Paths (prefixes) that belong to this section. */
  match: string[];
  links?: { name: string; href: string; /** Hidden from invited team members and customers. */ ownerOnly?: boolean }[];
}

export const STUDIO_SECTIONS: StudioSection[] = [
  { key: 'overview', name: 'Overview', href: '/studio', icon: LayoutDashboard, accent: '#B9A2FF', match: [] },
  {
    key: 'painting',
    name: 'Painting',
    href: '/studio/painting',
    icon: Palette,
    accent: '#F58CC8',
    match: ['/studio/painting'],
    links: [
      { name: 'Diary & painting time', href: '/studio/painting' },
      { name: 'Helper notes', href: '/studio/painting/notes' },
    ],
  },
  {
    key: 'website',
    name: 'Website',
    href: '/studio/website',
    icon: Globe,
    accent: '#F36C65',
    match: ['/studio/website'],
    links: [
      { name: 'Presentation', href: '/studio/website' },
      { name: 'Artist profile', href: '/studio/website/profile' },
      { name: 'Link in bio', href: '/studio/website/links' },
    ],
  },
  {
    key: 'archive',
    name: 'Artwork Archive',
    href: '/studio/archive',
    icon: Images,
    accent: '#5B8DEF',
    match: ['/studio/archive'],
    links: [
      { name: 'Artworks & PDFs', href: '/studio/archive' },
      { name: 'Complete catalogue', href: '/studio/archive/catalog' },
      { name: 'Certificates', href: '/studio/archive/certificates' },
      { name: 'Add artwork', href: '/studio/archive/new' },
    ],
  },
  {
    key: 'marketing',
    name: 'Marketing',
    href: '/studio/marketing',
    icon: Mail,
    accent: '#F6CE61',
    match: ['/studio/marketing', '/studio/email'],
    links: [
      { name: 'Overview', href: '/studio/marketing' },
      { name: 'Campaigns', href: '/studio/marketing/campaigns' },
      { name: 'Journeys', href: '/studio/marketing/journeys' },
      { name: 'Audience', href: '/studio/marketing/audience' },
      { name: 'Segments', href: '/studio/marketing/segments' },
      { name: 'Templates', href: '/studio/marketing/templates' },
      { name: 'Forms & surveys', href: '/studio/marketing/forms' },
      { name: 'Landing pages', href: '/studio/marketing/pages' },
      { name: 'Social', href: '/studio/marketing/social' },
      { name: 'Content & AI', href: '/studio/marketing/content' },
      { name: 'Shop', href: '/studio/marketing/shop' },
      { name: 'Reports', href: '/studio/marketing/reports' },
      { name: 'Integrations', href: '/studio/marketing/integrations' },
      { name: 'Developers', href: '/studio/marketing/developers' },
      { name: 'Settings', href: '/studio/marketing/settings' },
      { name: 'Plan & billing', href: '/studio/marketing/billing' },
      { name: 'Quick send (n8n)', href: '/studio/email', ownerOnly: true },
      { name: 'Platform', href: '/studio/marketing/platform', ownerOnly: true },
    ],
  },
  {
    key: 'sales',
    name: 'Collectors & Sales',
    href: '/studio/collectors',
    icon: Users,
    accent: '#7FD8B0',
    match: ['/studio/collectors', '/studio/sales', '/studio/enquiries', '/studio/invoices', '/studio/reports'],
    links: [
      { name: 'Collectors', href: '/studio/collectors' },
      { name: 'Enquiries', href: '/studio/enquiries' },
      { name: 'Sales tracker', href: '/studio/sales' },
      { name: 'Invoices & quotes', href: '/studio/invoices' },
      { name: 'Reports', href: '/studio/reports' },
    ],
  },
  {
    key: 'exhibitions',
    name: 'Exhibitions',
    href: '/studio/exhibitions',
    icon: Building2,
    accent: '#FFB38A',
    match: ['/studio/exhibitions', '/studio/viewing-rooms'],
    links: [
      { name: 'Exhibitions', href: '/studio/exhibitions' },
      { name: 'Viewing rooms', href: '/studio/viewing-rooms' },
    ],
  },
  { key: 'tools', name: 'PDF & Tools', href: '/studio/tools', icon: FileStack, accent: '#C9B8F5', match: ['/studio/tools'], links: [{ name: 'PDFs & pictures', href: '/studio/tools' }, { name: 'Share files', href: '/studio/tools/shares' }] },
];

/** Not in the menu's list: these are reached from the bottom and the top of the page. */
const EXTRA: StudioSection[] = [
  { key: 'account', name: 'Your account', href: '/studio/account', icon: KeyRound, accent: '#CBD5E1', match: [] },
  { key: 'settings', name: 'Studio settings', href: '/studio/settings', icon: Settings2, accent: '#CBD5E1', match: [] },
  { key: 'search', name: 'Search', href: '/studio/search', icon: Search, accent: '#CBD5E1', match: [] },
];

/** People who only use the marketing platform see nothing else of the studio. */
export const sectionsFor = (owner: boolean) => (owner ? STUDIO_SECTIONS : STUDIO_SECTIONS.filter((s) => s.key === 'marketing').map((s) => ({ ...s, links: s.links?.filter((l) => !l.ownerOnly) })));

export function findSection(pathname: string): StudioSection {
  return (
    EXTRA.find((section) => section.href === pathname) ??
    STUDIO_SECTIONS.find((section) => section.match.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) ??
    STUDIO_SECTIONS[0]
  );
}
