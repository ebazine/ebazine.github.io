import type { Case } from './types';

/**
 * Type of organisation and type of support, as the OECD Development Assistance Committee (DAC) defines them.
 * Names and codes: OECD development finance code lists, "Channel of delivery" and "Co-operation modality" (read December 2026).
 * The DAC defines the three kinds of NGO and every type of support. Those texts are shortened here, never extended.
 * For the other organisations the list has only a name; "about" is then Lod's own help, and own is true.
 */
export interface DacType { code: string; name: string; group: string; about: string; own?: true }

const PUBLIC = 'Public sector institutions', NGO = 'NGOs and civil society', PPP = 'Public-private partnerships and networks', MULTI = 'Multilateral organisations', PRIVATE = 'Private sector institutions', OTHER = 'Teaching, research and other';
export const ORG_TYPES: DacType[] = [
  { code: '23000', name: 'Developing country-based NGO', group: NGO, about: 'An NGO organised at the national level, based and operated in a developing country that can receive official development assistance (ODA).' },
  { code: '21000', name: 'International NGO', group: NGO, about: 'An NGO organised on an international level.' },
  { code: '22000', name: 'Donor country-based NGO', group: NGO, about: 'An NGO organised at the national level, based and operated in the donor country or another donor country.' },
  { code: '12001', name: 'Central government of the recipient country', group: PUBLIC, own: true, about: 'Ministries and national agencies in the country that receives the support.' },
  { code: '12002', name: 'Local government in the recipient country', group: PUBLIC, own: true, about: 'Districts, provinces, cities and municipalities.' },
  { code: '12003', name: 'Public corporation in the recipient country', group: PUBLIC, own: true, about: 'A company that the state owns or controls, such as a power or water company.' },
  { code: '12004', name: 'Other public entity in the recipient country', group: PUBLIC, own: true, about: 'A public body that is none of the above.' },
  { code: '11000', name: 'Donor government', group: PUBLIC, own: true, about: 'A public body in the donor country, central or local.' },
  { code: '13000', name: 'Third country government (delegated co-operation)', group: PUBLIC, own: true, about: 'The government of another country that manages the support on the donor’s behalf.' },
  { code: '31000', name: 'Public-private partnership (PPP)', group: PPP, about: 'Private actors work with donor agencies or governments on a specific development issue. Both public officials and private individuals take part in governing it.' },
  { code: '32000', name: 'Network', group: PPP, about: 'A global or regional organisation that brings public and private actors together.' },
  { code: '41000', name: 'United Nations agency, fund or commission', group: MULTI, own: true, about: 'Such as UNDP, UNICEF or WFP.' },
  { code: '42000', name: 'European Union institution', group: MULTI, own: true, about: 'Such as the European Commission.' },
  { code: '44000', name: 'World Bank Group', group: MULTI, own: true, about: 'Such as IBRD, IDA or IFC.' },
  { code: '46000', name: 'Regional development bank', group: MULTI, own: true, about: 'Such as the African Development Bank.' },
  { code: '47000', name: 'Other multilateral institution', group: MULTI, own: true, about: 'An organisation whose members are states, and that is none of the above. Also choose this for the IMF (43000) and the WTO (45000).' },
  { code: '62002', name: 'Microfinance institution in the recipient country', group: PRIVATE, own: true, about: 'Also tick “Work as a licensed microfinance or financial institution” further down if it has a licence.' },
  { code: '62000', name: 'Private sector in the recipient country', group: PRIVATE, own: true, about: 'A business run for profit in the country that receives the support, other than a microfinance institution.' },
  { code: '61000', name: 'Private sector in the donor country', group: PRIVATE, own: true, about: 'A business run for profit in the donor country.' },
  { code: '63000', name: 'Private sector in a third country', group: PRIVATE, own: true, about: 'A business run for profit in neither the donor country nor the recipient country.' },
  { code: '51000', name: 'University, research institute or think-tank', group: OTHER, own: true, about: 'Also colleges and other teaching institutions.' },
  { code: '90000', name: 'Other', group: OTHER, own: true, about: 'Only when nothing else fits. Say what it is under Legal form.' },
];

