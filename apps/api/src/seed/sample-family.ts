import type { Gender, MarriageStatus, MarriageType, ParentKind } from '@family/shared';

/** Everyone here is invented. */
export interface SamplePerson {
  key: string;
  name: string;
  gender: Gender;
  /** A full date, or only a year when the day is not known */
  born: string;
  founder?: boolean;
  parents?: string[];
  parentKind?: ParentKind;
  /** Married to someone listed earlier */
  spouse?: { key: string; type: MarriageType; since: string; status?: MarriageStatus; until?: string };
  note?: string;
  died?: { on: string; at: string; tribute?: string };
  /** The date they were registered as a member */
  member?: string;
  suspended?: string;
  home?: string;
  work?: string;
  skills?: string[];
}

type Extra = Omit<SamplePerson, 'key' | 'name' | 'gender' | 'born'>;
const man = (key: string, name: string, born: string, extra: Extra = {}): SamplePerson => ({ key, name, gender: 'MALE', born, ...extra });
const woman = (key: string, name: string, born: string, extra: Extra = {}): SamplePerson => ({ key, name, gender: 'FEMALE', born, ...extra });
const wed = (key: string, type: MarriageType, since: string, rest: Partial<SamplePerson['spouse'] & object> = {}) => ({
  spouse: { key, type, since, ...rest },
});

const START = '2025-01-15';

