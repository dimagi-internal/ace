import { describe, it, expect } from 'vitest';
import {
  COUNTRY_CURRENCY,
  normalizeCountry,
  currencyForCountry,
  checkProgramLocale,
  CONNECT_COUNTRY_NAME,
  connectCountryName,
  resolveProgramLocale,
  countryDefaultDecisionRow,
  alpha2ForCountry,
  OWNER_DEFAULT_COUNTRY,
  COUNTRY_DEFAULT_CONFIRM_REASON,
} from '../../lib/program-locale';
import { DecisionRowStrictSchema } from '../../lib/decisions-schema';
import { requiredBeforeBlockers, openAsks } from '../../lib/open-asks';

/**
 * The regression this file pins is a LIVE one, not a hypothetical: on
 * 2026-09-16 seven of the eleven turmeric programs on `ai-demo-space` carried
 * `country: IND` with `currency: USD`, including the current
 * `b2ca75f6` (turmeric-market-study 2026). The operator's rule is that an
 * opportunity's amounts are always in its country's local currency.
 */
describe('normalizeCountry', () => {
  it('accepts alpha-3 unchanged', () => {
    expect(normalizeCountry('IND')).toBe('IND');
    expect(normalizeCountry('NGA')).toBe('NGA');
  });

  it('accepts alpha-2', () => {
    expect(normalizeCountry('IN')).toBe('IND');
    expect(normalizeCountry('NG')).toBe('NGA');
  });

  it('accepts the human names Connect renders, case- and punctuation-insensitive', () => {
    expect(normalizeCountry('India')).toBe('IND');
    expect(normalizeCountry('nigeria')).toBe('NGA');
    expect(normalizeCountry('United States of America')).toBe('USA');
    expect(normalizeCountry("Côte d'Ivoire")).toBe('CIV');
    expect(normalizeCountry('Viet Nam')).toBe('VNM');
  });

  it('returns null rather than guessing on an unknown or empty value', () => {
    expect(normalizeCountry('Wakanda')).toBeNull();
    expect(normalizeCountry('')).toBeNull();
    expect(normalizeCountry('   ')).toBeNull();
    expect(normalizeCountry(null)).toBeNull();
    expect(normalizeCountry(undefined)).toBeNull();
  });
});

describe('currencyForCountry', () => {
  it('derives the local currency', () => {
    expect(currencyForCountry('IND')).toBe('INR');
    expect(currencyForCountry('Nigeria')).toBe('NGN');
    expect(currencyForCountry('KEN')).toBe('KES');
    expect(currencyForCountry('USA')).toBe('USD');
  });

  it('NEVER falls back to USD on an unknown country', () => {
    expect(currencyForCountry('Wakanda')).toBeNull();
    expect(currencyForCountry(undefined)).toBeNull();
  });
});

describe('checkProgramLocale', () => {
  it('passes a coherent pair', () => {
    const v = checkProgramLocale({ country: 'NGA', currency: 'NGN' });
    expect(v.ok).toBe(true);
    expect(v.country).toBe('NGA');
    expect(v.expected).toBe('NGN');
    expect(v.detail).toBe('');
  });

  it('normalizes the country on the pass path too', () => {
    const v = checkProgramLocale({ country: 'India', currency: 'inr' });
    expect(v.ok).toBe(true);
    expect(v.country).toBe('IND');
  });

  it('REJECTS the live turmeric defect (IND + USD)', () => {
    const v = checkProgramLocale({ country: 'IND', currency: 'USD' });
    expect(v.ok).toBe(false);
    expect(v.expected).toBe('INR');
    expect(v.actual).toBe('USD');
    expect(v.detail).toContain('INR');
    // The remedy must say the fields are immutable after create — there is no
    // repair path, only a replacement program.
    expect(v.detail).toMatch(/cannot change country or currency/i);
  });

  it('rejects a missing currency instead of deriving one silently', () => {
    const v = checkProgramLocale({ country: 'NGA', currency: null });
    expect(v.ok).toBe(false);
    expect(v.expected).toBe('NGN');
    expect(v.detail).toContain('NGN');
  });

  it('rejects an unrecognised country WITHOUT proposing a currency', () => {
    const v = checkProgramLocale({ country: 'Wakanda', currency: 'USD' });
    expect(v.ok).toBe(false);
    expect(v.country).toBeNull();
    expect(v.expected).toBeNull();
    expect(v.detail).toMatch(/not a recognised/i);
    expect(v.detail).toMatch(/Do NOT default/i);
  });
});