const BUDGET = 'Budget support', CORE = 'Core contributions and pooled funds', PROJECT = 'Projects', TA = 'Experts and other technical assistance';
export const SUPPORT_TYPES: DacType[] = [
  { code: 'C01', name: 'Project-type interventions', group: PROJECT, about: 'Inputs, activities and outputs agreed to reach specific objectives within a set time, budget and area. Includes large programmes, and paying an NGO or multilateral to carry out a project.' },
  { code: 'B01', name: 'Core support to NGOs, other private bodies, PPPs and research institutes', group: CORE, about: 'The partner uses the money at its own discretion, for programmes it has developed itself and carries out on its own responsibility.' },
  { code: 'B02', name: 'Core contributions to multilateral institutions and global funds', group: CORE, about: 'The institution pools the contributions, so that they lose their identity and become part of its own finances.' },
  { code: 'B031', name: 'Multi-donor fund with several implementing organisations', group: CORE, about: 'A programme or fund with a specific purpose. It pools money from several donors, and several international organisations may receive money from it to implement.' },
  { code: 'B032', name: 'Multi-donor fund managed by one organisation', group: CORE, about: 'A programme or fund with a specific purpose, managed by one multilateral, NGO, PPP or network. It counts here even if only one donor has paid in so far.' },
  { code: 'B033', name: 'Single-donor fund, or money earmarked for a place or funding window', group: CORE, about: 'A programme or fund where the donor has a significant influence on how the money is allocated. If the donor designs the activity, choose project-type interventions.' },
  { code: 'B04', name: 'Basket funds or pooled funding', group: CORE, about: 'Money paid into a separate account that is managed jointly with other donors or the recipient, with common project documents, contracts, reporting and audit.' },
  { code: 'A01', name: 'General budget support', group: BUDGET, about: 'Money to the government’s budget that is not earmarked. It goes to the national treasury and follows the government’s own budget procedures.' },
  { code: 'A02', name: 'Sector budget support', group: BUDGET, about: 'Money to the government’s budget, where the dialogue is about one sector rather than overall policy and budget.' },
  { code: 'D01', name: 'Donor country personnel', group: TA, about: 'Experts, teachers, researchers and volunteers, and money to bodies that send experts to developing countries.' },
  { code: 'D02', name: 'Other technical assistance', group: TA, about: 'Training, research, local scholarships, conferences and exchange visits that are not part of a project.' },
  { code: 'other', name: 'Another OECD DAC type', group: 'Other', own: true, about: 'Such as scholarships in the donor country, debt relief or goods given in kind.' },
];

/** Answers given before these lists were used. They stay as they are until someone changes them. */
const find = (list: DacType[], v: string) => list.find(x => x.code === v);
export const orgType = (v: string) => find(ORG_TYPES, v);
export const supportType = (v: string) => find(SUPPORT_TYPES, v);
const say = (t: DacType | undefined, v: string) => t ? `${t.name}${t.code === 'other' ? '' : ` (${t.code})`}` : v;
export const orgLabel = (v: string) => say(orgType(v), v);
export const supportLabel = (v: string) => say(supportType(v), v);

/** What audit is usual for the type of support. The donor's own rules decide. */
export function auditHint(v: string): string {
  const PROJECT_AUDIT = 'Annual audit of the financial report (ISA 800/805) with agreed-upon procedures (ISRS 4400), a management letter and a management response.';
  return ({
    C01: `${PROJECT_AUDIT} For a small contribution, or one of up to 23 months, a final audit may be enough.`,
    B01: 'The partner’s statutory audit, if it follows international or equivalent standards, with a management letter and a management response.',
    B02: 'The institution’s own audit rules. Check that you can read the reports.', B031: 'Usually the audit rules of whoever manages the fund. Check that they are accepted, and that you can read the reports.',
    B04: 'One audit for all donors, as the common agreement says.', A01: 'The supreme audit institution, with an assessment of its capacity and how quickly it reports. Add another audit where needed.',
    // The names used before version 3.1
    'Project / programme support': PROJECT_AUDIT, 'Core support': 'Statutory audit if to international or equivalent standards; management letter and management response still required.',
    'State-to-state': 'Supreme audit institution as starting point, with an explicit assessment of its capacity and timeliness; complementary audit where needed.',
    'Short / small contribution': 'Up to 23 months: a final audit may suffice. For small grants other forms of control may replace audit if risk-justified and decided.',
  } as Record<string, string>)[({ B032: 'B031', B033: 'B031', A02: 'A01', D01: 'C01', D02: 'C01' } as Record<string, string>)[v] ?? v] ?? '';
}

/** Whether the two answers fit together by the definitions. Help only: it stops nothing. */
export function misfit(c: Pick<Case, 'partner' | 'contribution'>): string {
  const o = orgType(c.partner.type)?.code, s = c.contribution.supportForm; if (!o || o === '90000' || !supportType(s)) return '';
  if ((s === 'A01' || s === 'A02') && !/^1200[12]$/.test(o)) return 'Budget support goes to the budget of the recipient country’s government. Check the type of organisation, or the type of support.';
  if (s === 'B02' && !o.startsWith('4')) return 'This type of support is for multilateral institutions and global funds. For an NGO or another private body, choose core support (B01).';
  if (s === 'B01' && /^[14]/.test(o)) return o.startsWith('4') ? 'Core money to a multilateral organisation is B02.' : 'This type of support is for NGOs, other private bodies, PPPs and research institutes. Money to a government’s budget is budget support (A01 or A02).';
  return '';
}
