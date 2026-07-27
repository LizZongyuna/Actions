"use strict";

const { writeFile, writeFileSync, existsSync, readFileSync } = require("fs");

function fatal(message) {
    // eslint-disable-next-line no-console
    console.error(message);
    process.exit(1);
}

try {
    if (!existsSync(`${__dirname}/data/config.json`)) {
        writeFileSync(`${__dirname}/data/config.json`, readFileSync(`${__dirname}/data/config.example.json`));
    }
    if (!existsSync(`${__dirname}/data/history.json`)) {
        writeFileSync(`${__dirname}/data/history.json`, "{}");
    }
} catch (err) {
    fatal(`Failed to initialize data files in ${__dirname}/data (${err.message})`);
}

function load(file, hint = "") {
    try {
        return require(file);
    } catch (err) {
        return fatal(`Failed to load ${file} (${err.message})${hint ? `\n${hint}` : ""}`);
    }
}

const { "Launcher": EpicGames } = require("epicgames-client");
const { freeGamesPromotions } = require(`${__dirname}/src/gamePromotions`);
const { latestVersion } = require(`${__dirname}/src/latestVersion.js`);
const Auths = load(`${__dirname}/data/device_auths.json`,
    "Generate it with https://github.com/jackblk/DeviceAuthGenerator");
const Config = load(`${__dirname}/data/config.json`);
const Fork = require("child_process");
const History = load(`${__dirname}/data/history.json`);
const Logger = require("tracer").console(`${__dirname}/logger.js`);
const Package = require(`${__dirname}/package.json`);

function appriseNotify(appriseUrl, notificationMessages) {
    if (!appriseUrl || notificationMessages.length === 0) {
        return;
    }

    let notification = notificationMessages.join("\n");
    try {
        let s = Fork.spawnSync("apprise", [
            "-vv",
            "-t",
            `Epicgames Freebies Claimer ${Package.version}`,
            "-b",
            notification,
            appriseUrl,
        ]);

        if (s.error) {
            Logger.error(`Failed to send push notification, could not run apprise (${s.error.message})`);
            return;
        }

        let output = s.stdout ? s.stdout.toString() : "";
        let stderr = s.stderr ? s.stderr.toString() : "";
        if (s.status !== 0) {
            Logger.error(`Failed to send push notification (apprise exited with code ${s.status}: ${
                stderr || output || "no output"})`);
        } else if (`${output}${stderr}`.includes("ERROR")) {
            Logger.error(`Failed to send push notification (${output || stderr})`);
        } else if (output || stderr) {
            Logger.info("Push notification sent");
        } else {
            Logger.warn("No output from apprise");
        }
    } catch (err) {
        Logger.error(`Failed to send push notification (${err})`);
    }
}

function write(path, data) {
    // eslint-disable-next-line no-extra-parens
    return new Promise((res, rej) => writeFile(path, data, (err) => (err ? rej(err) : res(true))));
}

function sleep(delay) {
    return new Promise((res) => setTimeout(res, delay * 60000));
}