describe('COUNTRY_CURRENCY table hygiene', () => {
  it('keys are alpha-3 and values are ISO-4217 shaped', () => {
    for (const [country, currency] of Object.entries(COUNTRY_CURRENCY)) {
      expect(country, `${country} is not alpha-3`).toMatch(/^[A-Z]{3}$/);
      expect(currency, `${currency} is not a 3-letter currency`).toMatch(/^[A-Z]{3}$/);
    }
  });

  it('every alias resolves to a country the table prices', () => {
    // Guards the failure mode where an alias is added but its target isn't:
    // normalizeCountry would return a key currencyForCountry then reads as
    // undefined, which is neither a clean halt nor a currency.
    for (const name of ['India', 'Nigeria', 'Kenya', 'Bangladesh', 'United Kingdom']) {
      const alpha3 = normalizeCountry(name)!;
      expect(alpha3, `${name} did not normalize`).not.toBeNull();
      expect(COUNTRY_CURRENCY[alpha3], `${alpha3} has no currency`).toBeTruthy();
    }
  });
});

/**
 * ace#2486: Connect's program-create serializer matches `country` on
 * `Country.name`, so alpha-3 is rejected ("Object with name=MWI does not
 * exist.") while "Malawi" succeeds — live, spark-facilitator/20260925-1536.
 */
describe('connectCountryName', () => {
  it('maps MWI to Malawi (the live-verified value)', () => {
    expect(connectCountryName('MWI')).toBe('Malawi');
  });

  it('covers exactly the COUNTRY_CURRENCY keys — a gated country always has a send value', () => {
    expect(Object.keys(CONNECT_COUNTRY_NAME).sort()).toEqual(Object.keys(COUNTRY_CURRENCY).sort());
    for (const alpha3 of Object.keys(COUNTRY_CURRENCY)) {
      expect(connectCountryName(alpha3), alpha3).toBeTruthy();
    }
  });

  it('never sends the alpha-3 code itself', () => {
    for (const [alpha3, name] of Object.entries(CONNECT_COUNTRY_NAME)) {
      expect(name, alpha3).not.toBe(alpha3);
    }
  });

  it('round-trips through normalizeCountry, so the gate and the send agree', () => {
    for (const [alpha3, name] of Object.entries(CONNECT_COUNTRY_NAME)) {
      expect(normalizeCountry(name), name).toBe(alpha3);
    }
  });

  it('returns null for an unknown or missing code — never a default', () => {
    expect(connectCountryName('XXX')).toBeNull();
    expect(connectCountryName('')).toBeNull();
    expect(connectCountryName(null)).toBeNull();
    expect(connectCountryName(undefined)).toBeNull();
  });

  it('tolerates case and whitespace on the alpha-3 input', () => {
    expect(connectCountryName(' mwi ')).toBe('Malawi');
  });
});

/**
 * ace#3618 — owner decision 2026-12-02: "use Nigeria if there is no country."
 * Observed on bednet-check-2-visit/20261202-1251: the brief named no country,
 * Phase 1 wrote `USA / USD test placeholder` as a `required-before` row, Phase 4
 * created the Connect program as USA/USD (create-time only) and Phase 8 refused
 * the award on that row.
 */
