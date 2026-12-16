import { describe, it, expect } from 'vitest';
import { analyzeNotice, matchNotice } from '../../src/domain/notices.js';

const a = (title: string, abstract = '') => analyzeNotice({ title, abstract });

describe('analyzeNotice relevance (titles from real Federal Register documents)', () => {
  it.each([
    'Notice of Determination and Request for Comments Concerning Proposed Action in the Section 301 Investigation of Vietnam',
    'Adjusting Imports of Robotics, Industrial Machinery, and Their Parts and Components Into the United States',
    'Further Modifying the Scope of Products of Canada Subject to the Additional Duties Imposed To Address the Situation at Our Northern Border',
    "Continuation of Actions: China's Acts, Policies, and Practices Related to Technology Transfer, Intellectual Property, and Innovation",
    "Notice of Product Exclusion Extensions: China's Acts, Policies, and Practices Related to Technology Transfer",
  ])('relevant: %s', (title) => expect(a(title).relevant).toBe(true));

  it.each([
    'Agency Information Collection Activities; Extension; Protest (CBP Form 19)',
    "New Date for the Spring 2027 Customs Broker's License Examination",
    'Technical Amendment to List of User Fee Airports: Adding Waterbury-Oxford Airport',
    'Pleasure Vessels of Malta Entitled To Cruising Licenses',
    'National Manufacturing Day, 2026',
  ])('noise: %s', (title) => expect(a(title).relevant).toBe(false));

  it('lets noise in the title outweigh tariff words', () => {
    expect(a('Agency Information Collection Activities; Court-Ordered Refunds Under the International Emergency Economic Powers Act').relevant).toBe(false);
  });

  it('records topics', () => {
    expect(a('Section 301 action', 'Additional duties under Section 232 and IEEPA').topics).toEqual(['Section 301', 'Section 232', 'IEEPA']);
  });
});

describe('analyzeNotice extraction', () => {
  it('finds countries by name and adjective, not inside other words', () => {
    expect(a('Imports of Chinese and Vietnamese steel', 'from the People’s Republic of China and Viet Nam').countries).toEqual(['CN', 'VN']);
    expect(a('Indiana and Peruvian-style hats from Chileans').countries).toEqual([]);
  });

  it('finds HTS codes and headings, but not chapter 99 tariff lines', () => {
    const r = a('Modification', 'Goods of subheadings 7318.15 and 8544.49.30 and headings 9403 and 8471, under 9903.88.03 and 9903.01.25.');
    expect(r.hts.sort()).toEqual(['731815', '8471', '854449', '85444930', '9403']);
  });
});

describe('matchNotice', () => {
  const items = [
    { hts: '7318152065', origin: 'CN' },
    { hts: '7318152065', origin: 'TW' },
    { hts: '8544493080', origin: 'CN' },
    { hts: '9403200090', origin: 'VN' },
  ];
  it('needs both country and HTS when both are named', () => expect(matchNotice({ countries: ['CN'], hts: ['7318'] }, items)).toBe(1));
  it('uses whichever is named', () => {
    expect(matchNotice({ countries: ['CN'], hts: [] }, items)).toBe(2);
    expect(matchNotice({ countries: [], hts: ['7318'] }, items)).toBe(2);
  });
  it('matches nothing when a notice names neither', () => expect(matchNotice({ countries: [], hts: [] }, items)).toBe(0));
});
