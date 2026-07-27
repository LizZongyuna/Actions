/* eslint-env mocha */
"use strict";

const gamePromotions = require("../src/gamePromotions.js");
const { expect } = require("chai");

const FREE_PROMOTION = {
    "promotionalOffers": [{ "promotionalOffers": [{ "discountSetting": { "discountPercentage": 0 } }] }],
};

function promo(overrides) {
    return {
        "title":       "Some Game",
        "id":          "offer-from-search",
        "namespace":   "namespace-from-search",
        "offerType":   "BASE_GAME",
        "productSlug": "some-game/home",
        "categories":  [{ "path": "games" }],
        "promotions":  FREE_PROMOTION,
        ...overrides,
    };
}

function fakeClient(elements, handlers = {}) {
    let calls = [];
    let client = {
        calls,
        "freeGamesPromotions": (country, allowCountries, locale) => {
            calls.push({ "method": "freeGamesPromotions", country, allowCountries, locale });
            return { "data": { "Catalog": { "searchStore": { elements } } } };
        },
        "getProductForSlug": (slug, locale) => {
            calls.push({ "method": "getProductForSlug", slug, locale });
            return handlers.product;
        },
        "getBundleForSlug": (slug, locale) => {
            calls.push({ "method": "getBundleForSlug", slug, locale });
            return handlers.bundle;
        },
        "http":  {
            "sendGet": (url) => {
                calls.push({ "method": "sendGet", url });
                if (handlers.sendGetError) {
                    throw handlers.sendGetError;
                }
                return handlers.addon;
            },
        },
        "debug": {
            "printed":  [],
            // eslint-disable-next-line func-names
            "print":    function(err) {
                client.debug.printed.push(err);
            },
        },
    };
    return client;
}

function page(id, namespace) {
    return { "offer": { id, namespace } };
}

describe("freeGamesPromotions offers", () => {
    it("should pass the country, allowed countries and locale to the client", async() => {
        let client = fakeClient([], {});
        await gamePromotions.freeGamesPromotions(client, "NL", "DE", "nl-NL");

        expect(client.calls[0]).to.deep.equal({
            "method":         "freeGamesPromotions",
            "country":        "NL",
            "allowCountries": "DE",
            "locale":         "nl-NL",
        });
    });

    it("should default to US and en-US", async() => {
        let client = fakeClient([], {});
        await gamePromotions.freeGamesPromotions(client);

        expect(client.calls[0]).to.deep.equal({
            "method":         "freeGamesPromotions",
            "country":        "US",
            "allowCountries": "US",
            "locale":         "en-US",
        });
    });

    it("should skip offers without promotions, without promotional offers and without a full discount", async() => {
        let client = fakeClient([
            promo({ "promotions": null }),
            promo({ "promotions": { "promotionalOffers": [] } }),
            promo({
                "promotions": {
                    "promotionalOffers": [{ "promotionalOffers": [{ "discountSetting": { "discountPercentage": 20 } }] }],
                },
            }),
        ]);

        expect(await gamePromotions.freeGamesPromotions(client)).to.have.lengthOf(0);
        expect(client.calls).to.have.lengthOf(1);
    });

    it("should resolve a base game through the product page matching the offer id", async() => {
        let client = fakeClient([promo({ "id": "search-id" })], {
            "product": { "pages": [page("other-id", "other-namespace"), page("search-id", "page-namespace")] },
        });
        let offers = await gamePromotions.freeGamesPromotions(client, "US", "US", "de-DE");

        expect(offers).to.deep.equal([{ "title": "Some Game", "id": "search-id", "namespace": "page-namespace" }]);
        expect(client.calls[1]).to.deep.equal({ "method": "getProductForSlug", "slug": "some-game", "locale": "de-DE" });
    });

    it("should fall back to the first product page when no page matches the offer id", async() => {
        let client = fakeClient([promo({ "id": "search-id" })], {
            "product": { "pages": [page("first-id", "first-namespace"), page("second-id", "second-namespace")] },
        });

        expect(await gamePromotions.freeGamesPromotions(client)).to.deep.equal([
            { "title": "Some Game", "id": "first-id", "namespace": "first-namespace" },
        ]);
    });

    it("should use the product itself when it has no pages", async() => {
        let client = fakeClient([promo({})], { "product": page("product-id", "product-namespace") });

        expect(await gamePromotions.freeGamesPromotions(client)).to.deep.equal([
            { "title": "Some Game", "id": "product-id", "namespace": "product-namespace" },
        ]);
    });

    it("should use the url slug when there is no product slug", async() => {
        let client = fakeClient([promo({ "productSlug": null, "urlSlug": "url-slug/home" })], {
            "product": page("product-id", "product-namespace"),
        });
        await gamePromotions.freeGamesPromotions(client);

        expect(client.calls[1].slug).to.equal("url-slug");
    });

    it("should resolve a bundle through the bundle page", async() => {
        let client = fakeClient([promo({ "id": "search-id", "categories": [{ "path": "bundles" }] })], {
            "bundle": { "pages": [page("search-id", "bundle-namespace")] },
        });
        let offers = await gamePromotions.freeGamesPromotions(client);

        expect(offers).to.deep.equal([{ "title": "Some Game", "id": "search-id", "namespace": "bundle-namespace" }]);
        expect(client.calls[1].method).to.equal("getBundleForSlug");
    });

    it("should resolve an edition through the store page mapping", async() => {
        let client = fakeClient([promo({ "offerType": "EDITION", "productSlug": "godfall--challenger-edition" })], {
            "addon": { "data": { "data": { "StorePageMapping": { "mapping": { "mappings": { "offerId": "addon-id" } } } } } },
        });
        let offers = await gamePromotions.freeGamesPromotions(client);

        expect(offers).to.deep.equal([
            { "title": "Some Game", "id": "addon-id", "namespace": "namespace-from-search" },
        ]);
        expect(client.calls[1].url).to.include("godfall--challenger-edition");
        expect(client.calls[1].url).to.not.include("{{slug}}");
    });

    it("should resolve an addon category through the store page mapping", async() => {
        let client = fakeClient([promo({ "categories": [{ "path": "addons" }] })], {
            "addon": { "data": { "data": { "StorePageMapping": { "mapping": { "mappings": { "offerId": "addon-id" } } } } } },
        });

        expect(await gamePromotions.freeGamesPromotions(client)).to.deep.equal([
            { "title": "Some Game", "id": "addon-id", "namespace": "namespace-from-search" },
        ]);
    });

    it("should report addon request failures through the client debugger", async() => {
        let client = fakeClient([promo({ "offerType": "EDITION" })], { "sendGetError": new Error("request failed") });
        let error = null;

        try {
            await gamePromotions.freeGamesPromotions(client);
        } catch (err) {
            error = err;
        }

        expect(client.debug.printed).to.have.lengthOf(1);
        expect(client.debug.printed[0].message).to.include("request failed");
        expect(error).to.be.an.instanceOf(TypeError);
    });
});