describe('resolveProgramLocale — the one resolver (ace#3618)', () => {
  it('a named country wins, with its local currency', () => {
    const r = resolveProgramLocale({ country: 'India', currency: 'INR' });
    expect(r).toMatchObject({ ok: true, source: 'pdd', country: 'IND', alpha2: 'IN', currency: 'INR', connect_name: 'India' });
  });

  it('a named country with no currency derives the local one — never USD', () => {
    const r = resolveProgramLocale({ country: 'KEN', currency: '' });
    expect(r).toMatchObject({ ok: true, source: 'pdd', country: 'KEN', currency: 'KES' });
  });

  it('a named country beats the default even when it is USA', () => {
    const r = resolveProgramLocale({ country: 'USA', currency: 'USD' });
    expect(r).toMatchObject({ ok: true, source: 'pdd', country: 'USA', currency: 'USD' });
  });

  it('a missing country resolves to Nigeria / NG / NGN with source: default and a reason', () => {
    for (const country of [undefined, null, '', '   ', 'none', 'N/A', 'TBD', 'not named', '[TBD]']) {
      const r = resolveProgramLocale({ country, currency: undefined });
      expect(r, String(country)).toMatchObject({
        ok: true, source: 'default', country: 'NGA', alpha2: 'NG', currency: 'NGN', connect_name: 'Nigeria',
      });
      expect(r.reason).toMatch(/names no country/);
      expect(r.reason).toMatch(/Nigeria/);
    }
  });

  it('the observed USA/USD placeholder (ace#2775 shape) resolves to the Nigeria default', () => {
    const r = resolveProgramLocale({
      country: 'USA [PROPOSED — placeholder; the design names no country]',
      currency: 'USD [PROPOSED — placeholder]',
    });
    expect(r).toMatchObject({ ok: true, source: 'default', country: 'NGA', currency: 'NGN' });
  });

  it('a placeholder country takes its paired currency down with it', () => {
    const r = resolveProgramLocale({ country: 'USA [PROPOSED — placeholder]', currency: 'USD' });
    expect(r).toMatchObject({ ok: true, source: 'default', currency: 'NGN' });
  });

  it('NEGATIVE — a named but unrecognised country halts; it is not "no country"', () => {
    const r = resolveProgramLocale({ country: 'Wakanda', currency: undefined });
    expect(r.ok).toBe(false);
    expect(r.country).toBeNull();
    expect(r.detail).toMatch(/not a recognised/);
  });

  it('NEGATIVE — a named country with the wrong currency halts', () => {
    const r = resolveProgramLocale({ country: 'IND', currency: 'USD' });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/INR/);
  });

  it('NEGATIVE — no country but a stated non-NGN currency halts rather than contradicting it', () => {
    const r = resolveProgramLocale({ country: '', currency: 'INR' });
    expect(r.ok).toBe(false);
    expect(r.source).toBe('default');
    expect(r.detail).toMatch(/name that country/);
  });

  it('no country with NGN stated is the default, coherent', () => {
    expect(resolveProgramLocale({ country: undefined, currency: 'NGN' })).toMatchObject({ ok: true, source: 'default' });
  });

  it('pins the owner default', () => {
    expect(OWNER_DEFAULT_COUNTRY).toMatchObject({ alpha3: 'NGA', alpha2: 'NG', name: 'Nigeria', currency: 'NGN', decided: '2026-12-02' });
    expect(COUNTRY_CURRENCY[OWNER_DEFAULT_COUNTRY.alpha3]).toBe(OWNER_DEFAULT_COUNTRY.currency);
    expect(alpha2ForCountry('NGA')).toBe('NG');
    expect(alpha2ForCountry('XYZ')).toBeNull();
  });
});

describe('countryDefaultDecisionRow — the row Phase 1 writes (ace#3618)', () => {
  it('is a valid strict decision row with a recommended-confirmation ask and the owner confirm_reason', () => {
    const row = countryDefaultDecisionRow(resolveProgramLocale({ country: '', currency: '' }))!;
    expect(row).not.toBeNull();
    expect(row.review_ask).toBe('recommended-confirmation');
    expect(row.confirm_reason).toBe(COUNTRY_DEFAULT_CONFIRM_REASON);
    expect(COUNTRY_DEFAULT_CONFIRM_REASON).toBe(
      'The design names no country; ACE used Nigeria (owner default 2026-12-02)',
    );
    expect(row.options).toContain(row['ai-default']);
    const parsed = DecisionRowStrictSchema.safeParse(row);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it('is an open ask but never an award blocker — the bednet-check-2-visit/20261202-1251 failure', () => {
    const row = countryDefaultDecisionRow(resolveProgramLocale({ country: undefined, currency: undefined }))!;
    const log = { decisions: [DecisionRowStrictSchema.parse(row)] };
    expect(openAsks(log).map((r) => r.id)).toEqual(['opportunity-country']);
    expect(requiredBeforeBlockers(log, { neededBy: 'award' }).blocking).toEqual([]);
  });

  it('no row when the design named its country', () => {
    expect(countryDefaultDecisionRow(resolveProgramLocale({ country: 'NGA', currency: 'NGN' }))).toBeNull();
  });

  it('mentions nothing about Nigeria beyond the country and its currency (no inferred backstory)', () => {
    const row = countryDefaultDecisionRow(resolveProgramLocale({ country: undefined, currency: undefined }))!;
    expect(JSON.stringify(row)).not.toMatch(/Lagos|Kano|Kaduna|Hausa|Yoruba|Igbo|state of/i);
  });
});
