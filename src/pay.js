// Tilemoth Plus: who has it, what it opens, and the hook a payment provider plugs into.
// The switch is off until real payments are set up: with it off, everything stays free and nothing is sold.
// Plus pays for content (all pictures, photo pictures, more players) and 10 extra Finds a day. Moondust is never sold.
const TM_PAY = (() => {
  const PLANS = [
    { id: 'plus_year', label: 'Yearly', price: { AUD: 'A$54.99', USD: 'US$34.99' }, per: 'year', trialDays: 7, note: '7 days free, then A$54.99 a year' },
    { id: 'plus_month', label: 'Monthly', price: { AUD: 'A$9.99', USD: 'US$5.99' }, per: 'month', note: 'A$9.99 a month' },
  ];
  const FREE = { players: 2, photos: 1, mastersPerWeek: 1, bigPerWeek: 2 };
  const PLUS = { players: 8 };

  // Providers share one shape, so the web checkout now and the App Store / Google Play later are a swap:
  //   available() -> bool, purchase(planId) -> Promise<entitlement>, restore() -> Promise<entitlement|null>
  // An entitlement is { plus: true, until: ms, source: 'web' | 'apple' | 'google' }.
  const providers = {
    none: { available: () => false, purchase: () => Promise.reject(new Error('not-available')), restore: () => Promise.resolve(null) },
    // web: a merchant-of-record checkout (Paddle). The page loads it only when payments are switched on.
    web: {
      available: () => typeof window !== 'undefined' && !!window.TM_WEB_CHECKOUT,
      purchase: (plan) => window.TM_WEB_CHECKOUT.open(plan),
      restore: () => (window.TM_WEB_CHECKOUT.restore ? window.TM_WEB_CHECKOUT.restore() : Promise.resolve(null)),
    },
    // apple / google: the native app (Capacitor) with RevenueCat's Purchases plugin and a "plus" entitlement
    native: {
      available: () => typeof window !== 'undefined' && !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Purchases),
      purchase: async (plan) => {
        const P = window.Capacitor.Plugins.Purchases;
        const offerings = await P.getOfferings();
        const pkg = offerings.current.availablePackages.find((p) => p.product.identifier === plan || p.identifier === plan);
        const res = await P.purchasePackage({ aPackage: pkg });
        return fromRC(res.customerInfo);
      },
      restore: async () => fromRC((await window.Capacitor.Plugins.Purchases.restorePurchases()).customerInfo),
    },
  };
  function fromRC(info) {
    const e = info && info.entitlements && info.entitlements.active && info.entitlements.active.plus;
    if (!e) return null;
    return { plus: true, until: e.expirationDate ? Date.parse(e.expirationDate) : Date.now() + 365 * 864e5, source: e.store === 'PLAY_STORE' ? 'google' : 'apple' };
  }

  function create(cfg) {
    // cfg: { enabled, provider: 'none'|'web'|'native', load() -> entitlement|null, save(e), weekNum() -> int, catalog: [{id, tier}] }
    const prov = providers[cfg.provider] || providers.none;
    let ent = cfg.load() || null;
    const plus = () => !!(cfg.enabled && ent && ent.plus && ent.until > Date.now());
    const pickWeekly = (tier, n) => {
      const list = (cfg.catalog || []).filter((p) => p.tier === tier).map((p) => p.id);
      if (!list.length) return [];
      const out = [], wk = cfg.weekNum ? cfg.weekNum() : 0;
      for (let i = 0; i < Math.min(n, list.length); i++) out.push(list[(wk * n + i) % list.length]);
      return out;
    };
    function canOpen(pic) {
      if (!cfg.enabled || plus() || pic.user || pic.tier <= 1) return true;
      if (pic.tier === 2) return pickWeekly(2, FREE.bigPerWeek).includes(pic.id);
      if (pic.tier === 3) return pickWeekly(3, FREE.mastersPerWeek).includes(pic.id);
      return true;
    }
    const set = (e) => { ent = e; cfg.save(e); return e; };
    return {
      PLANS, FREE,
      enabled: () => !!cfg.enabled,
      plus, canOpen,
      // a picture already started stays open, even if this week's free one moves on
      canContinue: (pic, started) => canOpen(pic) || !!started,
      photoAllowed: (made) => !cfg.enabled || plus() || made < FREE.photos,
      maxPlayers: () => (!cfg.enabled ? 4 : plus() ? PLUS.players : FREE.players),
      showUpsell: () => !!cfg.enabled && !plus(),
      canBuy: () => !!cfg.enabled && prov.available(),
      purchase: (plan) => prov.purchase(plan).then((e) => (e ? set(e) : null)),
      restore: () => prov.restore().then((e) => (e ? set(e) : null)),
      entitlement: () => ent,
    };
  }
  return { create, PLANS, FREE };
})();
if (typeof module !== 'undefined') module.exports = TM_PAY;
