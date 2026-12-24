/** The family policy settings an administrator can edit. */
export type SettingType = 'text' | 'integer' | 'money' | 'date-in-year' | 'choice';

export interface SettingDefinition {
  key: string;
  group: 'Family' | 'Membership' | 'Contributions' | 'Education' | 'Approvals' | 'Well-being' | 'Messages' | 'Record checks';
  label: string;
  help?: string;
  type: SettingType;
  default: string | number;
  min?: number;
  max?: number;
  choices?: { value: string; label: string }[];
}

const ON_OFF = [
  { value: 'ON', label: 'Send them' },
  { value: 'OFF', label: 'Do not send them' },
];

/** Money settings are whole cents. Dates in the year are written MM-DD. */
export const SETTING_DEFINITIONS = [
  { key: 'family.name', group: 'Family', label: 'Family name', type: 'text', default: 'Our Family' },
  { key: 'family.currency', group: 'Family', label: 'Currency', type: 'text', default: 'KES' },
  {
    key: 'membership.numberPrefix',
    group: 'Membership',
    label: 'Letters before each member number',
    help: 'Used for new members only. Existing numbers never change.',
    type: 'text',
    default: 'M',
  },
  {
    key: 'finance.yearStart',
    group: 'Contributions',
    label: 'Financial year starts on',
    type: 'date-in-year',
    default: '01-01',
  },
  {
    key: 'contributions.yearlyAmount',
    group: 'Contributions',
    label: 'Yearly contribution',
    type: 'money',
    default: 0,
    min: 0,
  },
  {
    key: 'contributions.dueDate',
    group: 'Contributions',
    label: 'Yearly contribution due by',
    type: 'date-in-year',
    default: '03-31',
  },
  {
    key: 'contributions.educationAmount',
    group: 'Contributions',
    label: 'Education Fund contribution',
    type: 'money',
    default: 0,
    min: 0,
  },
  {
    key: 'contributions.educationFrequency',
    group: 'Contributions',
    label: 'Education Fund contribution is paid',
    type: 'choice',
    default: 'YEARLY',
    choices: [
      { value: 'MONTHLY', label: 'Every month' },
      { value: 'QUARTERLY', label: 'Every three months' },
      { value: 'YEARLY', label: 'Every year' },
    ],
  },
  {
    key: 'contributions.minimumAge',
    group: 'Contributions',
    label: 'Members contribute from age',
    type: 'integer',
    default: 18,
    min: 18,
    max: 100,
  },
  {
    key: 'contributions.exemptFromAge',
    group: 'Contributions',
    label: 'Members are exempt from age',
    help: 'Enter 0 if age does not exempt anyone.',
    type: 'integer',
    default: 70,
    min: 0,
    max: 120,
  },
  {
    key: 'education.minimumAge',
    group: 'Education',
    label: 'School-going from age',
    type: 'integer',
    default: 4,
    min: 0,
    max: 30,
  },
  {
    key: 'education.maximumAge',
    group: 'Education',
    label: 'School-going up to age',
    type: 'integer',
    default: 25,
    min: 5,
    max: 60,
  },
  {
    key: 'bursary.yearlyLimit',
    group: 'Education',
    label: 'Most a student can receive in bursaries each year',
    type: 'money',
    default: 0,
    min: 0,
  },
  {
    key: 'approvals.required',
    group: 'Approvals',
    label: 'Approvals needed for each bursary and expense',
    type: 'integer',
    default: 2,
    min: 1,
    max: 10,
  },
  {
    key: 'welfare.elderlyAge',
    group: 'Well-being',
    label: 'Suggest check-ins for members from age',
    type: 'integer',
    default: 70,
    min: 50,
    max: 120,
  },
  {
    key: 'welfare.checkInDays',
    group: 'Well-being',
    label: 'Usual number of days between check-ins',
    type: 'integer',
    default: 30,
    min: 1,
    max: 366,
  },
  {
    key: 'messages.channel',
    group: 'Messages',
    label: 'Send reminders by',
    help: 'WhatsApp and SMS cost money. Email usually does not. WhatsApp is used only for contributions and events.',
    type: 'choice',
    default: 'WHATSAPP_FIRST',
    choices: [
      { value: 'WHATSAPP_FIRST', label: 'WhatsApp, or SMS when it cannot be used' },
      { value: 'WHATSAPP_AND_SMS', label: 'Both WhatsApp and SMS' },
      { value: 'SMS_FIRST', label: 'SMS, or email when there is no phone number' },
      { value: 'EMAIL_FIRST', label: 'Email, or SMS when there is no email address' },
      { value: 'BOTH', label: 'Both SMS and email' },
    ],
  },
  { key: 'messages.birthday', group: 'Messages', label: 'Birthday wishes', type: 'choice', default: 'ON', choices: ON_OFF },
  { key: 'messages.contribution', group: 'Messages', label: 'Contribution reminders', type: 'choice', default: 'ON', choices: ON_OFF },
  {
    key: 'messages.contributionDays',
    group: 'Messages',
    label: 'Days before a contribution is due to send a reminder',
    help: 'Someone who is late is reminded once a month.',
    type: 'integer',
    default: 7,
    min: 0,
    max: 60,
  },
  {
    key: 'messages.schoolUpdate',
    group: 'Messages',
    label: 'School update reminders',
    help: 'Sent once a month, up to three times a year, until the school record is updated.',
    type: 'choice',
    default: 'ON',
    choices: ON_OFF,
  },
  { key: 'messages.meeting', group: 'Messages', label: 'Meeting and event reminders', type: 'choice', default: 'ON', choices: ON_OFF },
  {
    key: 'messages.meetingDays',
    group: 'Messages',
    label: 'Days before a meeting or event to send a reminder',
    type: 'integer',
    default: 2,
    min: 0,
    max: 30,
  },
  {
    key: 'checks.minimumParentAge',
    group: 'Record checks',
    label: 'Flag a parent younger than this at the birth',
    type: 'integer',
    default: 15,
    min: 0,
    max: 40,
  },
  {
    key: 'checks.maximumMotherAge',
    group: 'Record checks',
    label: 'Flag a mother older than this at the birth',
    type: 'integer',
    default: 50,
    min: 30,
    max: 100,
  },
  {
    key: 'checks.maximumFatherAge',
    group: 'Record checks',
    label: 'Flag a father older than this at the birth',
    type: 'integer',
    default: 75,
    min: 30,
    max: 120,
  },
] as const satisfies readonly SettingDefinition[];

export type SettingKey = (typeof SETTING_DEFINITIONS)[number]['key'];
export type SettingValue = string | number;
export type SettingValues = Record<SettingKey, SettingValue>;
