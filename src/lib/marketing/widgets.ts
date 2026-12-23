/** The building blocks of reports. A dashboard is an ordered list of these; the standard report is one too. */
export const WIDGETS = {
  subscribers: { name: 'Subscribers', size: 1 }, sent: { name: 'Messages delivered', size: 1 }, opened: { name: 'Open rate', size: 1 }, clicked: { name: 'Click rate', size: 1 },
  left: { name: 'Unsubscribe rate', size: 1 }, bounced: { name: 'Bounce rate', size: 1 }, orders: { name: 'Orders', size: 1 }, revenue: { name: 'Sales', size: 1 },
  activity: { name: 'Sent, opened and clicked over time', size: 4 }, growth: { name: 'Joined and left over time', size: 4 }, income: { name: 'Sales over time', size: 4 },
  campaigns: { name: 'Best campaigns by clicks', size: 2 }, earners: { name: 'Sales per campaign', size: 2 }, journeys: { name: 'Journeys', size: 2 }, forms: { name: 'Sign-ups per form', size: 2 }, pages: { name: 'Results of landing pages', size: 2 },
  devices: { name: 'What people read on', size: 2 }, countries: { name: 'Where subscribers are', size: 2 }, lifecycle: { name: 'Stages of your contacts', size: 2 }, sources: { name: 'Where contacts came from', size: 2 },
} as const;
export type WidgetType = keyof typeof WIDGETS;
export interface Widget { id: string; type: string; title?: string }
export const isWidget = (type: string): type is WidgetType => Object.hasOwn(WIDGETS, type);
export const STANDARD: Widget[] = (Object.keys(WIDGETS) as WidgetType[]).map((type) => ({ id: type, type }));
