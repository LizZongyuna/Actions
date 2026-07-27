"use strict";

async function getAddonForSlug(client, slug) {
    // eslint-disable-next-line max-len
    const URL = "https://www.epicgames.com/graphql?operationName=getMappingByPageSlug&variables=%7B%22pageSlug%22:%22{{slug}}%22%7D&extensions=%7B%22persistedQuery%22:%7B%22version%22:1,%22sha256Hash%22:%225a08e9869c983776596498e0c4052c55f9e54c79e18a303cd5eb9a46be55c7d7%22%7D%7D";

    try {
        const { data } = await client.http.sendGet(
            URL.replace("{{slug}}", slug),
        );

        return data;
    } catch (err) {
        throw new Error(`Failed to fetch addon mapping for slug ${slug}: ${err.message || err}`, { "cause": err });
    }
}

async function getOfferId(client, promo, locale = "en-US") {
    let id = null;
    let namespace = null;
    let slug = (promo.productSlug || promo.urlSlug).split("/")[0];
    let isBundle = (promo) => Boolean(promo.categories.find((cat) => cat.path === "bundles"));
    let isAddon = (promo) => promo.offerType === "EDITION" || Boolean(promo.categories.find((cat) => cat.path === "addons"));

    if (isAddon(promo)) {
        let result = await getAddonForSlug(client, slug);
        let mapping = result && result.data && result.data.StorePageMapping && result.data.StorePageMapping.mapping;
        if (!mapping || !mapping.mappings || !mapping.mappings.offerId) {
            throw new Error(`No addon offer id found for slug ${slug}`);
        }

        // eslint-disable-next-line prefer-destructuring
        id = mapping.mappings.offerId;
    } else {
        let result = isBundle(promo)
            ? await client.getBundleForSlug(slug, locale)
            : await client.getProductForSlug(slug, locale);
        let page = result && result.pages
            ? result.pages.find((p) => p.offer.id === promo.id) || result.pages[0]
            : result;
        if (!page || !page.offer || !page.offer.id) {
            throw new Error(`No offer found for slug ${slug}`);
        }

        // eslint-disable-next-line prefer-destructuring
        id = page.offer.id;
        // eslint-disable-next-line prefer-destructuring
        namespace = page.offer.namespace;
    }

    return { namespace, id };
}

/**
 * Fetches the currently free game promotions and resolves their offer ids.
 * Offers that cannot be resolved are reported to `onOfferError` and skipped;
 * without such a handler, the first resolution failure is propagated.
 */
async function freeGamesPromotions(client, country = "US", allowCountries = "US", locale = "en-US", onOfferError = null) {
    let { data } = await client.freeGamesPromotions(country, allowCountries, locale);
    let elements = data
        && data.Catalog
        && data.Catalog.searchStore
        && data.Catalog.searchStore.elements;
    if (!Array.isArray(elements)) {
        throw new Error("Unexpected response from Epic Games free games promotions endpoint");
    }

    let free = elements.filter((offer) => offer.promotions
        && offer.promotions.promotionalOffers.length > 0
        && offer.promotions.promotionalOffers[0].promotionalOffers.find((p) => p.discountSetting.discountPercentage === 0));

    let results = await Promise.allSettled(free.map(async(promo) => {
        let { title } = promo;
        let { namespace, id } = await getOfferId(client, promo, locale);
        namespace = namespace || promo.namespace;
        return { title, id, namespace };
    }));

    let freeOffers = [];
    for (let [index, result] of results.entries()) {
        if (result.status === "fulfilled") {
            freeOffers.push(result.value);
            continue;
        }

        if (!onOfferError) {
            throw result.reason;
        }

        onOfferError(free[index], result.reason);
    }

    return freeOffers;
}

module.exports = { freeGamesPromotions };
