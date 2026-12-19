const { describe, it, before, after } = require("node:test");
const assert = require("node:assert");

const HID = require("../..");
const env = require("../helpers/env");
const blink1 = require("../helpers/blink1-protocol");
const { FakeBlink1 } = require("../helpers/fake-blink1");

const PAYLOAD_A = [0xaa, 1, 2, 3, 4, 5, 6, 7];
const PAYLOAD_B = [0xbb, 9, 8, 7, 6, 5, 4, 3];
const PAYLOAD_C = [0xcc, 0, 0, 0, 0, 0, 0, 1];

const BAD_ARGUMENTS = [
    [[], /need report ID and length/],
    [[blink1.REPORT_ID], /need report ID and length/],
    [[blink1.REPORT_ID, 9, 0], /need report ID and length/],
    [["1", 9], /need report ID and length/],
    [[blink1.REPORT_ID, "9"], /need report ID and length/],
    [[-1, 9], /Report ID must be an integer between 0 and 255/],
    [[256, 9], /Report ID must be an integer between 0 and 255/],
    [[1.5, 9], /Report ID must be an integer between 0 and 255/],
    [[NaN, 9], /Report ID must be an integer between 0 and 255/],
    [[blink1.REPORT_ID, 0], /Length parameter/],
    [[blink1.REPORT_ID, -1], /Length parameter/],
    [[blink1.REPORT_ID, 9.5], /Length parameter/],
    [[blink1.REPORT_ID, NaN], /Length parameter/],
    [[blink1.REPORT_ID, Infinity], /Length parameter/],
    [[blink1.REPORT_ID, 65536], /Length parameter/],
    [[blink1.REPORT_ID, 2 ** 32 + 9], /Length parameter/],
];

describe("getInputReport", { skip: env.fakeOnlySkipReason }, () => {
    let fake;

    before(async () => {
        fake = await FakeBlink1.create();
    });
    after(async () => {
        if (fake) await fake.close();
        await FakeBlink1.cleanupAll();
    });

    describe("sync HID", () => {
        let dev;
        before(() => {
            dev = new HID.HID(fake.hidrawPath);
        });
        after(() => {
            dev.close();
        });

        it("returns the current input report, id-prefixed", async () => {
            await fake.setInputReport(PAYLOAD_A);
            assert.deepStrictEqual(dev.getInputReport(blink1.REPORT_ID, blink1.REPORT_LENGTH + 1), [blink1.REPORT_ID, ...PAYLOAD_A]);

            await fake.setInputReport(PAYLOAD_B);
            assert.deepStrictEqual(dev.getInputReport(blink1.REPORT_ID, blink1.REPORT_LENGTH + 1), [blink1.REPORT_ID, ...PAYLOAD_B]);
        });

        it("returns the device's reply length, not the requested length", async () => {
            await fake.setInputReport(PAYLOAD_A);
            const response = dev.getInputReport(blink1.REPORT_ID, 64);
            assert.deepStrictEqual(response, [blink1.REPORT_ID, ...PAYLOAD_A]);
        });

        it("does not consume interrupt input reports", async () => {
            await fake.setInputReport(PAYLOAD_A);
            await fake.sendInput(PAYLOAD_B);

            assert.deepStrictEqual(dev.getInputReport(blink1.REPORT_ID, blink1.REPORT_LENGTH + 1), [blink1.REPORT_ID, ...PAYLOAD_A]);
            assert.deepStrictEqual(dev.readTimeout(1000), [blink1.REPORT_ID, ...PAYLOAD_B]);
        });

        it("a report id the device rejects throws", () => {
            assert.throws(() => dev.getInputReport(0x42, 9), /could not get input report from device/);
        });

        it("rejects bad arguments", () => {
            for (const [args, error] of BAD_ARGUMENTS) {
                assert.throws(() => dev.getInputReport(...args), error, `getInputReport(${args.join(", ")})`);
            }
        });

        it("rejects lengths beyond what hidraw can transfer", () => {
            assert.throws(() => dev.getInputReport(blink1.REPORT_ID, 16384), /between 1 and 16383/);
            assert.throws(() => dev.getFeatureReport(blink1.REPORT_ID, 16384), /between 1 and 16383/);
        });
    });

    describe("async HIDAsync", () => {
        let dev;
        before(async () => {
            dev = await HID.HIDAsync.open(fake.hidrawPath);
        });
        after(async () => {
            await dev.close();
        });

        it("resolves the current input report as a Buffer, id-prefixed", async () => {
            await fake.setInputReport(PAYLOAD_A);
            const response = await dev.getInputReport(blink1.REPORT_ID, blink1.REPORT_LENGTH + 1);
            assert.ok(Buffer.isBuffer(response));
            assert.deepStrictEqual([...response], [blink1.REPORT_ID, ...PAYLOAD_A]);
        });

        it("returns the device's reply length, not the requested length", async () => {
            await fake.setInputReport(PAYLOAD_C);
            const response = await dev.getInputReport(blink1.REPORT_ID, 64);
            assert.deepStrictEqual([...response], [blink1.REPORT_ID, ...PAYLOAD_C]);
        });

        it("a report id the device rejects rejects", async () => {
            await assert.rejects(dev.getInputReport(0x42, 9), /could not get input report from device/);
        });

        it("rejects bad arguments", async () => {
            for (const [args, error] of BAD_ARGUMENTS) {
                await assert.rejects(dev.getInputReport(...args), error, `getInputReport(${args.join(", ")})`);
            }
        });
    });

    it("requests queued before close still settle", async () => {
        await fake.setInputReport(PAYLOAD_B);
        const dev = await HID.HIDAsync.open(fake.hidrawPath);

        const pending = [
            dev.getInputReport(blink1.REPORT_ID, blink1.REPORT_LENGTH + 1),
            dev.getInputReport(blink1.REPORT_ID, blink1.REPORT_LENGTH + 1),
        ];
        const closed = dev.close();
        const results = await Promise.all(pending);
        await closed;

        for (const response of results) {
            assert.deepStrictEqual([...response], [blink1.REPORT_ID, ...PAYLOAD_B]);
        }
        await assert.rejects(dev.getInputReport(blink1.REPORT_ID, 9), /device has been closed/);
    });
});
