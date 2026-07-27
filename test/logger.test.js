/* eslint-env mocha */
"use strict";

const FS = require("fs");
const { join } = require("path");
const colors = require("colors");
const logger = require("../logger.js");
const { expect } = require("chai");

describe("logger", () => {
    describe("format", () => {
        it("should log the timestamp, title and message", () => {
            expect(logger.format).to.equal(" {{timestamp}} | {{title}} | {{message}}");
            expect(logger.dateformat).to.equal("yyyy-mm-dd | HH:MM:ss.l");
        });

        it("should have a color filter for every log level", () => {
            expect(logger.filters).to.have.all.keys("log", "trace", "debug", "info", "warn", "error");
            expect(logger.filters.info("message")).to.equal(colors.green("message"));
            expect(logger.filters.error).to.have.lengthOf(2);
            expect(logger.filters.error[0]("message")).to.equal(colors.red("message"));
            expect(logger.filters.error[1]("message")).to.equal(colors.bold("message"));
        });
    });

    describe("preprocess", () => {
        it("should uppercase and pad the title to at least 5 characters", () => {
            let data = { "title": "log", "args": [] };
            logger.preprocess(data);

            expect(data.title).to.equal("LOG  ");
        });

        it("should not pad titles of 5 characters or longer", () => {
            let data = { "title": "error", "args": [] };
            logger.preprocess(data);

            expect(data.title).to.equal("ERROR");
        });

        it("should copy the arguments object into a real array", () => {
            // eslint-disable-next-line prefer-rest-params, func-names
            let args = (function() { return arguments; }("message"));
            let data = { "title": "info", args };
            logger.preprocess(data);

            expect(data.args).to.be.an("array");
            expect(data.args).to.deep.equal(["message"]);
        });

        it("should extract a logpath from the first argument", () => {
            let data = { "title": "info", "args": [{ "logpath": "/tmp/extra.log" }, "message"] };
            logger.preprocess(data);

            expect(data.logpath).to.equal("/tmp/extra.log");
            expect(data.args).to.deep.equal(["message"]);
        });

        it("should not set a logpath when the first argument has none", () => {
            let data = { "title": "info", "args": ["message"] };
            logger.preprocess(data);

            expect(data).to.not.have.property("logpath");
            expect(data.args).to.deep.equal(["message"]);
        });
    });

    describe("transport", () => {
        let originalCreateWriteStream = FS.createWriteStream;
        // eslint-disable-next-line no-console
        let originalConsoleLog = console.log;
        let logged = [];
        let streams = [];

        beforeEach(() => {
            logged = [];
            streams = [];
            // eslint-disable-next-line no-console
            console.log = (output) => logged.push(output);
            FS.createWriteStream = (path, options) => {
                let stream = { path, options, "written": [] };
                stream.write = (data) => stream.written.push(data);
                streams.push(stream);
                return stream;
            };
        });

        afterEach(() => {
            FS.createWriteStream = originalCreateWriteStream;
            console.log = originalConsoleLog;
        });

        it("should log to the console and append to claimer.log", () => {
            logger.transport({ "output": "colored output", "rawoutput": "raw output" });

            expect(logged).to.deep.equal(["colored output"]);
            expect(streams).to.have.lengthOf(1);
            expect(streams[0].path).to.equal(join(__dirname, "..", "claimer.log"));
            expect(streams[0].options).to.deep.equal({ "flags": "a", "encoding": "utf8" });
            expect(streams[0].written).to.deep.equal(["\r\nraw output"]);
        });

        it("should also append to the logpath when one is set", () => {
            logger.transport({ "output": "colored output", "rawoutput": "raw output", "logpath": "/tmp/extra.log" });

            expect(streams).to.have.lengthOf(2);
            expect(streams[1].path).to.equal("/tmp/extra.log");
            expect(streams[1].written).to.deep.equal(["\r\nraw output"]);
        });
    });
});
