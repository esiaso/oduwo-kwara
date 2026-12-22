import { DATE_PRECISIONS, type DatePrecision, type Gender, MARRIAGE_TYPES, type MarriageType } from '@family/shared';
import { formatDate, isRealDate } from '../common/dates.js';

/** The template's columns, in order, with an example. */
export const COLUMNS = {
  ref: 'A1',
  full_name: 'Example Person',
  other_names: '',
  gender: 'F',
  birth_date: '1985-04-12',
  birth_precision: 'exact',
  founder: 'no',
  father: '',
  mother: '',
  spouse: '',
  marriage_type: '',
  marriage_date: '',
  parent_unknown_note: '',
  phone: '0712345678',
  email: '',
  id_number: '',
  residence: 'Kisumu',
  occupation: 'Teacher',
  deceased: 'no',
  death_date: '',
  burial_place: '',
  consent_date: '2026-01-10',
  member: 'yes',
  registered_on: '2026-01-10',
} as const;

export type Column = keyof typeof COLUMNS;
export type RawRow = Record<Column, string>;

export const COLUMN_NAMES = Object.keys(COLUMNS) as Column[];

export interface ParsedRow {
  rowNo: number;
  ref: string;
  fullName: string;
  otherNames: string | null;
  gender: Gender;
  birthDate: string;
  birthPrecision: DatePrecision;
  isFounder: boolean;
  father: string | null;
  mother: string | null;
  spouse: string | null;
  marriageType: MarriageType;
  marriageDate: string | null;
  parentUnknownNote: string | null;
  phone: string | null;
  email: string | null;
  idNumber: string | null;
  residence: string | null;
  occupation: string | null;
  deceased: boolean;
  deathDate: string | null;
  burialPlace: string | null;
  consentDate: string | null;
  member: boolean;
  registeredOn: string | null;
}

/** Reads one row's text into typed values, collecting every problem rather than stopping at the first. */
export function parseRow(rowNo: number, raw: RawRow): { row: ParsedRow; errors: string[] } {
  const errors: string[] = [];
  const text = (column: Column, max = 200) => {
    const value = raw[column].trim();
    if (value.length > max) errors.push(`${column} is too long`);
    return value || null;
  };
  const yes = (column: Column) => {
    const value = raw[column].trim().toLowerCase();
    if (['yes', 'y', 'true', '1'].includes(value)) return true;
    if (!['', 'no', 'n', 'false', '0'].includes(value)) errors.push(`${column} must be yes or no`);
    return false;
  };
  const date = (column: Column) => {
    const value = raw[column].trim();
    if (!value) return null;
    const read = readDate(value);
    if (!read) errors.push(`${column} "${value}" is not a date. Use YYYY-MM-DD or DD/MM/YYYY`);
    return read;
  };

  const fullName = text('full_name', 120);
  if (!fullName) errors.push('full_name is missing');
  const genderText = raw.gender.trim().toUpperCase();
  const gender: Gender = genderText.startsWith('M') ? 'MALE' : 'FEMALE';
  if (!['M', 'MALE', 'F', 'FEMALE'].includes(genderText)) errors.push('gender must be M or F');

  const birthText = raw.birth_date.trim();
  const yearOnly = /^\d{4}$/.test(birthText);
  const birthDate = yearOnly ? `${birthText}-07-01` : date('birth_date');
  if (!birthText) errors.push('birth_date is missing. A year is enough if the day is not known');
  const precisionText = raw.birth_precision.trim().toUpperCase();
  if (precisionText && !DATE_PRECISIONS.includes(precisionText as DatePrecision)) {
    errors.push('birth_precision must be exact, estimated or year');
  }
  const birthPrecision = yearOnly ? 'YEAR' : ((precisionText || 'EXACT') as DatePrecision);

  const typeText = raw.marriage_type.trim().toUpperCase();
  if (typeText && !MARRIAGE_TYPES.includes(typeText as MarriageType)) {
    errors.push(`marriage_type must be one of ${MARRIAGE_TYPES.join(', ').toLowerCase()}`);
  }
  const email = text('email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('email is not a real address');

  const row: ParsedRow = {
    rowNo,
    ref: raw.ref.trim() || `row ${rowNo}`,
    fullName: fullName ?? '',
    otherNames: text('other_names', 120),
    gender,
    birthDate: birthDate ?? '',
    birthPrecision,
    isFounder: yes('founder'),
    father: text('father'),
    mother: text('mother'),
    spouse: text('spouse'),
    marriageType: (typeText || 'OTHER') as MarriageType,
    marriageDate: date('marriage_date'),
    parentUnknownNote: text('parent_unknown_note', 500),
    phone: text('phone', 30),
    email,
    idNumber: text('id_number', 30),
    residence: text('residence', 120),
    occupation: text('occupation', 120),
    deceased: yes('deceased'),
    deathDate: date('death_date'),
    burialPlace: text('burial_place'),
    consentDate: date('consent_date'),
    member: yes('member'),
    registeredOn: date('registered_on'),
  };
  const now = formatDate(new Date());
  for (const [name, value] of [
    ['birth_date', yearOnly ? `${birthText}-01-01` : row.birthDate],
    ['death_date', row.deathDate],
    ['marriage_date', row.marriageDate],
    ['consent_date', row.consentDate],
    ['registered_on', row.registeredOn],
  ] as const) {
    if (value && value > now) errors.push(`${name} is in the future`);
    if (value && value < '1800-01-01') errors.push(`${name} is too long ago`);
  }
  if (!row.deceased && (row.deathDate || row.burialPlace)) {
    errors.push('death_date or burial_place is filled in, but deceased is not "yes"');
  }
  return { row, errors };
}

/** Accepts 2026-01-31, 31/1/2026 and 31-1-2026. The day always comes before the month. */
function readDate(value: string): string | null {
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  const iso = local ? `${local[3]}-${local[2]!.padStart(2, '0')}-${local[1]!.padStart(2, '0')}` : value.slice(0, 10);
  return isRealDate(iso) ? iso : null;
}