export const SAMPLE_FAMILY: SamplePerson[] = [
  // Generation 1: one founder and his two wives
  man('omolo', 'Omolo Wuod Sample', '1912', { founder: true, died: { on: '1989-08-14', at: 'Family home, Sampleville', tribute: 'He planted the mango trees that still shade the compound.' } }),
  woman('akinyi', 'Akinyi Nyar Mfano', '1918', { ...wed('omolo', 'CUSTOMARY', '1936-01-01', { status: 'WIDOWED', until: '1989-08-14' }), founder: true, died: { on: '2001-03-02', at: 'Family home, Sampleville' } }),
  woman('atieno', 'Atieno Nyar Kielelezo', '1926', { ...wed('omolo', 'CUSTOMARY', '1945-01-01', { status: 'WIDOWED', until: '1989-08-14' }), founder: true, died: { on: '2011-11-20', at: 'Family home, Sampleville' } }),

  // Generation 2: Akinyi's house
  man('okoth', 'Okoth Omolo', '1938-05-10', { parents: ['omolo', 'akinyi'], died: { on: '2015-06-30', at: 'Sampleville' }, work: 'Farmer' }),
  woman('rose', 'Rose Adhiambo Okoth', '1944', { ...wed('okoth', 'CHRISTIAN', '1962-12-08', { status: 'WIDOWED', until: '2015-06-30' }), member: START, home: 'Kisumu' }),
  woman('grace', 'Grace Awuor Omolo', '1941-09-21', { parents: ['omolo', 'akinyi'], member: START, home: 'Nakuru', work: 'Retired nurse', skills: ['Nursing'] }),
  man('kamau', 'Peter Kamau Njoroge', '1939-02-11', { ...wed('grace', 'CIVIL', '1964-04-18'), member: START, home: 'Nakuru', work: 'Retired teacher', skills: ['Teaching'] }),
  man('ouma', 'Ouma Omolo', '1948-12-01', { parents: ['omolo', 'akinyi'], member: START, home: 'Sampleville', work: 'Farmer' }),
  woman('jane', 'Jane Anyango Ouma', '1952-07-07', { ...wed('ouma', 'CUSTOMARY', '1971-01-01'), member: START, home: 'Sampleville' }),
  woman('mary', 'Mary Achieng Ouma', '1960-03-15', { ...wed('ouma', 'CUSTOMARY', '1982-01-01'), home: 'Homa Bay' }),
  // Generation 2: Atieno's house
  man('onyango', 'Onyango Omolo', '1947-04-04', { parents: ['omolo', 'atieno'], member: START, home: 'Nairobi', work: 'Retired engineer', skills: ['Engineering'] }),
  woman('ruth', 'Ruth Moraa Onyango', '1951-10-30', { ...wed('onyango', 'CHRISTIAN', '1973-08-25'), member: START, home: 'Nairobi' }),
  woman('hellen', 'Hellen Akoth Omolo', '1953-06-16', { parents: ['omolo', 'atieno'], member: START, home: 'Mombasa', work: 'Trader' }),
  man('hassan', 'Hassan Ali Juma', '1950-01-20', { ...wed('hellen', 'ISLAMIC', '1976-05-14'), home: 'Mombasa' }),

  // Generation 3
  man('james', 'James Odhiambo Okoth', '1964-02-28', { parents: ['okoth', 'rose'], member: START, home: 'Kisumu', work: 'Accountant', skills: ['Accounting'] }),
  woman('lucy', 'Lucy Wanjiku Odhiambo', '1968-11-11', { ...wed('james', 'CHRISTIAN', '1992-12-19'), member: START, home: 'Kisumu' }),
  woman('beatrice', 'Beatrice Akinyi Okoth', '1967-08-08', { parents: ['okoth', 'rose'], member: START, home: 'Eldoret', work: 'Headteacher', skills: ['Teaching'] }),
  man('kiprop', 'David Kiprop Rono', '1963-03-23', { ...wed('beatrice', 'CIVIL', '1990-07-14'), member: START, home: 'Eldoret' }),
  man('samuel', 'Samuel Okoth Okoth', '1971-01-19', { parents: ['okoth', 'rose'], member: START, suspended: '2026-04-01', home: 'Nairobi', work: 'Driver' }),
  woman('ann', 'Ann Wambui Kamau', '1966-05-05', { parents: ['kamau', 'grace'], member: START, home: 'Nakuru', work: 'Shopkeeper' }),
  man('joseph', 'Joseph Mwangi Kariuki', '1961-09-09', { ...wed('ann', 'CIVIL', '1988-01-30', { status: 'DIVORCED', until: '2004-02-10' }), home: 'Thika' }),
  man('daniel', 'Daniel Otieno Kamau', '1970-12-24', { parents: ['kamau', 'grace'], member: START, home: 'Nakuru', work: 'Electrician', skills: ['Electrical work'] }),
  woman('esther', 'Esther Chebet Kamau', '1975-02-14', { ...wed('daniel', 'CHRISTIAN', '1998-08-08'), member: START, home: 'Nakuru' }),
  man('george', 'George Omondi Ouma', '1973-07-19', { parents: ['ouma', 'jane'], member: START, home: 'Sampleville', work: 'Farmer' }),
  woman('irene', 'Irene Nafula Omondi', '1979-04-25', { ...wed('george', 'CUSTOMARY', '2000-01-01'), home: 'Sampleville' }),
  woman('pamela', 'Pamela Atieno Ouma', '1977-10-02', { parents: ['ouma', 'jane'], member: START, home: 'Kakamega', work: 'Nurse', skills: ['Nursing'] }),
  man('wekesa', 'Moses Wekesa Barasa', '1974-06-06', { ...wed('pamela', 'CHRISTIAN', '2001-04-21'), member: START, home: 'Kakamega' }),
  woman('sarah', 'Sarah Aoko Ouma', '1984-03-03', { parents: ['ouma', 'mary'], member: START, home: 'Homa Bay', work: 'Tailor', skills: ['Tailoring'] }),
  man('kevin', 'Kevin Ochieng Ouma', '1988-12-12', { parents: ['ouma', 'mary'], member: START, home: 'Nairobi', work: 'Mechanic' }),
  man('paul', 'Paul Omolo Onyango', '1975-05-27', { parents: ['onyango', 'ruth'], member: START, home: 'Nairobi', work: 'Doctor', skills: ['Medicine'] }),
  woman('mercy', 'Mercy Mueni Onyango', '1980-08-17', { ...wed('paul', 'CIVIL', '2003-11-29'), member: START, home: 'Nairobi' }),
  man('mark', 'Mark Ochieng Onyango', '1979-01-31', { parents: ['onyango', 'ruth'], died: { on: '2019-09-12', at: 'Sampleville' } }),
  woman('lilian', 'Lilian Achieng Ochieng', '1983-06-22', { ...wed('mark', 'CUSTOMARY', '2006-01-01', { status: 'WIDOWED', until: '2019-09-12' }), member: START, home: 'Migori' }),
  woman('fatuma', 'Fatuma Hassan Ali', '1978-02-02', { parents: ['hassan', 'hellen'], member: START, home: 'Mombasa', work: 'Hotel manager' }),
  man('salim', 'Salim Hassan Ali', '1981-10-15', { parents: ['hassan', 'hellen'], home: 'Mombasa' }),

  // Generation 4
  man('brian', 'Brian Okoth Odhiambo', '1994-04-14', { parents: ['james', 'lucy'], member: START, home: 'Nairobi', work: 'Software developer', skills: ['Computers'] }),
  woman('stacy', 'Stacy Njeri Okoth', '1996-09-01', { ...wed('brian', 'CIVIL', '2020-02-15'), home: 'Nairobi' }),
  woman('faith', 'Faith Adhiambo Odhiambo', '1997-12-05', { parents: ['james', 'lucy'], member: START, home: 'Kisumu', work: 'Pharmacist' }),
  man('dennis', 'Dennis Kiplagat Kiprop', '1992-07-30', { parents: ['kiprop', 'beatrice'], member: START, home: 'Eldoret' }),
  woman('carol', 'Carol Jepkosgei Kiprop', '1995-01-08', { parents: ['kiprop', 'beatrice'], member: START, home: 'Nairobi', work: 'Lawyer', skills: ['Law'] }),
  man('victor', 'Victor Omondi Okoth', '2003-05-18', { parents: ['samuel'], member: START, home: 'Nairobi' }),
  woman('joy', 'Joy Wangari Mwangi', '1990-10-10', { parents: ['joseph', 'ann'], member: START, home: 'Nakuru', work: 'Banker' }),
  man('allan', 'Allan Kipchirchir Bett', '1987-03-29', { ...wed('joy', 'CHRISTIAN', '2014-12-13'), member: START, home: 'Nakuru' }),
  man('collins', 'Collins Kamau Otieno', '2001-08-23', { parents: ['daniel', 'esther'], member: START, home: 'Nakuru' }),
  woman('diana', 'Diana Awuor Otieno', '2009-02-19', { parents: ['daniel', 'esther'], member: START }),
  man('felix', 'Felix Ouma Omondi', '2004-11-03', { parents: ['george', 'irene'], member: START }),
  woman('gloria', 'Gloria Anyango Omondi', '2010-06-12', { parents: ['george', 'irene'] }),
  woman('naomi', 'Naomi Nekesa Wekesa', '2006-09-27', { parents: ['wekesa', 'pamela'], member: START }),
  man('elijah', 'Elijah Barasa Wekesa', '2012-01-16', { parents: ['wekesa', 'pamela'], member: START }),
  man('ian', 'Ian Otieno Aoko', '1998-05-09', { parents: ['sarah'], member: START }),
  woman('tracy', 'Tracy Moraa Omolo', '2008-07-21', { parents: ['paul', 'mercy'], member: START }),
  man('ethan', 'Ethan Onyango Omolo', '2014-03-11', { parents: ['paul', 'mercy'], parentKind: 'ADOPTIVE', member: START }),
  woman('vera', 'Vera Akoth Ochieng', '2008-10-28', { parents: ['mark', 'lilian'], member: START }),
  man('trevor', 'Trevor Juma Ochieng', '2013-12-07', { parents: ['mark', 'lilian'], member: START }),
  man('yusuf', 'Yusuf Bakari Hassan', '2005-04-02', { parents: ['fatuma'], member: START }),

  // Generation 5
  man('liam', 'Liam Odhiambo Okoth', '2021-06-05', { parents: ['brian', 'stacy'] }),
  woman('zuri', 'Zuri Achieng Okoth', '2024-02-10', { parents: ['brian', 'stacy'] }),
  woman('amani', 'Amani Wangari Bett', '2016-08-30', { parents: ['allan', 'joy'], member: START }),
  man('jabali', 'Jabali Kipchirchir Bett', '2019-11-25', { parents: ['allan', 'joy'], member: START }),
  man('neema', 'Neema Cheruiyot Kiplagat', '2018-04-17', { parents: ['dennis'], member: START }),
];
