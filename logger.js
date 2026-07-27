"use strict";
const colors = require("colors");
const fs = require("fs");
const path = require("path");

function appendLine(file, line) {
    fs.appendFile(file, `\r\n${line}`, { "encoding": "utf8" }, (err) => {
        if (err) {
            // eslint-disable-next-line no-console
            console.error(`Failed to write log file ${file} (${err.message})`);
        }
    });
}

module.exports = {
    "format":     " {{timestamp}} | {{title}} | {{message}}",
    "dateformat": "yyyy-mm-dd | HH:MM:ss.l",
    "filters":    {
        "log":   colors.white,
        "trace": colors.magenta,
        "debug": colors.blue,
        "info":  colors.green,
        "warn":  colors.magenta,
        "error": [colors.red, colors.bold],
    },
    "preprocess": (data) => {
        data.title = data.title.toUpperCase();
        while (data.title.length < 5) { data.title += " "; }
        data.args = [...data.args];
        if (data.args[0] && data.args[0].logpath) {
            data.logpath = data.args[0].logpath;
            data.args.shift();
        }
    },
    "transport": (data) => {
        // eslint-disable-next-line no-console
        console.log(data.output);

        appendLine(path.join(__dirname, "claimer.log"), data.rawoutput);
        if (data.logpath) {
            appendLine(data.logpath, data.rawoutput);
        }
    },
};
