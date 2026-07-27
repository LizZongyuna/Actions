/* eslint-env mocha */
"use strict";

const { EventEmitter } = require("events");
const HTTPS = require("https");
const { expect } = require("chai");
const { latestVersion } = require("../src/latestVersion.js");

async function rejection(promise) {
    try {
        await promise;
    } catch (err) {
        return err;
    }

    return null;
}

function fakeResponse(statusCode) {
    let response = new EventEmitter();
    response.statusCode = statusCode;
    return response;
}

function fakeRequest() {
    let request = new EventEmitter();
    request.written = [];
    request.ended = false;
    request.destroyed = false;
    request.write = (data) => request.written.push(data);
    request.end = () => {
        request.ended = true;
    };
    request.destroy = () => {
        request.destroyed = true;
    };
    return request;
}

describe("latestVersion", () => {
    let original = HTTPS.request;
    let calls = [];
    let request = null;

    beforeEach(() => {
        calls = [];
        request = fakeRequest();
        HTTPS.request = (params, callback) => {
            calls.push({ params, callback });
            return request;
        };
    });

    afterEach(() => {
        HTTPS.request = original;
    });

    function respond(statusCode, chunks) {
        let response = fakeResponse(statusCode);
        calls[0].callback(response);
        chunks.forEach((chunk) => response.emit("data", Buffer.from(chunk)));
        response.emit("end");
    }

    it("should request the GitHub releases endpoint", () => {
        latestVersion().catch(() => false);

        expect(calls).to.have.lengthOf(1);
        expect(calls[0].params).to.deep.equal({
            "host":    "api.github.com",
            "path":    "/repos/Revadike/epicgames-freebies-claimer/releases",
            "method":  "GET",
            "headers": { "user-agent": "EFC" },
            "timeout": 3000,
        });
        expect(request.ended).to.equal(true);
        expect(request.written).to.have.lengthOf(0);
    });

    it("should resolve with the latest tag without the v prefix", async() => {
        let promise = latestVersion();
        respond(200, [JSON.stringify([{ "tag_name": "v1.5.8" }, { "tag_name": "v1.5.7" }])]);

        expect(await promise).to.equal("1.5.8");
    });

    it("should resolve when the body is split over multiple chunks", async() => {
        let body = JSON.stringify([{ "tag_name": "v2.0.0" }]);
        let promise = latestVersion();
        respond(200, [body.slice(0, 5), body.slice(5)]);

        expect(await promise).to.equal("2.0.0");
    });

    it("should reject on a non successful status code", async() => {
        let promise = latestVersion();
        respond(404, []);

        expect(await rejection(promise)).to.have.property("message", "HTTP Error 404");
    });

    it("should reject when the body is not valid JSON", async() => {
        let promise = latestVersion();
        respond(200, ["not json"]);

        expect(await rejection(promise)).to.be.an.instanceOf(SyntaxError);
    });

    it("should reject when there are no releases", async() => {
        let promise = latestVersion();
        respond(200, ["[]"]);

        expect(await rejection(promise)).to.be.an.instanceOf(TypeError);
    });

    it("should reject on a request error", async() => {
        let promise = latestVersion();
        request.emit("error", new Error("socket hang up"));

        expect(await rejection(promise)).to.have.property("message", "socket hang up");
    });

    it("should destroy the request and reject on timeout", async() => {
        let promise = latestVersion();
        request.emit("timeout");

        expect(await rejection(promise)).to.have.property("message", "Request timeout");
        expect(request.destroyed).to.equal(true);
    });
});
