/**
 * WhatsApp only lets a business write first with a text it has approved. These are those texts.
 * After changing one, give it a new name and have it approved again (see docs/whatsapp.md).
 * WhatsApp refuses a text that starts or ends with a gap.
 */
export const WHATSAPP_TEMPLATES = {
  family_payment_due: {
    text: 'Hello {{1}}. Your {{2}} contribution of {{3}} is due by {{4}}. If you have already paid, please tell the treasurer.',
    example: ['Amina', 'Our Family', 'KES 1,500', '31 March 2027'],
  },
  family_payment_late: {
    text: 'Hello {{1}}. {{2}} of your {{3}} contributions is overdue. Please pay when you can, or talk to the treasurer.',
    example: ['Amina', 'KES 1,500', 'Our Family'],
  },
  family_event_reminder: {
    text: 'Reminder from {{1}}: {{2}}, {{3}}. Sign in to the family website for the details.',
    example: ['Our Family', 'Family meeting', 'Saturday 3 April at 10:00, Community hall'],
  },
  family_event_cancelled: {
    text: 'Message from {{1}}: {{2}} on {{3}} has been cancelled.',
    example: ['Our Family', 'Family meeting', 'Saturday 3 April at 10:00'],
  },
} as const;

export const TEMPLATE_LANGUAGE = 'en';

export interface FilledTemplate {
  name: keyof typeof WHATSAPP_TEMPLATES;
  /** One for each gap, in order */
  values: string[];
}

/** WhatsApp refuses line breaks and long runs of spaces inside a gap. */
export function fillTemplate(name: FilledTemplate['name'], ...values: string[]): FilledTemplate {
  return { name, values: values.map((value) => value.replace(/\s+/g, ' ').trim()) };
}

export function templateText({ name, values }: FilledTemplate): string {
  return WHATSAPP_TEMPLATES[name].text.replace(/\{\{(\d)\}\}/g, (_, gap: string) => values[Number(gap) - 1]!);
}
