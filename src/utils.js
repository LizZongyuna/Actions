"use strict";

const { existsSync, writeFileSync } = require("fs");

function ensureFile(path, getDefaultContent) {
    if (!existsSync(path)) {
        writeFileSync(path, getDefaultContent());
    }
}

function pushNotify(messages, logger, message, level = "error") {
    messages.push(message);
    logger[level](message);
}

module.exports = { ensureFile, pushNotify };