async function claimForAccount(email, notificationMessages) {
    let { country } = Auths[email];
    let claimedPromos = History[email] || [];
    let newlyClaimedPromos = [];
    let useDeviceAuth = true;
    let rememberDevicesPath = `${__dirname}/data/device_auths.json`;
    let clientOptions = { email, ...Config.options, rememberDevicesPath };
    let client = new EpicGames(clientOptions);

    let initialized = await client.init().catch((err) => {
        Logger.error(`Failed to initialize client for ${email} (${err})`);
        return false;
    });
    if (!initialized) {
        notificationMessages.push(`Error while initializing client for ${email}`);
        Logger.error(`Error while initializing client for ${email}`);
        return;
    }

    // Check before logging in
    let freePromos = await freeGamesPromotions(client, country, country, "en-US", (promo, err) => {
        notificationMessages.push(`Failed to look up offer ${promo.title}`);
        Logger.warn(`Failed to look up offer ${promo.title} (${err})`);
    }).catch((err) => {
        notificationMessages.push(`Failed to fetch free promotions for ${email}`);
        Logger.error(`Failed to fetch free promotions for ${email} (${err})`);
        return null;
    });

    if (!freePromos) {
        return;
    }

    let unclaimedPromos = freePromos.filter((offer) => !claimedPromos.find(
        (_offer) => _offer.id === offer.id && _offer.namespace === offer.namespace,
    ));

    Logger.info(`Found ${unclaimedPromos.length} unclaimed freebie(s) for ${email}`);
    if (unclaimedPromos.length === 0) {
        notificationMessages.push(`${email} has no unclaimed freebies`);
        return;
    }

    let loginError = null;
    let success = await client.login({ useDeviceAuth }).catch((err) => {
        loginError = err;
        return false;
    });
    if (!success) {
        notificationMessages.push(`Failed to login as ${email}`);
        Logger.error(`Failed to login as ${email}${loginError ? ` (${loginError})` : ""}`);
        return;
    }

    Logger.info(`Logged in as ${client.account.name} (${client.account.id})`);
    let accountName = client.account.name;
    Auths[email].country = client.account.country;
    await write(rememberDevicesPath, JSON.stringify(Auths, null, 4))
        .catch((err) => Logger.warn(`Failed to update ${rememberDevicesPath} (${err})`));

    try {
        for (let offer of unclaimedPromos) {
            try {
                let purchased = await client.purchase(offer, 1);
                if (purchased) {
                    Logger.info(`Successfully claimed ${offer.title} (${purchased})`);
                    newlyClaimedPromos.push(offer.title);
                } else {
                    Logger.warn(`${offer.title} was already claimed for this account`);
                }
                // Also remember already claimed offers
                offer.date = Date.now();
                claimedPromos.push(offer);
            } catch (err) {
                notificationMessages.push(`${email} failed to claim ${offer.title}`);
                Logger.warn(`Failed to claim ${offer.title} (${err})`);
                if (err.response
                    && err.response.body
                    && err.response.body.errorCode === "errors.com.epicgames.purchase.purchase.captcha.challenge") {
                    // It's pointless to try next one as we'll be asked for captcha again.
                    let errMess = "Aborting! Captcha detected.";
                    notificationMessages.push(errMess);
                    Logger.error(errMess);
                    break;
                }
            }
        }
    } finally {
        // Keep whatever was claimed, even if claiming was interrupted by an unexpected error
        History[email] = claimedPromos;

        // Setting up notification message for current account
        if (newlyClaimedPromos.length > 0) {
            notificationMessages.push(`${email} claimed ${newlyClaimedPromos.length} freebies: ${
                newlyClaimedPromos.join(", ")}`);
        } else {
            notificationMessages.push(`${email} has claimed 0 freebies`);
        }

        try {
            await client.logout();
            Logger.info(`Logged ${accountName} out of Epic Games`);
        } catch (err) {
            Logger.warn(`Failed to log ${accountName} out of Epic Games (${err})`);
        }
    }
}

(async() => {
    let { delay, loop, appriseUrl } = Config;

    do {
        Logger.info(`Epicgames Freebies Claimer (${Package.version}) by ${Package.author.name || Package.author}`);

        let latest = await latestVersion().catch((err) => {
            Logger.error(`Failed to check for updates (${err})`);
        });

        if (latest && latest !== Package.version) {
            Logger.warn(`There is a new release available (${latest}): ${Package.url}`);
        }

        let notificationMessages = [];
        for (let email in Auths) {
            // An unexpected failure for one account must not prevent the others from being processed
            await claimForAccount(email, notificationMessages).catch((err) => {
                notificationMessages.push(`Unexpected error while claiming for ${email}`);
                Logger.error(`Unexpected error while claiming for ${email} (${err instanceof Error ? err.stack : err})`);
            });
        }
        appriseNotify(appriseUrl, notificationMessages);

        await write(`${__dirname}/data/history.json`, JSON.stringify(History, null, 4)).catch((err) => {
            Logger.error(`Failed to save claim history, freebies may be claimed again next run (${err})`);
            throw err;
        });

        if (loop) {
            Logger.info(`Waiting ${delay} minutes`);
            await sleep(delay);
        } else {
            process.exit(0);
        }
    } while (loop);
})().catch((err) => {
    Logger.error(err);
    process.exit(1);
});
