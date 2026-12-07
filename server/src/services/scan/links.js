/**
 * Link and phone-number checks for the scam check (End User story 13). Plain code, no AI: the web address a link
 * really goes to is often the clearest sign of a scam, and it can be checked exactly.
 */

// Well-known names scammers copy, and the addresses that really belong to them.
const BRANDS = {
  paypal: { name: 'PayPal', domains: ['paypal.com'] },
  amazon: { name: 'Amazon', domains: ['amazon.com', 'amazon.co.uk', 'amazon.ca', 'amzn.to'] },
  apple: { name: 'Apple', domains: ['apple.com', 'icloud.com'] },
  microsoft: { name: 'Microsoft', domains: ['microsoft.com', 'live.com', 'outlook.com', 'office.com'] },
  netflix: { name: 'Netflix', domains: ['netflix.com'] },
  chase: { name: 'Chase', domains: ['chase.com'] },
  wellsfargo: { name: 'Wells Fargo', domains: ['wellsfargo.com'] },
  bankofamerica: { name: 'Bank of America', domains: ['bankofamerica.com'] },
  usps: { name: 'USPS', domains: ['usps.com'] },
  fedex: { name: 'FedEx', domains: ['fedex.com'] },
  ups: { name: 'UPS', domains: ['ups.com'] },
  irs: { name: 'the IRS', domains: ['irs.gov'] },
  ssa: { name: 'Social Security', domains: ['ssa.gov'] },
  medicare: { name: 'Medicare', domains: ['medicare.gov'] },
  google: { name: 'Google', domains: ['google.com', 'goo.gl'] },
  facebook: { name: 'Facebook', domains: ['facebook.com', 'fb.com'] },
  walmart: { name: 'Walmart', domains: ['walmart.com'] },
  costco: { name: 'Costco', domains: ['costco.com'] },
  venmo: { name: 'Venmo', domains: ['venmo.com'] },
  zelle: { name: 'Zelle', domains: ['zellepay.com'] },
  coinbase: { name: 'Coinbase', domains: ['coinbase.com'] },
};

const BRAND_LIST = Object.entries(BRANDS);

const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at', 'tiny.cc',
  't.ly', 's.id', 'rebrand.ly', 'buff.ly',
]);

// Address endings that are cheap to register and far more common in scam texts than in real business messages.
const UNUSUAL_ENDINGS = new Set([
  'xyz', 'top', 'click', 'icu', 'buzz', 'live', 'shop', 'rest', 'cfd', 'sbs', 'cyou', 'monster', 'tk', 'ml', 'cf', 'ga', 'gq', 'bond', 'vip',
]);

// A link with http(s)://, or starting www., or a bare address like bit.ly/abc or paypa1-login.com.
const LINK = /\b(?:https?:\/\/[^\s<>"'()[\]]+|www\.[^\s<>"'()[\]]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>"'()[\]]*)?)/gi;
// US-style phone numbers: 1-888-555-0142, (800) 555-1234, 800.555.1234.
const PHONE = /(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/;

/** The part of a host someone registered: paypal.com from www.paypal.com, account-check.net from paypal.com.account-check.net. */
function registeredDomain(host) {
  const labels = host.split('.');
  const countrySecondLevel = labels.length > 2 && labels.at(-1).length === 2 && ['co', 'com', 'org', 'net', 'gov', 'ac'].includes(labels.at(-2));
  return labels.slice(countrySecondLevel ? -3 : -2).join('.');
}

/** Undo the letter swaps lookalike addresses use: paypa1 -> paypal, arnazon -> amazon. */
function unmask(text) {
  return text.replace(/rn/g, 'm').replace(/vv/g, 'w')
    .replace(/0/g, 'o').replace(/1/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
}

/** The well-known name this host is pretending to be, if it isn't really theirs. */
function impersonatedBrand(host) {
  const domain = registeredDomain(host);
  const words = unmask(host).split(/[.-]/);
  for (const [key, brand] of BRAND_LIST) {
    if (brand.domains.includes(domain)) continue;
    const named = words.some((word) => word === key || (key.length >= 5 && word.includes(key)));
    if (named) return brand.name;
  }
  return null;
}

/** What's wrong with one link, if anything: [id, strength, reason]. The most serious problem wins. */
function checkLink(host) {
  if (host.split('.').some((label) => label.startsWith('xn--'))) {
    return ['punycode-link', 'strong', 'This link uses look-alike letters from another alphabet to copy a real web address.'];
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return ['ip-link', 'strong', 'This link goes to a bare number address instead of a company website. Real companies don’t do this.'];
  }
  const domain = registeredDomain(host);
  const brand = impersonatedBrand(host);
  if (brand) {
    return ['lookalike-link', 'strong', `This link looks like ${brand}, but it goes to ${domain}, which isn’t ${brand}’s website.`];
  }
  if (SHORTENERS.has(domain)) {
    return ['short-link', 'weak', 'This is a shortened link, which hides where it really goes.'];
  }
  const ending = host.split('.').at(-1);
  if (UNUSUAL_ENDINGS.has(ending)) {
    return ['unusual-ending', 'weak', `This link goes to a web address ending in “.${ending}”, which scam texts often use.`];
  }
  return null;
}

/** Warning signs in the message's links, plus a note about any phone number. Same shape as findRuleSignals. */
export function findLinkSignals(text) {
  const signals = [];
  for (const match of text.matchAll(LINK)) {
    const quote = match[0].replace(/[.,;:!?]+$/, '');
    const host = quote.replace(/^https?:\/\//i, '').split(/[/?#:]/)[0].toLowerCase();
    const problem = checkLink(host);
    if (!problem) continue;
    const [id, strength, reason] = problem;
    signals.push({ id, strength, reason, quote, start: match.index, end: match.index + quote.length });
  }

  const phone = PHONE.exec(text);
  if (phone) {
    signals.push({
      id: 'phone-number', strength: 'info', quote: phone[0], start: phone.index, end: phone.index + phone[0].length,
      reason: 'Gives a phone number to call. If you want to check, call the number on your card, bill or the company’s own website instead.',
    });
  }
  return signals.sort((a, b) => a.start - b.start);
}
